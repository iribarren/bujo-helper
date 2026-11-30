package sheet

import (
	"bytes"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// cozyMark and cozyEnd separate the ornament drawn on a cozy test page from
// the setup before and the marker line after: PDF comments, so they change
// nothing drawn.
const (
	cozyMark = "% cozy ornament\n"
	cozyEnd  = "% cozy end\n"
)

// cozyStart is the graphics state a cozy test sets before drawing an
// ornament: colours and a width no ornament uses, so a test can tell
// whether the ornament put them back.
var cozyStart = struct {
	Draw, Fill [3]int
	Width      float64
}{Draw: [3]int{10, 20, 30}, Fill: [3]int{40, 50, 60}, Width: 0.33}

// cozyStream draws on a fresh uncompressed A4 page whose state is
// cozyStart (fill white when white is set), then a marker line, and returns
// the page's content stream of the ornament, with the fpdf state the
// ornament left behind. The marker line follows the ornament in the stream
// up to the next cozyEnd.
func cozyStream(t *testing.T, white bool, draw func(pdf *pdfDoc)) (string, cozyState) {
	t.Helper()
	pdf := newPDF(A4)
	pdf.SetCompression(false)
	pdf.AddPage()
	pdf.SetDrawColor(cozyStart.Draw[0], cozyStart.Draw[1], cozyStart.Draw[2])
	if white {
		pdf.SetFillColor(255, 255, 255)
	} else {
		pdf.SetFillColor(cozyStart.Fill[0], cozyStart.Fill[1], cozyStart.Fill[2])
	}
	pdf.SetLineWidth(cozyStart.Width)
	pdf.RawWriteStr(cozyMark)
	draw(pdf)
	var st cozyState
	st.Draw[0], st.Draw[1], st.Draw[2] = pdf.GetDrawColor()
	st.Fill[0], st.Fill[1], st.Fill[2] = pdf.GetFillColor()
	st.Width = pdf.GetLineWidth()
	pdf.RawWriteStr(cozyEnd)
	pdf.Line(1, 1, 2, 2)
	var out bytes.Buffer
	if err := pdf.Output(&out); err != nil {
		t.Fatal(err)
	}
	s := pageStreams(out.Bytes())
	i := strings.Index(s, cozyMark)
	if i < 0 || !strings.Contains(s[i:], cozyEnd) {
		t.Fatalf("no markers in\n%s", s)
	}
	return s[i+len(cozyMark):], st
}

// ornamentOnly cuts the marker line off a cozyStream stream.
func ornamentOnly(s string) string { return s[:strings.Index(s, cozyEnd)] }

// qDepth returns how many graphics states (q) stream leaves open.
func qDepth(stream string) int {
	depth := 0
	for _, o := range streamOps(stream) {
		switch o.Op {
		case "q":
			depth++
		case "Q":
			depth--
		}
	}
	return depth
}

// cozyState is the fpdf state an ornament leaves.
type cozyState struct {
	Draw, Fill [3]int
	Width      float64
}

// pdfString matches a string operand; its bytes may hold anything.
var pdfString = regexp.MustCompile(`\((?:[^\\)]|\\.)*\)`)

// pdfToken splits a content stream into operands and operators, keeping
// an array such as a dash pattern whole.
var pdfToken = regexp.MustCompile(`\[[^\]]*\]|\S+`)

// streamOp is an operator of a content stream with its operands.
type streamOp struct {
	Op   string
	Args []string
}

// streamOps returns the operators of stream in order, strings removed.
func streamOps(stream string) []streamOp {
	var ops []streamOp
	var args []string
	for _, tok := range pdfToken.FindAllString(pdfString.ReplaceAllString(stream, "()"), -1) {
		if tok == "()" || tok[0] == '[' || tok[0] == '/' || tok[0] == '%' {
			args = append(args, tok)
			continue
		}
		if _, err := strconv.ParseFloat(tok, 64); err == nil {
			args = append(args, tok)
			continue
		}
		ops = append(ops, streamOp{Op: tok, Args: args})
		args = nil
	}
	return ops
}

// strokeState is the stroke state of a content stream at a point, as the
// operators that set it were written ("" when never set).
type strokeState struct {
	Stroke, Fill, Width, Dash, Cap, Join string
}

// stateAtLastStroke replays the state operators of stream, honouring q and
// Q, and returns the state at its last stroke (S).
func stateAtLastStroke(stream string) strokeState {
	var st, last strokeState
	var saved []strokeState
	for _, o := range streamOps(stream) {
		args := strings.Join(o.Args, " ")
		switch o.Op {
		case "q":
			saved = append(saved, st)
		case "Q":
			if n := len(saved); n > 0 {
				st, saved = saved[n-1], saved[:n-1]
			}
		case "G", "RG":
			st.Stroke = args + " " + o.Op
		case "g", "rg":
			st.Fill = args + " " + o.Op
		case "w":
			st.Width = args
		case "d":
			st.Dash = args
		case "J":
			st.Cap = args
		case "j":
			st.Join = args
		case "S":
			last = st
		}
	}
	return last
}

// pathPointsMM returns the points of the path operators of stream (m, l,
// c, v, y and the corners of re), in mm from the top left of an A4 page.
func pathPointsMM(stream string) []pathPoint {
	var pts []pathPoint
	at := func(x, y string) {
		fx, _ := strconv.ParseFloat(x, 64)
		fy, _ := strconv.ParseFloat(y, 64)
		pts = append(pts, pathPoint{fx / ptPerMM, A4.Height - fy/ptPerMM})
	}
	for _, o := range streamOps(stream) {
		a := o.Args
		switch {
		case (o.Op == "m" || o.Op == "l") && len(a) == 2,
			(o.Op == "v" || o.Op == "y") && len(a) == 4,
			o.Op == "c" && len(a) == 6:
			for i := 0; i+1 < len(a); i += 2 {
				at(a[i], a[i+1])
			}
		case o.Op == "re" && len(a) == 4:
			x, _ := strconv.ParseFloat(a[0], 64)
			y, _ := strconv.ParseFloat(a[1], 64)
			w, _ := strconv.ParseFloat(a[2], 64)
			h, _ := strconv.ParseFloat(a[3], 64)
			at(a[0], a[1])
			at(strconv.FormatFloat(x+w, 'f', -1, 64), strconv.FormatFloat(y+h, 'f', -1, 64))
		}
	}
	return pts
}

// cozyFillOps returns the fill colour operators of stream, as written.
func cozyFillOps(stream string) []string {
	var out []string
	for _, o := range streamOps(stream) {
		if o.Op == "g" || o.Op == "rg" {
			out = append(out, strings.Join(o.Args, " ")+" "+o.Op)
		}
	}
	return out
}

// rgbOp is how fpdf writes c as a colour of operator op ("rg" or "RG").
func rgbOp(c rgb, op string) string {
	return fmt.Sprintf("%.3f %.3f %.3f %s", float64(c.R)/255, float64(c.G)/255, float64(c.B)/255, op)
}

// cozyCase is an ornament drawn in a known box.
type cozyCase struct {
	Name   string
	Draw   func(pdf *pdfDoc, colourIn bool)
	Bounds Box
}

// washiBounds is the box around a tape strip w × h centred on (cx, cy)
// turned by deg.
func washiBounds(cx, cy, w, h, deg float64) Box {
	a := deg * math.Pi / 180
	hw := math.Abs(math.Cos(a))*w/2 + math.Abs(math.Sin(a))*h/2
	hh := math.Abs(math.Sin(a))*w/2 + math.Abs(math.Cos(a))*h/2
	return Box{X: cx - hw, Y: cy - hh, W: 2 * hw, H: 2 * hh}
}

// cozyCases is every ornament with a colour-in variant, plus the frame and
// the write-on line, each in its box.
func cozyCases() []cozyCase {
	doodle := func(name string, d cozyDoodle, tone cozyTone) cozyCase {
		return cozyCase{
			Name:   name,
			Draw:   func(pdf *pdfDoc, c bool) { d(pdf, 50, 60, 12, tone, c) },
			Bounds: Box{X: 44, Y: 54, W: 12, H: 12},
		}
	}
	cases := []cozyCase{
		doodle("sparkle", cozySparkle, toneButter),
		doodle("heart", cozyHeart, toneRose),
		doodle("star", cozyStar, toneLavender),
		doodle("flower", cozyFlower, toneRose),
		doodle("leaf", cozyLeaf, toneSage),
		doodle("moon", cozyMoon, toneLavender),
		doodle("scissors", cozyScissors, toneRose),
		{
			Name:   "pill",
			Draw:   func(pdf *pdfDoc, c bool) { cozyPill(pdf, Box{X: 30, Y: 200, W: 30, H: 6}, toneSage, c) },
			Bounds: Box{X: 30, Y: 200, W: 30, H: 6},
		},
	}
	for _, tone := range []cozyTone{toneRose, toneButter, toneSage, toneLavender} {
		cases = append(cases, cozyCase{
			Name:   fmt.Sprintf("washi %d", tone),
			Draw:   func(pdf *pdfDoc, c bool) { cozyWashi(pdf, 100, 100, 40, 8, 20, tone, c) },
			Bounds: washiBounds(100, 100, 40, 8, 20),
		})
	}
	return cases
}

// inBox reports whether p lies in b, give or take a rounding error.
func inBox(p pathPoint, b Box) bool {
	const eps = 0.02
	return p.X >= b.X-eps && p.X <= b.X+b.W+eps && p.Y >= b.Y-eps && p.Y <= b.Y+b.H+eps
}

// Every ornament draws inside its box, in both variants, and leaves the
// stroke and fill state as it found it: no dash, butt caps, mitre joins,
// the caller's colours and width.
func TestCozyOrnamentsDrawInTheirBoxAndRestoreTheState(t *testing.T) {
	cases := append(cozyCases(),
		cozyCase{
			Name:   "frame",
			Draw:   func(pdf *pdfDoc, _ bool) { cozyFrame(pdf, Box{X: 20, Y: 30, W: 80, H: 50}, 4) },
			Bounds: Box{X: 20, Y: 30, W: 80, H: 50},
		},
		cozyCase{
			Name:   "write line",
			Draw:   func(pdf *pdfDoc, _ bool) { cozyWriteLine(pdf, 30, 120, 250) },
			Bounds: Box{X: 30, Y: 250, W: 90, H: 0},
		})
	for _, c := range cases {
		for _, colourIn := range []bool{false, true} {
			name := fmt.Sprintf("%s colour-in %v", c.Name, colourIn)
			t.Run(name, func(t *testing.T) {
				s, st := cozyStream(t, false, func(pdf *pdfDoc) { c.Draw(pdf, colourIn) })
				if d := qDepth(ornamentOnly(s)); d != 0 {
					t.Errorf("%d graphics states left open", d)
				}
				pts := pathPointsMM(ornamentOnly(s))
				if len(pts) == 0 {
					t.Fatalf("nothing drawn:\n%s", s)
				}
				for _, p := range pts {
					if !inBox(p, c.Bounds) {
						t.Errorf("point (%.2f, %.2f) outside %+v", p.X, p.Y, c.Bounds)
					}
				}
				if st.Draw != cozyStart.Draw || st.Fill != cozyStart.Fill || math.Abs(st.Width-cozyStart.Width) > 1e-9 {
					t.Errorf("fpdf state %+v, want %+v", st, cozyStart)
				}
				want := strokeState{
					Stroke: "0.039 0.078 0.118 RG",
					Fill:   "0.157 0.196 0.235 rg",
					Width:  fmt.Sprintf("%.2f", cozyStart.Width*ptPerMM),
				}
				got := stateAtLastStroke(s)
				if got.Dash == "[] 0.00" {
					got.Dash = ""
				}
				if got.Cap == "0" {
					got.Cap = ""
				}
				if got.Join == "0" {
					got.Join = ""
				}
				if got != want {
					t.Errorf("state after the ornament %+v, want %+v", got, want)
				}
			})
		}
	}
}

// In colour-in, the ornaments fill with white only.
func TestCozyColourInFillsWhite(t *testing.T) {
	for _, c := range cozyCases() {
		t.Run(c.Name, func(t *testing.T) {
			s, _ := cozyStream(t, true, func(pdf *pdfDoc) { c.Draw(pdf, true) })
			for _, f := range cozyFillOps(s) {
				if f != "1.000 g" && f != "1.000 1.000 1.000 rg" {
					t.Errorf("fill %q in colour-in", f)
				}
			}
		})
	}
}

// In colour, each tone fills its doodles, tape and pills in its own
// colours.
func TestCozyTonesFillInTheirColours(t *testing.T) {
	for _, tone := range []cozyTone{toneRose, toneButter, toneSage, toneLavender} {
		c := cozyTones[tone]
		checks := []struct {
			name string
			draw func(pdf *pdfDoc)
			want []rgb
		}{
			{"heart", func(pdf *pdfDoc) { cozyHeart(pdf, 50, 50, 10, tone, false) }, []rgb{c.Fill}},
			{"washi", func(pdf *pdfDoc) { cozyWashi(pdf, 50, 50, 40, 8, 0, tone, false) }, []rgb{c.TapeLight, c.Tape}},
			{"pill", func(pdf *pdfDoc) { cozyPill(pdf, Box{X: 10, Y: 10, W: 30, H: 6}, tone, false) }, []rgb{c.Label}},
		}
		for _, ch := range checks {
			s, _ := cozyStream(t, false, ch.draw)
			fills := strings.Join(cozyFillOps(s), "\n")
			for _, w := range ch.want {
				if !strings.Contains(fills, rgbOp(w, "rg")) {
					t.Errorf("tone %d %s: no fill %q in %q", tone, ch.name, rgbOp(w, "rg"), fills)
				}
			}
		}
	}
}

// The frame strokes a dashed rounded rectangle in the cut colour, then
// turns the dash off.
func TestCozyFrameIsDashedAndReset(t *testing.T) {
	s, _ := cozyStream(t, false, func(pdf *pdfDoc) { cozyFrame(pdf, Box{X: 20, Y: 30, W: 80, H: 50}, 4) })
	dash := fmt.Sprintf("[%.2f %.2f] 0.00 d", cozyDash*ptPerMM, cozyDashSpace*ptPerMM)
	on := strings.Index(s, dash)
	off := strings.LastIndex(s, "[] 0.00 d")
	stroke := strings.Index(s, " c\n")
	if on < 0 || stroke < on || off < stroke {
		t.Errorf("want dash %q, a curved path, then a reset, in\n%s", dash, s)
	}
	if !strings.Contains(s, rgbOp(cutLine, "RG")) {
		t.Errorf("frame not in the cut colour %q:\n%s", rgbOp(cutLine, "RG"), s)
	}
}

// The write-on line is a row of round dots: zero-length dashes with round
// caps, turned off afterwards.
func TestCozyWriteLineIsRoundDots(t *testing.T) {
	s, _ := cozyStream(t, false, func(pdf *pdfDoc) { cozyWriteLine(pdf, 30, 120, 250) })
	dash := fmt.Sprintf("[0.00 %.2f] 0.00 d", cozyDotPitch*ptPerMM)
	for _, want := range []string{dash, "1 J", rgbOp(ruleLine, "RG"), "[] 0.00 d", "0 J"} {
		if !strings.Contains(s, want) {
			t.Errorf("no %q in\n%s", want, s)
		}
	}
}

// snipText matches a line of text and its position.
var snipText = regexp.MustCompile(`BT ([0-9.-]+) ([0-9.-]+) Td \(`)

// The snip hint draws the scissors and its text centred in the bottom
// margin, in Patrick Hand.
func TestCozySnipSitsCentredInTheBottomMargin(t *testing.T) {
	var textW float64
	s, _ := cozyStream(t, false, func(pdf *pdfDoc) {
		if err := cozySnip(pdf, A4, "snip along the dashes"); err != nil {
			t.Fatal(err)
		}
		textW = pdf.GetStringWidth("snip along the dashes")
	})
	s = ornamentOnly(s)
	band := Box{X: 0, Y: A4.Height - MinMargin, W: A4.Width, H: MinMargin}
	pts := pathPointsMM(s)
	if len(pts) == 0 {
		t.Fatal("no scissors drawn")
	}
	left := pts[0].X
	for _, p := range pts {
		if !inBox(p, band) {
			t.Errorf("scissors point (%.2f, %.2f) outside the bottom margin", p.X, p.Y)
		}
		left = min(left, p.X)
	}
	m := snipText.FindStringSubmatch(s)
	if m == nil {
		t.Fatalf("no text in\n%s", s)
	}
	x, _ := strconv.ParseFloat(m[1], 64)
	y, _ := strconv.ParseFloat(m[2], 64)
	x, y = x/ptPerMM, A4.Height-y/ptPerMM
	if !inBox(pathPoint{x, y}, band) {
		t.Errorf("text baseline (%.2f, %.2f) outside the bottom margin", x, y)
	}
	if mid := (left + x + textW) / 2; math.Abs(mid-A4.Width/2) > 0.5 {
		t.Errorf("hint centred at %.2f mm, want %.2f", mid, A4.Width/2)
	}
	if !strings.Contains(s, "/F") {
		t.Errorf("no font selected in\n%s", s)
	}
}

// The snip hint embeds Patrick Hand.
func TestCozySnipEmbedsPatrickHand(t *testing.T) {
	pdf := newPDF(A4)
	pdf.AddPage()
	if err := cozySnip(pdf, A4, "snip"); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := pdf.Output(&out); err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(out.Bytes(), []byte("/BaseFont /utf8"+cozyHandFont)) {
		t.Error("Patrick Hand is not embedded")
	}
}
