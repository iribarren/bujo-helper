package sheet

import (
	"bytes"
	"fmt"
	"path/filepath"

	"github.com/go-pdf/fpdf"
)

// Ticket stub and review card default (English) labels, and stub drawing
// settings. Options.Labels can replace the labels.
const (
	admitText    = "ADMIT ONE"
	dateText     = "Date:"
	whereText    = "Where:"
	cardDateText = "Date"
	perfDash     = 1.0 // length of a perforation dash, mm
	perfSpace    = 0.8 // space between perforation dashes, mm
)

// buildStubs draws a ticket stub per image on grid, on pdf: the notched
// cut outline, the dashed perforation, the poster, its title and creator
// (from the file name), the date and where fields, empty stars and "ADMIT
// ONE" on the stub end, with labels; in Cozy, restyled with ornaments and
// a snip hint (see drawCozyStub).
func buildStubs(pdf *pdfDoc, grid Grid, paths []string, ratios []float64, labels Labels) error {
	pages, err := grid.Cells(len(paths))
	if err != nil {
		return err
	}
	var stubs []stubParts
	var covers []Box
	for _, page := range pages {
		for _, cell := range page {
			s := layoutStub(cell, ratios[len(stubs)])
			stubs = append(stubs, s)
			covers = append(covers, s.Cover)
		}
	}
	images, err := printImages(paths, covers, false)
	if err != nil {
		return err
	}

	if err := addTextFonts(pdf); err != nil {
		return err
	}
	imgOpts := fpdf.ImageOptions{ImageType: "JPG"}

	i := 0
	for _, page := range pages {
		pdf.AddPage()
		if pdf.cozy() {
			if err := cozySnip(pdf, grid.Page, pdf.snipHint()); err != nil {
				return err
			}
		}
		for range page {
			name := fmt.Sprintf("cover-%d", i)
			pdf.RegisterImageOptionsReader(name, imgOpts, bytes.NewReader(images[i].jpeg))
			title, creator := ParseName(paths[i])
			if pdf.cozy() {
				drawCozyStub(pdf, stubs[i], i, name, imgOpts, title, creator, labels)
			} else {
				drawStub(pdf, stubs[i], name, imgOpts, title, creator, labels)
			}
			if err := pdf.Error(); err != nil {
				return fmt.Errorf("%s: %w", filepath.Base(paths[i]), err)
			}
			i++
		}
	}
	return nil
}

// drawStub draws one ticket stub with the registered poster image. The
// labels are cut short with "…" if they do not fit; the default ones and
// the app's translations always fit.
func drawStub(pdf *pdfDoc, s stubParts, image string, imgOpts fpdf.ImageOptions, title, creator string, labels Labels) {
	pdf.SetDrawColor(borderGrey, borderGrey, borderGrey)
	pdf.SetLineWidth(borderWidth)
	stubOutline(pdf, s, 0)
	pdf.DrawPath("D")
	p := s.Perforation
	pdf.SetDashPattern([]float64{perfDash, perfSpace}, 0)
	pdf.Line(p.X, p.Y, p.X, p.Y+p.H)
	pdf.SetDashPattern([]float64{}, 0)
	drawStubContent(pdf, s, image, imgOpts, title, creator, labels)
}

// drawStubContent draws what a ticket stub holds inside its cut line: the
// poster, title, creator, date and where fields, stars and "ADMIT ONE".
func drawStubContent(pdf *pdfDoc, s stubParts, image string, imgOpts fpdf.ImageOptions, title, creator string, labels Labels) {
	pdf.ImageOptions(image, s.Cover.X, s.Cover.Y, s.Cover.W, s.Cover.H, false, imgOpts, 0, "")
	drawTitleAndCreator(pdf, defaultLettering, s.Title, s.Creator, title, creator)

	// Field labels, each with a rule to the right edge to write on; the
	// rules start together, after the longer label, which leaves at least
	// minDateRule for them.
	pdf.SetFont(textFont, "", labelFontSize)
	fit := func(label string) string {
		lines := fitLines(label, s.Date.W-labelRuleGap-minDateRule, 1, pdf.GetStringWidth)
		if len(lines) == 0 {
			return ""
		}
		return lines[0]
	}
	date, where := fit(labels.Date), fit(labels.Where)
	ruleX := s.Date.X + max(pdf.GetStringWidth(date), pdf.GetStringWidth(where)) + labelRuleGap
	for _, f := range []struct {
		box   Box
		label string
	}{{s.Date, date}, {s.Where, where}} {
		base := baseline(f.box.Y, labelFontSize)
		pdf.Text(f.box.X, base, f.label)
		writeLines(pdf, Line{X1: ruleX, Y1: base, X2: f.box.X + f.box.W, Y2: base})
	}

	ratingStars(pdf, s.Stars)

	// "ADMIT ONE" (labels.Admit), turned a quarter turn anticlockwise about the centre of
	// its box to read bottom to top, centred along the stub end.
	a := s.Admit
	cx, cy := a.X+a.W/2, a.Y+a.H/2
	pdf.SetTextColor(textGrey, textGrey, textGrey)
	pdf.SetFont(textFont, "B", admitFontSize)
	pdf.TransformBegin()
	pdf.TransformRotate(90, cx, cy)
	for _, line := range admitLines(pdf, labels.Admit, a) {
		pdf.Text(cx-pdf.GetStringWidth(line)/2, baseline(cy-a.W/2, admitFontSize), line)
	}
	pdf.TransformEnd()
}

// admitLines fits the "ADMIT ONE" label along the Admit box a, in the
// current font, which is the admit font.
func admitLines(pdf *pdfDoc, label string, a Box) []string {
	return fitLines(label, a.H, 1, pdf.GetStringWidth)
}

// stubOutline adds the cut line of a stub to the path: its rectangle,
// with corners of radius r (0 for square ones), and a semicircular notch
// cut into the top and bottom edges at the perforation; the caller paints
// it. Arc angles run anticlockwise from 3 o'clock, as seen on the page.
func stubOutline(pdf *pdfDoc, s stubParts, r float64) {
	b, n := s.Stub, s.NotchRadius
	top, bottom := s.Notches[0], s.Notches[1]
	right, low := b.X+b.W, b.Y+b.H
	if r == 0 {
		pdf.MoveTo(b.X, b.Y)
	} else {
		pdf.MoveTo(b.X+r, b.Y)
	}
	pdf.LineTo(top.X-n, top.Y)
	pdf.ArcTo(top.X, top.Y, n, n, 0, 180, 360) // left, down, right
	if r == 0 {
		pdf.LineTo(right, b.Y)
		pdf.LineTo(right, low)
	} else {
		pdf.LineTo(right-r, b.Y)
		pdf.ArcTo(right-r, b.Y+r, r, r, 0, 90, 0) // top right corner
		pdf.LineTo(right, low-r)
		pdf.ArcTo(right-r, low-r, r, r, 0, 0, -90) // bottom right corner
	}
	pdf.LineTo(bottom.X+n, bottom.Y)
	pdf.ArcTo(bottom.X, bottom.Y, n, n, 0, 0, 180) // right, up, left
	if r == 0 {
		pdf.LineTo(b.X, low)
	} else {
		pdf.LineTo(b.X+r, low)
		pdf.ArcTo(b.X+r, low-r, r, r, 0, 270, 180) // bottom left corner
		pdf.LineTo(b.X, b.Y+r)
		pdf.ArcTo(b.X+r, b.Y+r, r, r, 0, 180, 90) // top left corner
	}
	pdf.ClosePath()
}

// Cozy ticket stub settings, mm, from the design (px / 3.78).
const (
	stubCornerR    = 3.2  // corners of the cut line
	stubPerfDot    = 0.6  // perforation dot diameter
	stubPerfPitch  = 1.6  // between perforation dots
	stubPerfInset  = 1.0  // between the perforation and each notch
	stubTapeW      = 12.2 // washi across the poster's top-left corner
	stubTapeH      = 3.4
	stubTapeDeg    = -38.0
	stubTapeDX     = 2.9 // tape centre right of the poster's corner
	stubTapeDY     = 2.2 // and below it
	stubDoodleSize = 3.4 // sparkle and heart on the stub end
	stubDoodleGap  = 2.1 // between them and "ADMIT ONE"
)

// drawCozyStub draws the i-th ticket stub of a sheet in the Cozy style: a
// butter stub end, the notched cut line dashed with rounded corners, a
// dotted perforation, the stub as drawStub fills it, with dotted lines and
// rose stars, then washi tape across the poster's corner and a sparkle and
// a heart around "ADMIT ONE" (see cozyStubOrnaments).
func drawCozyStub(pdf *pdfDoc, s stubParts, i int, image string, imgOpts fpdf.ImageOptions, title, creator string, labels Labels) {
	func() {
		defer saveGState(pdf).restore(pdf)
		// The stub end, tinted inside the cut line.
		setFill(pdf, butter)
		pdf.ClipRect(s.End.X, s.End.Y, s.End.W, s.End.H, false)
		stubOutline(pdf, s, stubCornerR)
		pdf.DrawPath("F")
		pdf.ClipEnd()

		setDraw(pdf, cutLine)
		pdf.SetLineWidth(cozyFrameWidth)
		pdf.SetDashPattern([]float64{cozyDash, cozyDashSpace}, 0)
		stubOutline(pdf, s, stubCornerR)
		pdf.DrawPath("D")

		p := s.Perforation
		pdf.SetLineWidth(stubPerfDot)
		pdf.SetLineCapStyle("round")
		pdf.SetDashPattern([]float64{0, stubPerfPitch}, 0)
		pdf.Line(p.X, p.Y+stubPerfInset, p.X, p.Y+p.H-stubPerfInset)
	}()

	drawStubContent(pdf, s, image, imgOpts, title, creator, labels)

	pdf.SetFont(textFont, "B", admitFontSize)
	admitLen := 0.0
	for _, line := range admitLines(pdf, labels.Admit, s.Admit) {
		admitLen = pdf.GetStringWidth(line)
	}
	o := cozyStubOrnaments(s, admitLen)
	o.Tape.draw(pdf, cozyTapeTone(i), false)
	if o.Doodles {
		o.Sparkle.draw(pdf, cozySparkle, toneRose, false)
		o.Heart.draw(pdf, cozyHeart, toneRose, false)
	}
}

// cozyStubDeco is where the ornaments of a Cozy ticket stub go.
type cozyStubDeco struct {
	Tape           cozyTape // across the poster's top-left corner
	Sparkle, Heart cozySpot // above and below "ADMIT ONE"
	Doodles        bool     // whether the sparkle and heart fit
}

// cozyStubOrnaments places the ornaments of stub s, whose "ADMIT ONE"
// line is admitLen long: the tape across the poster's top-left corner,
// which is always cardPadding from the stub's left edge and at least that
// from its top, and the sparkle above and the heart below the line, along
// the middle of the stub end, if both fit within the Admit box.
func cozyStubOrnaments(s stubParts, admitLen float64) cozyStubDeco {
	a := s.Admit
	cx, cy := a.X+a.W/2, a.Y+a.H/2
	off := admitLen/2 + stubDoodleGap + stubDoodleSize/2
	return cozyStubDeco{
		Tape:    cozyTape{X: s.Cover.X + stubTapeDX, Y: s.Cover.Y + stubTapeDY, W: stubTapeW, H: stubTapeH, Deg: stubTapeDeg},
		Sparkle: cozySpot{X: cx, Y: cy - off, Size: stubDoodleSize},
		Heart:   cozySpot{X: cx, Y: cy + off, Size: stubDoodleSize},
		Doodles: off+stubDoodleSize/2 <= a.H/2+fitTolerance,
	}
}
