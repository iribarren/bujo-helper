package sheet

import (
	"math"
	"slices"

	"github.com/go-pdf/fpdf"
)

// The Cozy style's "washi & ink" ornament kit: a dashed rounded cut frame,
// washi tape, doodles, label pills, dotted write-on lines and a snip hint.
// Every helper works in mm on the current page and leaves the stroke and
// fill state as it found it (see gstate): colours and width as they were,
// no dash, butt caps and mitre joins, as newPDF leaves them. Ornaments with
// a colourIn variant print as outlines on white for colouring in.

// rgb is a colour of the kit, 0–255 a component.
type rgb struct{ R, G, B int }

// The kit's palette, from the design's tokens.
var (
	ink        = rgb{0x3D, 0x34, 0x45} // text and colour-in outlines
	muted      = rgb{0x6E, 0x63, 0x75} // the scissors and hints
	rose       = rgb{0xC2, 0x5E, 0x63}
	roseSoft   = rgb{0xF7, 0xDE, 0xDB}
	butter     = rgb{0xFB, 0xEB, 0xC0}
	butterDeep = rgb{0xF6, 0xD8, 0x8A}
	sage       = rgb{0xDC, 0xE8, 0xDA}
	sageDeep   = rgb{0x9D, 0xBF, 0xA3} // sage accents (checks, rules)
	lavender   = rgb{0xCD, 0xBF, 0xE6}
	lavSoft    = rgb{0xE6, 0xDE, 0xF3}
	plum       = rgb{0x8A, 0x5A, 0x7A}
	cutLine    = rgb{0xA3, 0x96, 0xA6} // the dashed cut frame
	ruleLine   = rgb{0xCD, 0xBF, 0xCF} // dotted write-on lines
	hatchLine  = rgb{0xCF, 0xC6, 0xD2} // colour-in tape hatching
	white      = rgb{0xFF, 0xFF, 0xFF}
	// Make pages.
	cellLine    = rgb{0xE3, 0xD8, 0xE5} // day cell and table card borders
	blankLine   = rgb{0xEE, 0xE6, 0xEF} // dashed blank calendar cells
	weekendTint = rgb{0xFD, 0xF6, 0xE6} // weekend cells and columns
	checkDot    = rgb{0xD2, 0xC6, 0xD5} // habit check circles
	softDot     = rgb{0xB9, 0xAC, 0xBD} // dot grid dots
	moonUnlit   = rgb{0xEF, 0xEA, 0xF6} // the moon's dark part
	moonLine    = rgb{0x8A, 0x7F, 0x8E} // the moon's outline
	eventFill   = rgb{0xF8, 0xF5, 0xFC} // new and full moon cells
)

// cozyTone is one of the kit's four pastel tones.
type cozyTone int

// The tones.
const (
	toneRose cozyTone = iota
	toneButter
	toneSage
	toneLavender
)

// toneColours are the colours a tone paints with.
type toneColours struct {
	Tape, TapeLight rgb // washi tape stripes
	Fill, Stroke    rgb // doodles
	Label           rgb // pill backgrounds
	Ink             rgb // text on a pill
}

// cozyTones gives each tone its colours.
var cozyTones = [...]toneColours{
	toneRose:     {Tape: rgb{0xF2, 0xB8, 0xB5}, TapeLight: rgb{0xF7, 0xCF, 0xCC}, Fill: roseSoft, Stroke: rose, Label: roseSoft, Ink: rgb{0x7E, 0x34, 0x39}},
	toneButter:   {Tape: butterDeep, TapeLight: butter, Fill: butterDeep, Stroke: rgb{0xB8, 0x91, 0x3A}, Label: butter, Ink: rgb{0x6B, 0x4F, 0x12}},
	toneSage:     {Tape: rgb{0xB9, 0xD3, 0xBE}, TapeLight: sage, Fill: sage, Stroke: rgb{0x6E, 0x9C, 0x78}, Label: sage, Ink: rgb{0x2F, 0x5A, 0x3D}},
	toneLavender: {Tape: lavender, TapeLight: lavSoft, Fill: lavender, Stroke: plum, Label: lavSoft, Ink: rgb{0x5E, 0x3F, 0x55}},
}

// colours returns t's colours; an unknown tone is rose.
func (t cozyTone) colours() toneColours {
	if t < 0 || int(t) >= len(cozyTones) {
		return cozyTones[toneRose]
	}
	return cozyTones[t]
}

// Ornament settings, mm.
const (
	cozyFrameWidth = 0.4 // the cut frame
	cozyFrameR     = 4.0 // default corner radius of the cut frame
	cozyDash       = 1.5 // dashes of the cut frame, as the quote cards
	cozyDashSpace  = 1.0
	cozyBand       = 1.85 // washi stripe width
	cozyZig        = 0.19 // depth of a washi end's zigzag, × the tape height
	cozyHatch      = 1.3  // colour-in tape hatch spacing
	cozyHatchWidth = 0.26
	cozyThinLine   = 0.2  // colour-in tape outline
	cozyPillLine   = 0.32 // colour-in pill outline
	cozyDotWidth   = 0.42 // write-on line dot diameter
	cozyDotPitch   = 1.1  // write-on line dot spacing
	cozySnipPt     = 11.0 // snip hint size, pt
	cozySnipIcon   = 3.6  // snip scissors size
	cozySnipGap    = 1.6  // between the scissors and the hint
	// cozyViewBox is the size of the design's doodle coordinates.
	cozyViewBox = 24.0
	// cozyStrokeRatio is a doodle's outline width × its size: 1.4 of 24.
	cozyStrokeRatio = 1.4 / cozyViewBox
)

// cozyHandFont is the bundled lettering font the kit's handwritten hints
// are drawn in.
const cozyHandFont = "patrick-hand"

// gstate is the stroke and fill state an ornament saves and restores.
type gstate struct {
	dr, dg, db, fr, fg, fb int
	width                  float64
}

// saveGState returns pdf's current colours and line width.
func saveGState(pdf *pdfDoc) gstate {
	var s gstate
	s.dr, s.dg, s.db = pdf.GetDrawColor()
	s.fr, s.fg, s.fb = pdf.GetFillColor()
	s.width = pdf.GetLineWidth()
	return s
}

// restore sets pdf's colours and width back to s, turns any dash off and
// sets butt caps and mitre joins. fpdf cannot report the dash, caps or
// joins, so these are reset to the defaults newPDF leaves.
func (s gstate) restore(pdf *pdfDoc) {
	pdf.SetDashPattern([]float64{}, 0)
	pdf.SetLineCapStyle("butt")
	pdf.SetLineJoinStyle("miter")
	pdf.SetDrawColor(s.dr, s.dg, s.db)
	pdf.SetFillColor(s.fr, s.fg, s.fb)
	pdf.SetLineWidth(s.width)
}

// roundedRect paints b with corners of radius r (at most half a side) in
// style. fpdf's RoundedRect opens a graphics state (q) it never closes, so
// the kit draws its own path.
func roundedRect(pdf *pdfDoc, b Box, r float64, style string) {
	r = max(0, min(r, b.W/2, b.H/2))
	k := r * (4.0 / 3 * (math.Sqrt2 - 1)) // control distance of a quarter circle
	x1, y1, x2, y2 := b.X, b.Y, b.X+b.W, b.Y+b.H
	pdf.MoveTo(x1+r, y1)
	pdf.LineTo(x2-r, y1)
	pdf.CurveBezierCubicTo(x2-r+k, y1, x2, y1+r-k, x2, y1+r)
	pdf.LineTo(x2, y2-r)
	pdf.CurveBezierCubicTo(x2, y2-r+k, x2-r+k, y2, x2-r, y2)
	pdf.LineTo(x1+r, y2)
	pdf.CurveBezierCubicTo(x1+r-k, y2, x1, y2-r+k, x1, y2-r)
	pdf.LineTo(x1, y1+r)
	pdf.CurveBezierCubicTo(x1, y1+r-k, x1+r-k, y1, x1+r, y1)
	pdf.ClosePath()
	pdf.DrawPath(style)
}

func setDraw(pdf *pdfDoc, c rgb) { pdf.SetDrawColor(c.R, c.G, c.B) }
func setFill(pdf *pdfDoc, c rgb) { pdf.SetFillColor(c.R, c.G, c.B) }

// cozyFrame strokes the cut frame around b: a dashed rounded rectangle of
// corner radius r in the cut colour.
func cozyFrame(pdf *pdfDoc, b Box, r float64) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, cutLine)
	pdf.SetLineWidth(cozyFrameWidth)
	pdf.SetDashPattern([]float64{cozyDash, cozyDashSpace}, 0)
	roundedRect(pdf, b, r, "D")
}

// cozyPill fills b as a pill-shaped label background in tone, or, in
// colour-in, outlines it in ink on white. Callers draw the label on it.
func cozyPill(pdf *pdfDoc, b Box, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	r := min(b.H, b.W) / 2
	if colourIn {
		setFill(pdf, white)
		setDraw(pdf, ink)
		pdf.SetLineWidth(cozyPillLine)
		roundedRect(pdf, b, r, "FD")
		return
	}
	setFill(pdf, tone.colours().Label)
	roundedRect(pdf, b, r, "F")
}

// cozyWriteLine draws a dotted write-on line from x1 to x2 at y: round
// dots, zero-length dashes with round caps, in the light rule colour.
func cozyWriteLine(pdf *pdfDoc, x1, x2, y float64) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, ruleLine)
	pdf.SetLineWidth(cozyDotWidth)
	pdf.SetLineCapStyle("round")
	pdf.SetDashPattern([]float64{0, cozyDotPitch}, 0)
	pdf.Line(x1, y, x2, y)
}

// cozyWashi draws a strip of washi tape w × h centred on (cx, cy), turned
// deg degrees clockwise, with zigzag torn ends: two-tone stripes across
// the strip in tone, or, in colour-in, white with hatching and a thin ink
// outline.
func cozyWashi(pdf *pdfDoc, cx, cy, w, h, deg float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	a := deg * math.Pi / 180
	sin, cos := math.Sincos(a)
	// at turns a point of the strip, centred on the origin, onto the page.
	at := func(x, y float64) fpdf.PointType {
		return fpdf.PointType{X: cx + x*cos - y*sin, Y: cy + x*sin + y*cos}
	}
	hw, hh, z := w/2, h/2, cozyZig*h
	outline := []fpdf.PointType{
		at(-hw, -hh), at(-hw+z, -hh/2), at(-hw, 0), at(-hw+z, hh/2), at(-hw, hh),
		at(hw, hh), at(hw-z, hh/2), at(hw, 0), at(hw-z, -hh/2), at(hw, -hh),
	}
	c := tone.colours()
	if colourIn {
		setFill(pdf, white)
		pdf.Polygon(outline, "F")
		pdf.ClipPolygon(outline, false)
		setDraw(pdf, hatchLine)
		pdf.SetLineWidth(cozyHatchWidth)
		// Lines rising left to right, cozyHatch apart, each cut to the
		// strip's rectangle: (k + s, -s) for s in [-hh, hh].
		step := cozyHatch * math.Sqrt2
		for k := -hw - hh + step/2; k < hw+hh; k += step {
			lo, hi := max(-hh, -hw-k), min(hh, hw-k)
			if hi <= lo {
				continue
			}
			p, q := at(k+lo, -lo), at(k+hi, -hi)
			pdf.Line(p.X, p.Y, q.X, q.Y)
		}
		pdf.ClipEnd()
		setDraw(pdf, ink)
		pdf.SetLineWidth(cozyThinLine)
		pdf.SetLineJoinStyle("round")
		pdf.Polygon(outline, "D")
		return
	}
	setFill(pdf, c.TapeLight)
	pdf.Polygon(outline, "F")
	pdf.ClipPolygon(outline, false)
	setFill(pdf, c.Tape)
	for x := -hw; x < hw; x += 2 * cozyBand {
		x2 := min(x+cozyBand, hw)
		pdf.Polygon([]fpdf.PointType{at(x, -hh), at(x2, -hh), at(x2, hh), at(x, hh)}, "F")
	}
	pdf.ClipEnd()
}

// cozyDoodle draws a doodle size mm square centred on (cx, cy): filled in
// tone with a darker outline, or, in colour-in, outlined in ink on white.
type cozyDoodle func(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool)

// svgPen draws the design's doodle paths, in its 24-unit view box, onto a
// size mm square: it maps the coordinates and turns quadratic curves and
// circular arcs into the cubic curves fpdf draws.
type svgPen struct {
	pdf        *pdfDoc
	x0, y0, s  float64 // the square's top-left corner and mm per unit
	curX, curY float64 // the current point, in units
}

// newPen starts a pen on the size mm square centred on (cx, cy).
func newPen(pdf *pdfDoc, cx, cy, size float64) *svgPen {
	return &svgPen{pdf: pdf, x0: cx - size/2, y0: cy - size/2, s: size / cozyViewBox}
}

func (p *svgPen) x(u float64) float64 { return p.x0 + u*p.s }
func (p *svgPen) y(u float64) float64 { return p.y0 + u*p.s }

func (p *svgPen) moveTo(x, y float64) {
	p.pdf.MoveTo(p.x(x), p.y(y))
	p.curX, p.curY = x, y
}

func (p *svgPen) lineTo(x, y float64) {
	p.pdf.LineTo(p.x(x), p.y(y))
	p.curX, p.curY = x, y
}

func (p *svgPen) cubicTo(x1, y1, x2, y2, x, y float64) {
	p.pdf.CurveBezierCubicTo(p.x(x1), p.y(y1), p.x(x2), p.y(y2), p.x(x), p.y(y))
	p.curX, p.curY = x, y
}

// quadTo draws a quadratic curve (SVG Q) as the cubic curve it equals.
func (p *svgPen) quadTo(qx, qy, x, y float64) {
	x0, y0 := p.curX, p.curY
	p.cubicTo(x0+2*(qx-x0)/3, y0+2*(qy-y0)/3, x+2*(qx-x)/3, y+2*(qy-y)/3, x, y)
}

// arcTo draws a circular arc (SVG A with equal radii and no rotation) to
// (x, y), as cubic curves of at most 90° each. A radius too small to reach
// is scaled up, as SVG does.
func (p *svgPen) arcTo(r float64, large, sweep bool, x, y float64) {
	x0, y0 := p.curX, p.curY
	dx, dy := (x0-x)/2, (y0-y)/2
	d2 := dx*dx + dy*dy
	if d2 == 0 {
		return
	}
	if r*r < d2 {
		r = math.Sqrt(d2)
	}
	coef := math.Sqrt(math.Max(0, (r*r-d2)/d2))
	if large == sweep {
		coef = -coef
	}
	cx, cy := coef*dy+(x0+x)/2, -coef*dx+(y0+y)/2
	a0 := math.Atan2(y0-cy, x0-cx)
	da := math.Atan2(y-cy, x-cx) - a0
	if sweep && da < 0 {
		da += 2 * math.Pi
	} else if !sweep && da > 0 {
		da -= 2 * math.Pi
	}
	n := int(math.Ceil(math.Abs(da) / (math.Pi / 2)))
	step := da / float64(n)
	k := 4.0 / 3 * math.Tan(step/4)
	for i := range n {
		a, b := a0+float64(i)*step, a0+float64(i+1)*step
		sa, ca := math.Sincos(a)
		sb, cb := math.Sincos(b)
		ex, ey := cx+r*cb, cy+r*sb
		if i == n-1 {
			ex, ey = x, y
		}
		p.cubicTo(cx+r*ca-k*r*sa, cy+r*sa+k*r*ca, cx+r*cb+k*r*sb, cy+r*sb-k*r*cb, ex, ey)
	}
}

// circle draws a circle of radius r units centred on (x, y).
func (p *svgPen) circle(x, y, r float64, style string) {
	p.pdf.Circle(p.x(x), p.y(y), r*p.s, style)
}

// closeAndPaint closes the path and paints it in style.
func (p *svgPen) closeAndPaint(style string) {
	p.pdf.ClosePath()
	p.pdf.DrawPath(style)
}

// doodleInk sets pdf up for a doodle of size mm: round joins and caps,
// the outline width, and fill and stroke, or white and ink in colour-in.
func doodleInk(pdf *pdfDoc, size float64, fill, stroke rgb, colourIn bool) {
	pdf.SetLineJoinStyle("round")
	pdf.SetLineCapStyle("round")
	pdf.SetLineWidth(max(cozyThinLine, size*cozyStrokeRatio))
	if colourIn {
		fill, stroke = white, ink
	}
	setFill(pdf, fill)
	setDraw(pdf, stroke)
}

// cozySparkle draws a four-point sparkle with curved sides.
func cozySparkle(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	p.moveTo(12, 2.5)
	p.quadTo(13.2, 10.8, 21.5, 12)
	p.quadTo(13.2, 13.2, 12, 21.5)
	p.quadTo(10.8, 13.2, 2.5, 12)
	p.quadTo(10.8, 10.8, 12, 2.5)
	p.closeAndPaint("FD")
}

// cozyHeart draws a heart.
func cozyHeart(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	p.moveTo(12, 20.5)
	p.cubicTo(12, 20.5, 3.5, 15.2, 3.5, 9.2)
	p.arcTo(4.3, false, true, 12, 7.4)
	p.arcTo(4.3, false, true, 20.5, 9.2)
	p.cubicTo(20.5, 15.2, 12, 20.5, 12, 20.5)
	p.closeAndPaint("FD")
}

// cozyStarPoints is the design's five-point star.
var cozyStarPoints = [][2]float64{
	{12, 3.2}, {14.6, 8.6}, {20.5, 9.4}, {16.2, 13.4}, {17.3, 19.3},
	{12, 16.5}, {6.7, 19.3}, {7.8, 13.4}, {3.5, 9.4}, {9.4, 8.6},
}

// cozyStar draws a five-point star.
func cozyStar(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	for i, pt := range cozyStarPoints {
		if i == 0 {
			p.moveTo(pt[0], pt[1])
		} else {
			p.lineTo(pt[0], pt[1])
		}
	}
	p.closeAndPaint("FD")
}

// cozyFlower draws a five-petal flower: petals in tone around a butter
// centre (a rose centre on a butter flower).
func cozyFlower(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	for _, pt := range [][2]float64{{12, 7}, {16.8, 10.5}, {14.9, 16.1}, {9.1, 16.1}, {7.2, 10.5}} {
		p.circle(pt[0], pt[1], 3.6, "FD")
	}
	centre := toneButter
	if tone == toneButter {
		centre = toneRose
	}
	cc := centre.colours()
	doodleInk(pdf, size, cc.Fill, cc.Stroke, colourIn)
	p.circle(12, 12, 2.6, "FD")
}

// cozyLeaf draws a leaf with its vein.
func cozyLeaf(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	p.moveTo(5, 19)
	p.cubicTo(5, 10.5, 10.5, 5, 19, 5)
	p.cubicTo(19, 13.5, 13.5, 19, 5, 19)
	p.closeAndPaint("FD")
	p.moveTo(5, 19)
	p.lineTo(14, 10)
	pdf.DrawPath("D")
}

// cozyMoon draws a crescent moon.
func cozyMoon(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	p.moveTo(15.5, 3.8)
	p.arcTo(8.5, true, false, 20.2, 15.6)
	p.arcTo(7, false, true, 15.5, 3.8)
	p.closeAndPaint("FD")
}

// cozyScissors draws open scissors in the muted ink, never filled, so tone
// and colourIn change nothing; it is a cozyDoodle like the others.
func cozyScissors(pdf *pdfDoc, cx, cy, size float64, _ cozyTone, _ bool) {
	defer saveGState(pdf).restore(pdf)
	doodleInk(pdf, size, white, muted, false)
	p := newPen(pdf, cx, cy, size)
	p.circle(6, 6, 2.6, "D")
	p.circle(6, 18, 2.6, "D")
	p.moveTo(8.2, 7.6)
	p.lineTo(20, 18)
	p.moveTo(8.2, 16.4)
	p.lineTo(20, 6)
	pdf.DrawPath("D")
}

// cozySnipText is the default snip hint at the foot of a Cozy print sheet
// or page of cut-out cards (Labels.Snip, PageLabels.Snip).
const cozySnipText = "snip along the dashes"

// cozyTrimText is the default hint on the frame of a Cozy make page
// (PageLabels.Trim).
const cozyTrimText = "trim to your journal along the dashes"

// cozySnip draws the snip hint centred in page's bottom margin: scissors
// and text in muted Patrick Hand. It registers the font, and puts back the
// font and text colour selected before, so text drawn after it is
// unaffected.
func cozySnip(pdf *pdfDoc, page Page, text string) error {
	return cozySnipAt(pdf, page.Width/2, page.Height-MinMargin/2, text, false)
}

// cozySnipBox is the box of a snip hint whose text is textW wide, centred
// on (cx, mid): the scissors, the gap and the text, as tall as the taller.
func cozySnipBox(cx, mid, textW float64) Box {
	w := cozySnipIcon + cozySnipGap + textW
	h := max(lineHeight(cozySnipPt), cozySnipIcon)
	return Box{X: cx - w/2, Y: mid - h/2, W: w, H: h}
}

// cozySnipClear is how far the white band behind a snip hint on a cut
// line runs past it, each way along the line and across it.
const cozySnipClear = 1.0

// cozySnipAt draws the snip hint as cozySnip does, centred on (cx, mid).
// With onLine, the hint sits on a cut line: a white band behind it hides
// the dashes it crosses.
func cozySnipAt(pdf *pdfDoc, cx, mid float64, text string, onLine bool) error {
	if err := addLetteringFont(pdf, LetteringFont(cozyHandFont)); err != nil {
		return err
	}
	tr, tg, tb := pdf.GetTextColor()
	defer pdf.SetTextColor(tr, tg, tb)
	if f := pdf.font; f.family != "" {
		defer pdf.SetFont(f.family, f.style, f.size)
	}
	pdf.SetFont(cozyHandFont, "", cozySnipPt)
	b := cozySnipBox(cx, mid, pdf.GetStringWidth(text))
	if onLine {
		g := saveGState(pdf)
		setFill(pdf, white)
		pdf.Rect(b.X-cozySnipClear, mid-cozySnipClear, b.W+2*cozySnipClear, 2*cozySnipClear, "F")
		g.restore(pdf)
	}
	cozyScissors(pdf, b.X+cozySnipIcon/2, mid, cozySnipIcon, toneRose, false)
	pdf.SetTextColor(muted.R, muted.G, muted.B)
	pdf.Text(b.X+cozySnipIcon+cozySnipGap, baseline(mid-lineHeight(cozySnipPt)/2, cozySnipPt), text)
	return pdf.Error()
}

// cozyCutRect strokes the cut line around b with square corners, dashed
// like the cut frame, for pieces an image fills to the edge.
func cozyCutRect(pdf *pdfDoc, b Box) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, cutLine)
	pdf.SetLineWidth(cozyFrameWidth)
	pdf.SetDashPattern([]float64{cozyDash, cozyDashSpace}, 0)
	pdf.Rect(b.X, b.Y, b.W, b.H, "D")
}

// cozyStarWidth is the outline width of Cozy rating stars.
const cozyStarWidth = 0.3

// cozyRatingStars outlines empty rating stars, as starPoints shapes them
// in boxes, in rose with round joins.
func cozyRatingStars(pdf *pdfDoc, boxes []Box) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, rose)
	pdf.SetLineWidth(cozyStarWidth)
	pdf.SetLineJoinStyle("round")
	for _, b := range boxes {
		pdf.Polygon(starPoints(b), "D")
	}
}

// cozySpot is where a doodle goes: a Size mm square centred on (X, Y).
type cozySpot struct{ X, Y, Size float64 }

// box is the square of s.
func (s cozySpot) box() Box {
	return Box{X: s.X - s.Size/2, Y: s.Y - s.Size/2, W: s.Size, H: s.Size}
}

// draw draws doodle d on s in tone.
func (s cozySpot) draw(pdf *pdfDoc, d cozyDoodle, tone cozyTone, colourIn bool) {
	d(pdf, s.X, s.Y, s.Size, tone, colourIn)
}

// cozyTape is a strip of washi tape W × H centred on (X, Y), turned Deg
// degrees clockwise.
type cozyTape struct{ X, Y, W, H, Deg float64 }

// bounds is the upright box around t.
func (t cozyTape) bounds() Box {
	sin, cos := math.Sincos(t.Deg * math.Pi / 180)
	hw := math.Abs(cos)*t.W/2 + math.Abs(sin)*t.H/2
	hh := math.Abs(sin)*t.W/2 + math.Abs(cos)*t.H/2
	return Box{X: t.X - hw, Y: t.Y - hh, W: 2 * hw, H: 2 * hh}
}

// draw draws t in tone.
func (t cozyTape) draw(pdf *pdfDoc, tone cozyTone, colourIn bool) {
	cozyWashi(pdf, t.X, t.Y, t.W, t.H, t.Deg, tone, colourIn)
}

// cozyTapeTones are the tones washi tape takes in turn along a sheet.
var cozyTapeTones = [...]cozyTone{toneRose, toneButter, toneSage, toneLavender}

// cozyTapeTone is the tone of the i-th tape of a sheet.
func cozyTapeTone(i int) cozyTone { return cozyTapeTones[i%len(cozyTapeTones)] }

// cozyOrn is one ornament placed on a page: a strip of washi tape, or a
// doodle, on a white disc when it sits on the cut frame so the dashes do
// not run through it.
type cozyOrn struct {
	Tape   cozyTape
	Spot   cozySpot
	Doodle cozyDoodle // nil for tape
	Tone   cozyTone
	Disc   bool
}

// tapeOrn is washi tape t in tone.
func tapeOrn(t cozyTape, tone cozyTone) cozyOrn { return cozyOrn{Tape: t, Tone: tone} }

// doodleOrn is doodle d of size mm in tone; disc puts it on a white disc.
func doodleOrn(d cozyDoodle, size float64, tone cozyTone, disc bool) cozyOrn {
	return cozyOrn{Doodle: d, Spot: cozySpot{Size: size}, Tone: tone, Disc: disc}
}

// at is o centred on (x, y).
func (o cozyOrn) at(x, y float64) cozyOrn {
	o.Tape.X, o.Tape.Y = x, y
	o.Spot.X, o.Spot.Y = x, y
	return o
}

// box is the upright box o takes.
func (o cozyOrn) box() Box {
	if o.Doodle == nil {
		return o.Tape.bounds()
	}
	return o.Spot.box()
}

// draw draws o, as outlines in colour-in.
func (o cozyOrn) draw(pdf *pdfDoc, colourIn bool) {
	if o.Doodle == nil {
		o.Tape.draw(pdf, o.Tone, colourIn)
		return
	}
	if o.Disc {
		g := saveGState(pdf)
		setFill(pdf, white)
		pdf.Circle(o.Spot.X, o.Spot.Y, o.Spot.Size/2, "F")
		g.restore(pdf)
	}
	o.Spot.draw(pdf, o.Doodle, o.Tone, colourIn)
}

// drawOrns draws orns in order.
func drawOrns(pdf *pdfDoc, orns []cozyOrn, colourIn bool) {
	for _, o := range orns {
		o.draw(pdf, colourIn)
	}
}

// cozyBesideGap is the room between ornaments set beside each other.
const cozyBesideGap = 2.5

// cozyBeside sets ornaments beside core, centred down band: left ones
// from core's left side outwards, right ones from its right side, each
// cozyBesideGap from the last. A side stops at the first ornament that
// would leave band, so only those that fit are returned.
func cozyBeside(band, core Box, left, right []cozyOrn) []cozyOrn {
	var out []cozyOrn
	mid := band.Y + band.H/2
	x := core.X
	for _, o := range left {
		w := o.box().W
		x -= cozyBesideGap + w
		p := o.at(x+w/2, mid)
		if !boxInside(p.box(), band) {
			break
		}
		out = append(out, p)
	}
	x = core.X + core.W
	for _, o := range right {
		w := o.box().W
		p := o.at(x+cozyBesideGap+w/2, mid)
		if !boxInside(p.box(), band) {
			break
		}
		out = append(out, p)
		x += cozyBesideGap + w
	}
	return out
}

// cozyRibbon fills b as a banner with notched ends, each notch notch deep,
// in tone's label colour, or, in colour-in, outlines it in ink on white.
func cozyRibbon(pdf *pdfDoc, b Box, notch float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	pts := []fpdf.PointType{
		{X: b.X, Y: b.Y}, {X: b.X + b.W, Y: b.Y}, {X: b.X + b.W - notch, Y: b.Y + b.H/2},
		{X: b.X + b.W, Y: b.Y + b.H}, {X: b.X, Y: b.Y + b.H}, {X: b.X + notch, Y: b.Y + b.H/2},
	}
	if colourIn {
		setFill(pdf, white)
		setDraw(pdf, ink)
		pdf.SetLineWidth(cozyPillLine)
		pdf.SetLineJoinStyle("round")
		pdf.Polygon(pts, "FD")
		return
	}
	setFill(pdf, tone.colours().Label)
	pdf.Polygon(pts, "F")
}

// cozyCellLine is the border width of Cozy day cells and table cards.
const cozyCellLine = 0.34

// cozyCell paints a day cell or card b with corners of radius r: its
// border in line, dashed when dashed, over fill if fill is not nil.
func cozyCell(pdf *pdfDoc, b Box, r float64, line rgb, fill *rgb, dashed bool) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, line)
	pdf.SetLineWidth(cozyCellLine)
	style := "D"
	if fill != nil {
		setFill(pdf, *fill)
		style = "FD"
	}
	if dashed {
		pdf.SetDashPattern([]float64{cozyDash, cozyDashSpace}, 0)
	}
	roundedRect(pdf, b, r, style)
}

// cozyTopFill fills b in c with its top corners rounded to r: a header row
// inside a rounded card.
func cozyTopFill(pdf *pdfDoc, b Box, r float64, c rgb) {
	defer saveGState(pdf).restore(pdf)
	setFill(pdf, c)
	r = max(0, min(r, b.W/2, b.H/2))
	roundedRect(pdf, b, r, "F")
	pdf.Rect(b.X, b.Y+r, b.W, b.H-r, "F")
}

// boxesMeet reports whether a and b share any area, give or take a
// rounding error.
func boxesMeet(a, b Box) bool {
	return a.X < b.X+b.W-fitTolerance && b.X < a.X+a.W-fitTolerance &&
		a.Y < b.Y+b.H-fitTolerance && b.Y < a.Y+a.H-fitTolerance
}

// cozyLeafFlipped draws cozyLeaf mirrored left to right, to pair with it.
func cozyLeafFlipped(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Fill, c.Stroke, colourIn)
	p := newPen(pdf, cx, cy, size)
	p.moveTo(19, 19)
	p.cubicTo(19, 10.5, 13.5, 5, 5, 5)
	p.cubicTo(5, 13.5, 10.5, 19, 19, 19)
	p.closeAndPaint("FD")
	p.moveTo(19, 19)
	p.lineTo(10, 10)
	pdf.DrawPath("D")
}

// cozyQuoteMark draws a round badge in tone's label colour with an opening
// quote mark on it in tone's stroke colour: two balls with tails curling
// up to the right.
func cozyQuoteMark(pdf *pdfDoc, cx, cy, size float64, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	c := tone.colours()
	doodleInk(pdf, size, c.Label, c.Label, colourIn)
	p := newPen(pdf, cx, cy, size)
	style := "F"
	if colourIn {
		style = "FD"
	}
	p.circle(12, 12, 11, style)
	doodleInk(pdf, size, c.Stroke, c.Stroke, colourIn)
	for _, x := range []float64{8.4, 15.6} {
		p.circle(x, 14.4, 2.5, "FD")
	}
	pdf.SetLineWidth(1.6 * p.s)
	for _, x := range []float64{8.4, 15.6} {
		p.moveTo(x-2.3, 13.8)
		p.quadTo(x-2.4, 8.4, x+1.9, 6.8)
		pdf.DrawPath("D")
	}
}

// cozyBack is a label background on a Cozy card: a pill, or a ribbon with
// notched ends, in its tone, drawn before the label on it.
type cozyBack struct {
	Box    Box
	Tone   cozyTone
	Ribbon bool
}

// draw draws b, as an outline in colour-in.
func (b cozyBack) draw(pdf *pdfDoc, colourIn bool) {
	if b.Ribbon {
		cozyRibbon(pdf, b.Box, min(b.Box.H/2, cozyCardNotch), b.Tone, colourIn)
		return
	}
	cozyPill(pdf, b.Box, b.Tone, colourIn)
}

// cozyCardNotch is the depth of the notches of a ribbon behind a label on
// a card.
const cozyCardNotch = 1.5

// cozyDress is what a Cozy quote, recipe or plant card adds to its
// content: label backs drawn under their labels, checkboxes drawn in
// place of bullets (rounded squares in sage, ink in colour-in), and
// ornaments in its free space.
type cozyDress struct {
	Backs  []cozyBack
	Checks []Box
	Orns   []cozyOrn
}

// draw draws the backs and checkboxes of d; its ornaments are drawn last,
// over the content, by drawOrns.
func (d cozyDress) draw(pdf *pdfDoc, colourIn bool) {
	for _, b := range d.Backs {
		b.draw(pdf, colourIn)
	}
	line := sageDeep
	if colourIn {
		line = ink
	}
	for _, c := range d.Checks {
		cozyCell(pdf, c, c.W/3, line, nil, false)
	}
}

// cozyFree returns the ornaments of orns, in order, that lie inside within
// and meet none of avoid nor an ornament kept before them.
func cozyFree(orns []cozyOrn, within Box, avoid []Box) []cozyOrn {
	var out []cozyOrn
	taken := slices.Clone(avoid)
	for _, o := range orns {
		b := o.box()
		if !boxInside(b, within) || slices.ContainsFunc(taken, func(a Box) bool { return boxesMeet(a, b) }) {
			continue
		}
		out = append(out, o)
		taken = append(taken, b)
	}
	return out
}

// cozyLabelBack is the box of a back behind a label whose line box is b:
// padX wider each side and padY taller each way.
func cozyLabelBack(b Box, padX, padY float64) Box {
	return Box{X: b.X - padX, Y: b.Y - padY, W: b.W + 2*padX, H: b.H + 2*padY}
}

// cozyCardIn is how far ornaments inside a card keep from its cut line.
const cozyCardIn = cozyFrameWidth

// cozyCardRoom is the part of card that ornaments inside it may take.
func cozyCardRoom(card Box) Box { return inset(card, cozyCardIn) }
