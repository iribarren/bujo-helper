package sheet

import (
	"bytes"
	"fmt"
	"image/color"
	"math"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// cozyDash is how fpdf writes the dash of the cozy cut frame, and
// noDash how it writes the dash reset after it.
var (
	cozyDashOp = fmt.Sprintf("[%.2f %.2f] 0.00 d", cozyDash*ptPerMM, cozyDashSpace*ptPerMM)
	noDashOp   = "[] 0.00 d"
)

// cozyFormatCase is a print sheet drawn in both styles.
type cozyFormatCase struct {
	Name string
	Opts Options
}

// cozyFormatCases are every print format, with a header where it prints
// one, and the framed crop modes, whose pieces have their own border.
func cozyFormatCases() []cozyFormatCase {
	var cases []cozyFormatCase
	for _, f := range Formats {
		cases = append(cases, cozyFormatCase{f.ID, Options{Format: f.ID, Header: "Places of 2026"}})
	}
	cases = append(cases,
		cozyFormatCase{"fullpage without header", Options{Format: fullFormat}},
		cozyFormatCase{"checklist without header", Options{Format: checkFormat}},
	)
	for _, c := range CropModes {
		if c.ID != DefaultCrop {
			cases = append(cases, cozyFormatCase{"crop " + c.ID, Options{Crop: c.ID}})
		}
	}
	return cases
}

// cozyOf is opts in the Cozy style.
func cozyOf(opts Options) Options {
	opts.Style = StyleCozy
	return opts
}

// pageObjectStream matches a page object and the content stream right
// after it, as fpdf writes them.
var pageObjectStream = regexp.MustCompile(`(?s)<</Type /Page\n/Parent \d+ 0 R\n/Resources \d+ 0 R\n/Contents \d+ 0 R>>\nendobj\n\d+ 0 obj\n<</Length \d+>>\nstream\n(.*?)endstream`)

// pageStreamList returns the content streams of the pages of an
// uncompressed PDF, in order, with image names replaced by "/I".
func pageStreamList(pdf []byte) []string {
	var out []string
	for _, m := range pageObjectStream.FindAllSubmatch(pdf, -1) {
		out = append(out, imageName.ReplaceAllString(string(m[1]), "/I Do"))
	}
	return out
}

// drawnImage matches an image drawn at its place and size.
var drawnImage = regexp.MustCompile(`q [0-9. -]+ cm /I Do Q`)

// pageLayout is what a page shows that a style must not move: its images
// and its lines of text, where they are.
type pageLayout struct {
	Images []string
	Texts  []streamText
}

// layoutOf returns the layout of each page stream; the snip hint is
// drawn in its own colour and is not part of it.
func layoutOf(streams []string) []pageLayout {
	out := make([]pageLayout, len(streams))
	for i, s := range streams {
		out[i].Images = drawnImage.FindAllString(s, -1)
		for _, t := range shownTexts(s) {
			t.Grey = "" // a style may tint text; it must not move it
			out[i].Texts = append(out[i].Texts, t)
		}
	}
	return out
}

// Cozy restyles every format: the page streams differ from Classic and
// the cut frame is dashed, its dash reset after it.
func TestCozyRestylesEveryFormat(t *testing.T) {
	paths := creditFixtures(t)
	for _, c := range cozyFormatCases() {
		t.Run(c.Name, func(t *testing.T) {
			classic := pageStreams(render(t, paths, c.Opts))
			cozy := pageStreams(render(t, paths, cozyOf(c.Opts)))
			if cozy == classic {
				t.Fatal("cozy draws the same page as classic")
			}
			i := strings.Index(cozy, cozyDashOp)
			if i < 0 {
				t.Fatalf("no cozy dash %q in\n%s", cozyDashOp, cozy)
			}
			if !strings.Contains(cozy[i:], noDashOp) {
				t.Errorf("the cozy dash is never reset")
			}
		})
	}
}

// Cover sheets cut by bleed or by nothing have no cut line to restyle,
// and Cozy prints them as Classic does.
func TestCozyLeavesBleedAndUncutCoversAlone(t *testing.T) {
	paths := creditFixtures(t)
	for _, cut := range []string{bleedCut, noCut} {
		for _, crop := range []string{DefaultCrop, squareCrop, walletCrop} {
			opts := Options{Cut: cut, Crop: crop}
			// The page streams, not the bytes: fpdf orders images of the
			// same width in map order: its catalog sort compares widths only.
			if pageStreams(render(t, paths, cozyOf(opts))) != pageStreams(render(t, paths, opts)) {
				t.Errorf("cut %s, crop %s: cozy changed the PDF", cut, crop)
			}
		}
	}
}

// coverFixtures writes n covers in turn tall, square and wide, titled
// with and without a creator.
func coverFixtures(t *testing.T, n int) []string {
	t.Helper()
	dir := t.TempDir()
	shapes := []struct {
		name string
		w, h int
	}{{"Dune - Frank Herbert.jpg", 20, 30}, {"Square.png", 20, 20}, {"A Very Long Title For A Wide Picture - Someone.jpg", 30, 20}}
	paths := make([]string, n)
	for i := range paths {
		s := shapes[i%len(shapes)]
		paths[i] = writeImage(t, dir, fmt.Sprintf("%03d %s", i, s.name), s.w, s.h, color.RGBA{uint8(40 * i), 120, 160, 255})
	}
	return paths
}

// Cozy keeps the layout of every format on every paper: the same pages,
// each with the same images and lines of text in the same places.
func TestCozyKeepsTheLayout(t *testing.T) {
	for _, paper := range []string{DefaultPaper, "letter", "a5"} {
		for _, c := range cozyFormatCases() {
			t.Run(paper+" "+c.Name, func(t *testing.T) {
				opts := c.Opts
				opts.Paper = paper
				per, err := opts.PerPage()
				if err != nil {
					t.Fatal(err)
				}
				paths := coverFixtures(t, per+1) // a second page
				classic := pageStreamList(render(t, paths, opts))
				cozy := pageStreamList(render(t, paths, cozyOf(opts)))
				if len(cozy) != len(classic) {
					t.Fatalf("cozy prints %d pages, classic %d", len(cozy), len(classic))
				}
				want, got := layoutOf(classic), layoutOf(cozy)
				for i := range want {
					if !reflect.DeepEqual(got[i], want[i]) {
						t.Errorf("page %d: cozy layout\n%v\nwant\n%v", i+1, got[i], want[i])
					}
				}
			})
		}
	}
}

// Every point Cozy draws lies on the page.
func TestCozyDrawsOnThePage(t *testing.T) {
	paths := coverFixtures(t, 7)
	for _, c := range cozyFormatCases() {
		t.Run(c.Name, func(t *testing.T) {
			page := Box{W: A4.Width, H: A4.Height}
			for _, p := range pathPointsMM(pageStreams(render(t, paths, cozyOf(c.Opts)))) {
				if !inBox(p, page) {
					t.Errorf("point %v is off the page", p)
				}
			}
		})
	}
}

// fillOpsOutsideText returns the fill colour operators of stream that are
// not part of a line of text.
func fillOpsOutsideText(stream string) []string {
	return cozyFillOps(shownText.ReplaceAllString(stream, ""))
}

// In Colour-in, the formats that have it fill their ornaments white only:
// every other fill colour is one Classic uses too (images, text) or the
// snip hint's text.
func TestCozyColourInFillsOnlyWhite(t *testing.T) {
	paths := creditFixtures(t)
	for _, f := range Formats {
		if !f.UsesLettering {
			continue
		}
		t.Run(f.ID, func(t *testing.T) {
			opts := Options{Format: f.ID, Header: "Places of 2026", Font: "pacifico", ColourIn: true}
			allowed := map[string]bool{
				rgbOp(white, "rg"): true,
				"1.000 g":          true,
				rgbOp(muted, "rg"): true, // the snip hint's text
			}
			for _, op := range cozyFillOps(pageStreams(render(t, paths, opts))) {
				allowed[op] = true
			}
			for _, op := range fillOpsOutsideText(pageStreams(render(t, paths, cozyOf(opts)))) {
				if !allowed[op] {
					t.Errorf("colour-in fills with %s", op)
				}
			}
		})
	}
}

// creditTexts returns the lines of text of the pages after the first
// skip pages.
func creditTexts(t *testing.T, pdf []byte, skip int) []string {
	t.Helper()
	var out []string
	for _, s := range pageStreamList(pdf)[skip:] {
		for _, l := range shownTexts(s) {
			out = append(out, l.Text)
		}
	}
	return out
}

// A Cozy sheet that draws the snip hint embeds Patrick Hand, so its
// credits name it, once; Classic credits do not change.
func TestCozyCreditsNamePatrickHand(t *testing.T) {
	paths := creditFixtures(t)
	hand := LetteringFont(cozyHandFont)
	entry := hand.Label + " — " + hand.Licence
	tests := []struct {
		name  string
		opts  Options
		count int // times the credits name Patrick Hand
	}{
		{"classic cards", Options{Format: cardsFormat}, 0},
		{"cozy cards", cozyOf(Options{Format: cardsFormat}), 1},
		{"cozy cards lettered in Patrick Hand", cozyOf(Options{Format: cardsFormat, Font: cozyHandFont}), 1},
		{"cozy stubs", cozyOf(Options{Format: stubsFormat}), 1},
		{"cozy covers", cozyOf(Options{}), 1},
		{"cozy bleed covers", cozyOf(Options{Cut: bleedCut}), 0},
		{"cozy full page", cozyOf(Options{Format: fullFormat, Header: "Places"}), 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tt.opts.Credits = true
			out := render(t, paths, tt.opts)
			embeds := bytes.Contains(out, []byte("/BaseFont /utf8"+cozyHandFont))
			if embeds != (tt.count > 0) && tt.opts.Font != cozyHandFont {
				t.Errorf("embeds Patrick Hand = %v, want %v", embeds, tt.count > 0)
			}
			per, err := tt.opts.PerPage()
			if err != nil {
				t.Fatal(err)
			}
			sheets := (len(paths) + per - 1) / per
			if tt.opts.Format == fullFormat {
				sheets = 1
			}
			n := 0
			for _, l := range creditTexts(t, out, sheets) {
				if l == entry {
					n++
				}
			}
			if n != tt.count {
				t.Errorf("credits name %q %d times, want %d", entry, n, tt.count)
			}
			pages, err := tt.opts.CreditPages(paths)
			if err != nil {
				t.Fatal(err)
			}
			if got := len(pageStreamList(out)) - sheets; got != pages {
				t.Errorf("%d credits pages, CreditPages says %d", got, pages)
			}
		})
	}
}

// A Cozy review card's tape stays on the cover side, inside the card, and
// its flower sits in the text column beside the stars, clear of the text,
// the stars and the writing lines.
func TestCozyCardOrnamentsAvoidText(t *testing.T) {
	for _, r := range cardRatios {
		c := layoutCard(Box{X: 10, Y: 20, W: CardWidth, H: CardHeight}, r)
		o := cozyCardOrnaments(c)
		tape := o.Tape.bounds()
		if !boxInside(tape, c.Card) || tape.X+tape.W > c.Text.X {
			t.Errorf("ratio %v: tape %v leaves the card or reaches the text column %v", r, tape, c.Text)
		}
		flower := o.Flower.box()
		if !boxInside(flower, c.Text) {
			t.Errorf("ratio %v: flower %v outside the text column %v", r, flower, c.Text)
		}
		for _, b := range append([]Box{c.Title, c.Creator, c.Date}, c.Stars...) {
			if overlap(flower, b) {
				t.Errorf("ratio %v: flower %v overlaps %v", r, flower, b)
			}
		}
		if bottom := flower.Y + flower.H; bottom >= c.Lines[0].Y {
			t.Errorf("ratio %v: flower reaches %v, the first writing line is at %v", r, bottom, c.Lines[0].Y)
		}
	}
}

// admitWidth measures label as "ADMIT ONE" is drawn.
func admitWidth(t *testing.T, label string) float64 {
	t.Helper()
	pdf := newPDF(A4)
	if err := addTextFonts(pdf); err != nil {
		t.Fatal(err)
	}
	pdf.SetFont(textFont, "B", admitFontSize)
	return pdf.GetStringWidth(label)
}

// A Cozy ticket stub's tape stays left of the text column, inside the
// stub, and its sparkle and heart sit on the stub end, clear of "ADMIT
// ONE", or are left out when the label leaves no room.
func TestCozyStubOrnamentsAvoidText(t *testing.T) {
	for _, r := range cardRatios {
		s := layoutStub(Box{X: 10, Y: 20, W: StubWidth, H: StubHeight}, r)
		for _, label := range []string{admitText, "ENTRADA", "UNA ENTRADA PARA DOS PERSONAS"} {
			w := min(admitWidth(t, label), s.Admit.H)
			o := cozyStubOrnaments(s, w)
			tape := o.Tape.bounds()
			if !boxInside(tape, s.Main) || tape.X+tape.W > s.Text.X {
				t.Errorf("ratio %v: tape %v leaves the stub or reaches the text column %v", r, tape, s.Text)
			}
			if !o.Doodles {
				if w < s.Admit.H/2 {
					t.Errorf("%q: no doodles beside a short label", label)
				}
				continue
			}
			text := Box{X: s.Admit.X, Y: s.Admit.Y + (s.Admit.H-w)/2, W: s.Admit.W, H: w}
			for _, d := range []Box{o.Sparkle.box(), o.Heart.box()} {
				if !boxInside(d, s.Admit) || overlap(d, text) {
					t.Errorf("%q: doodle %v leaves %v or overlaps the label %v", label, d, s.Admit, text)
				}
			}
		}
	}
}

// A Cozy polaroid's tape and sparkle stay inside the frame and clear of
// the caption, and its heart sits in the caption beside the text, at
// every size and caption length.
func TestCozyPolaroidOrnamentsAvoidTheCaption(t *testing.T) {
	pdf := newPDF(A4)
	if err := addTextFonts(pdf); err != nil {
		t.Fatal(err)
	}
	for _, size := range Sizes {
		w, h := polaroidFrame(size.CoverHeight)
		for _, r := range cardRatios {
			p := layoutPolaroid(Box{X: 10, Y: 20, W: w, H: h}, r)
			pdf.SetFont(textFont, "", p.FontSize)
			for i, title := range []string{"", "Up", "The House in the Cerulean Sea and Other Stories"} {
				lines := layoutPolaroidCaption(p.Caption, title, p.FontSize, pdf.GetStringWidth)
				o := cozyPolaroidOrnaments(p, i, lines)
				name := fmt.Sprintf("%s, ratio %v, %q", size.ID, r, title)
				if !boxInside(o.Tape.bounds(), p.Frame) {
					t.Errorf("%s: tape %v leaves the frame %v", name, o.Tape.bounds(), p.Frame)
				}
				spark := o.Sparkle.box()
				if !boxInside(spark, p.Frame) || overlap(spark, p.Caption) || overlap(spark, p.Window) {
					t.Errorf("%s: sparkle %v leaves the frame or meets the caption or window", name, spark)
				}
				if !o.HasHeart {
					if len(lines) == 0 {
						t.Errorf("%s: no heart in an empty caption", name)
					}
					continue
				}
				heart := o.Heart.box()
				if !boxInside(heart, p.Caption) {
					t.Errorf("%s: heart %v outside the caption %v", name, heart, p.Caption)
				}
				for _, l := range lines {
					if overlap(heart, l.Box) {
						t.Errorf("%s: heart %v overlaps the line %v", name, heart, l.Box)
					}
				}
			}
		}
	}
}

// The tape and sparkle beside a header stay in its band and clear of the
// text, and are left out when the text leaves no room.
func TestCozyHeaderOrnamentsStayBesideTheText(t *testing.T) {
	band := Box{X: MinMargin, Y: 30, W: A5.Width - 2*MinMargin, H: FullPageHeaderHeight}
	for _, w := range []float64{0, 20, 60, 90, band.W} {
		o := cozyHeaderOrnaments(band, w)
		want := w <= band.W-2*(headerOrnGap+o.Tape.bounds().W)
		if o.Fits != want {
			t.Errorf("text %v mm: fits = %v, want %v", w, o.Fits, want)
		}
		if !o.Fits {
			continue
		}
		text := Box{X: band.X + (band.W-w)/2, Y: band.Y, W: w, H: band.H}
		for _, b := range []Box{o.Tape.bounds(), o.Sparkle.box()} {
			if !boxInside(b, band) || overlap(b, text) {
				t.Errorf("text %v mm: ornament %v leaves the band or meets the text", w, b)
			}
		}
	}
}

// pageCells returns the cells of a full page of opts on its paper.
func pageCells(t *testing.T, opts Options) (Page, []Box) {
	t.Helper()
	g, err := opts.Grid()
	if err != nil {
		t.Fatal(err)
	}
	pages, err := g.Cells(g.PerPage())
	if err != nil {
		t.Fatal(err)
	}
	return g.Page, pages[0]
}

// The page frame of a Cozy full page or checklist, and the snip hint of
// every other Cozy format, stay in the page margins, clear of every cell
// and header band on every paper.
func TestCozyPageOrnamentsStayInTheMargins(t *testing.T) {
	snipTop := MinMargin/2 + max(lineHeight(cozySnipPt), cozySnipIcon)/2
	if snipTop > MinMargin {
		t.Fatalf("the snip hint reaches %v mm above the page foot, past the %v mm margin", snipTop, MinMargin)
	}
	for _, paper := range Papers {
		for _, c := range cozyFormatCases() {
			opts := c.Opts
			opts.Paper = paper.ID
			page, cells := pageCells(t, opts)
			frame := cozyPageFrame(page)
			inner := Box{X: frame.X, Y: frame.Y, W: frame.W, H: frame.H}
			for _, cell := range cells {
				if cell.Y+cell.H > page.Height-snipTop+fitTolerance {
					t.Errorf("%s %s: cell %v reaches the snip hint", paper.ID, c.Name, cell)
				}
				if !boxInside(cell, padded(inner, MinMargin-cozyPageInset)) {
					t.Errorf("%s %s: cell %v reaches the page frame %v", paper.ID, c.Name, cell, frame)
				}
			}
			if f, _ := FormatByID(opts.Format); f.UsesHeader {
				g, _ := opts.Grid()
				if band, ok := fullPageHeaderBox(g, opts.header() != ""); ok && !boxInside(band, padded(inner, MinMargin-cozyPageInset)) {
					t.Errorf("%s %s: header band %v reaches the page frame", paper.ID, c.Name, band)
				}
			}
		}
	}
}

// lastFont returns the font operand of the last Tf in stream.
func lastFont(stream string) string {
	font := ""
	for _, o := range streamOps(stream) {
		if o.Op == "Tf" && len(o.Args) > 0 {
			font = strings.Join(o.Args, " ")
		}
	}
	return font
}

// The snip hint puts back the font selected before it, so the text drawn
// after it keeps its font, and leaves the text colour as it was.
func TestCozySnipRestoresTheFont(t *testing.T) {
	pdf := newPDF(A4)
	pdf.SetCompression(false)
	if err := addTextFonts(pdf); err != nil {
		t.Fatal(err)
	}
	pdf.AddPage()
	pdf.SetFont(textFont, "B", 9)
	pdf.SetTextColor(0x22, 0x22, 0x22)
	pdf.RawWriteStr(cozyMark)
	if err := cozySnip(pdf, A4, cozySnipText); err != nil {
		t.Fatal(err)
	}
	pdf.RawWriteStr(cozyEnd)
	if got, want := pdf.font, (fontChoice{family: textFont, style: "B", size: 9}); got != want {
		t.Errorf("font after the snip = %+v, want %+v", got, want)
	}
	if r, g, b := pdf.GetTextColor(); r != 0x22 || g != 0x22 || b != 0x22 {
		t.Errorf("text colour after the snip = %d %d %d", r, g, b)
	}
	var out bytes.Buffer
	if err := pdf.Output(&out); err != nil {
		t.Fatal(err)
	}
	s := pageStreams(out.Bytes())
	before, snip := s[:strings.Index(s, cozyMark)], s[strings.Index(s, cozyMark):strings.Index(s, cozyEnd)]
	if lastFont(snip) != lastFont(before) {
		t.Errorf("the snip leaves font %q selected, want %q", lastFont(snip), lastFont(before))
	}
}

// A Cozy review card whose cover area is narrower than the tape shrinks
// the tape to fit it, or leaves it out, so the tape never reaches the
// text column; a card with no stars has no flower and does not fail.
func TestCozyCardOrnamentsFitANarrowCoverAndNoStars(t *testing.T) {
	card := Box{X: 10, Y: 20, W: CardWidth, H: CardHeight}
	for _, textX := range []float64{40, 22, 17, 14, 11} {
		c := layoutCard(card, 2.0/3)
		c.Text.W += c.Text.X - textX
		c.Text.X = textX
		c.Cover = Box{X: card.X + 1, Y: c.Cover.Y, W: max(0.5, textX-cardTextGap-card.X-2), H: c.Cover.H}
		o := cozyCardOrnaments(c)
		if !o.HasTape {
			if room := textX - cardTextGap - card.X - cozyInset; room >= cardTapeW {
				t.Errorf("text at %v: no tape in %v mm of room", textX, room)
			}
			continue
		}
		tape := o.Tape.bounds()
		if tape.X < card.X+cozyInset-fitTolerance || tape.X+tape.W > textX-cardTextGap+fitTolerance {
			t.Errorf("text at %v: tape %v leaves the cover area", textX, tape)
		}
	}
	c := layoutCard(card, 2.0/3)
	c.Stars = nil
	if o := cozyCardOrnaments(c); o.HasFlower {
		t.Errorf("a card with no stars has a flower %v", o.Flower)
	}
}

// SetFont remembers a font only when fpdf selects it: a font fpdf
// rejects leaves the remembered font as it was.
func TestSetFontRemembersOnlyASelectedFont(t *testing.T) {
	pdf := newPDF(A4)
	if err := addTextFonts(pdf); err != nil {
		t.Fatal(err)
	}
	pdf.AddPage()
	pdf.SetFont(textFont, "B", 9)
	want := fontChoice{family: textFont, style: "B", size: 9}
	if pdf.font != want {
		t.Fatalf("font = %+v, want %+v", pdf.font, want)
	}
	pdf.SetFont("no-such-font", "", 12)
	if pdf.Ok() {
		t.Fatal("fpdf selected a font it does not have")
	}
	if pdf.font != want {
		t.Errorf("after a rejected font, font = %+v, want %+v", pdf.font, want)
	}
}

// snipFormatCases are cozyFormatCases in every cover size a format or
// crop takes, and covers in every cut mode.
func snipFormatCases(t *testing.T) []cozyFormatCase {
	t.Helper()
	var cases []cozyFormatCase
	for _, c := range cozyFormatCases() {
		f, err := FormatByID(c.Opts.Format)
		if err != nil {
			t.Fatal(err)
		}
		crop, err := c.Opts.cropMode()
		if err != nil {
			t.Fatal(err)
		}
		if !f.UsesSize || !crop.UsesSize {
			cases = append(cases, c)
			continue
		}
		for _, s := range Sizes {
			opts := c.Opts
			opts.Size = s.ID
			cases = append(cases, cozyFormatCase{c.Name + " " + s.ID, opts})
		}
	}
	for _, cut := range CutModes {
		if cut.ID != DefaultCut {
			cases = append(cases, cozyFormatCase{"cut " + cut.ID, Options{Cut: cut.ID}})
		}
	}
	return cases
}

// Every Cozy print sheet with a cut line draws the snip hint, in English
// or in the app's Spanish, once on each page: centred on the page, inside
// its bottom margin and side margins, and clear of every cell of a full
// page, on every paper. A sheet without a cut line draws none.
func TestCozySnipHintFitsEveryPrintFormat(t *testing.T) {
	hints := []struct {
		name   string
		labels Labels
		text   string
	}{
		{"english", Labels{}, cozySnipText},
		{"spanish", Labels{Snip: spanishSnip}, spanishSnip},
	}
	for _, paper := range []string{DefaultPaper, "letter", "a5"} {
		for _, c := range snipFormatCases(t) {
			for _, h := range hints {
				t.Run(paper+" "+c.Name+" "+h.name, func(t *testing.T) {
					opts := cozyOf(c.Opts)
					opts.Paper = paper
					opts.Labels = h.labels
					per, err := opts.PerPage()
					if err != nil {
						t.Fatal(err)
					}
					streams := pageStreamList(render(t, coverFixtures(t, per+1), opts))
					if !opts.cozySnips() {
						if got := hintTexts(render(t, coverFixtures(t, 1), opts), cozySnipText, spanishSnip); len(got) != 0 {
							t.Errorf("a sheet without a cut line draws hints %q", got)
						}
						return
					}
					page, cells := pageCells(t, opts)
					lh := max(lineHeight(cozySnipPt), cozySnipIcon)
					box := cozySnipBox(page.Width/2, page.Height-MinMargin/2, snipWidth(t, h.text))
					wantX := (box.X + cozySnipIcon + cozySnipGap) * ptPerMM
					wantY := (page.Height - baseline(box.Y+box.H/2-lineHeight(cozySnipPt)/2, cozySnipPt)) * ptPerMM
					if box.H != lh {
						t.Fatalf("snip box %v is not %v mm tall", box, lh)
					}
					if box.Y < page.Height-MinMargin-fitTolerance || box.Y+box.H > page.Height+fitTolerance {
						t.Errorf("snip %v leaves the %v mm bottom margin of a %v mm page", box, MinMargin, page.Height)
					}
					if box.X < MinMargin-fitTolerance || box.X+box.W > page.Width-MinMargin+fitTolerance {
						t.Errorf("snip %v is wider than the %v mm page less its margins", box, page.Width)
					}
					for _, cell := range cells {
						if overlap(box, cell) {
							t.Errorf("snip %v meets cell %v", box, cell)
						}
					}
					if len(streams) < 2 {
						t.Fatalf("%d pages, want 2", len(streams))
					}
					for i, s := range streams {
						var drawn []streamText
						for _, tx := range colouredTexts(s) {
							if tx.Text == cozySnipText || tx.Text == spanishSnip {
								drawn = append(drawn, tx)
							}
						}
						if len(drawn) != 1 {
							t.Fatalf("page %d: %d snip hints, want 1", i+1, len(drawn))
						}
						d := drawn[0]
						if d.Text != h.text {
							t.Errorf("page %d: hint %q, want %q", i+1, d.Text, h.text)
						}
						if d.Grey != textColourOp(muted) {
							t.Errorf("page %d: hint in %q, want muted %q", i+1, d.Grey, textColourOp(muted))
						}
						x, y := parsePt(t, d.X), parsePt(t, d.Y)
						if math.Abs(x-wantX) > 0.01 || math.Abs(y-wantY) > 0.01 {
							t.Errorf("page %d: hint at %v %v pt, want %.2f %.2f (box %v)", i+1, x, y, wantX, wantY, box)
						}
					}
				})
			}
		}
	}
}

// parsePt parses a coordinate as fpdf writes it.
func parsePt(t *testing.T, s string) float64 {
	t.Helper()
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		t.Fatal(err)
	}
	return v
}
