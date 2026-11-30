package sheet

import (
	"bytes"
	"fmt"
	"math"
	"path/filepath"

	"github.com/go-pdf/fpdf"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
)

// Review card drawing settings.
const (
	textFont      = "go" // Go fonts, embedded so any accented title prints
	titleGrey     = 0x22 // title colour
	textGrey      = 0x55 // creator and date label colour
	starGrey      = 0x77 // star outline colour
	writingGrey   = 0xcc // writing line colour
	ruleWidth     = 0.2  // date and writing line width, mm
	starLineWidth = 0.25 // star outline width, mm
	minDateRule   = 10.0 // shortest rule left for writing the date, mm
	labelRuleGap  = 1.0  // between the date label and its rule, mm
)

// buildCards draws a review card per image on grid, on pdf: the cut
// border, the cover, its title (in the lettering of opts) and creator
// (from the file name), the date field, empty stars and writing lines; in
// Cozy, with washi tape, a flower and a snip hint (see drawCozyCard).
func buildCards(pdf *pdfDoc, grid Grid, paths []string, ratios []float64, opts Options) error {
	pages, err := grid.Cells(len(paths))
	if err != nil {
		return err
	}
	var cards []cardParts
	var covers []Box
	for _, page := range pages {
		for _, cell := range page {
			c := layoutCard(cell, ratios[len(cards)])
			cards = append(cards, c)
			covers = append(covers, c.Cover)
		}
	}
	images, err := printImages(paths, covers, false)
	if err != nil {
		return err
	}

	if err := addTextFonts(pdf); err != nil {
		return err
	}
	l := opts.lettering()
	// Re-adding the default font is a no-op.
	if err := l.add(pdf); err != nil {
		return err
	}
	imgOpts := fpdf.ImageOptions{ImageType: "JPG"}
	label := opts.dateLabel()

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
				drawCozyCard(pdf, l, cards[i], i, name, imgOpts, title, creator, label)
			} else {
				drawCard(pdf, l, cards[i], name, imgOpts, title, creator, label)
			}
			if err := pdf.Error(); err != nil {
				return fmt.Errorf("%s: %w", filepath.Base(paths[i]), err)
			}
			i++
		}
	}
	return nil
}

// addTextFonts embeds the regular and bold text fonts in pdf.
func addTextFonts(pdf *pdfDoc) error {
	pdf.AddUTF8FontFromBytes(textFont, "", goregular.TTF)
	pdf.AddUTF8FontFromBytes(textFont, "B", gobold.TTF)
	if err := pdf.Error(); err != nil {
		return fmt.Errorf("load fonts: %w", err)
	}
	return nil
}

// drawCard draws one review card with the registered cover image, its
// title in the lettering l.
func drawCard(pdf *pdfDoc, l lettering, c cardParts, image string, imgOpts fpdf.ImageOptions, title, creator, label string) {
	pdf.SetDrawColor(borderGrey, borderGrey, borderGrey)
	pdf.SetLineWidth(borderWidth)
	pdf.Rect(c.Card.X, c.Card.Y, c.Card.W, c.Card.H, "D")
	drawCardContent(pdf, l, c, image, imgOpts, title, creator, label)
}

// drawCozyCard draws the i-th review card of a sheet in the Cozy style:
// the dashed rounded cut frame, the card as drawCard fills it, with dotted
// lines and rose stars, then washi tape across the top of the cover and a
// flower beside the stars (see cozyCardOrnaments). In Colour-in they are
// outlines.
func drawCozyCard(pdf *pdfDoc, l lettering, c cardParts, i int, image string, imgOpts fpdf.ImageOptions, title, creator, label string) {
	cozyFrame(pdf, c.Card, cozyFrameR)
	drawCardContent(pdf, l, c, image, imgOpts, title, creator, label)
	o := cozyCardOrnaments(c)
	if o.HasTape {
		o.Tape.draw(pdf, cardTapeTones[i%len(cardTapeTones)], l.colourIn)
	}
	if o.HasFlower {
		o.Flower.draw(pdf, cozyFlower, toneRose, l.colourIn)
	}
}

// cardTapeTones are the tones of the cards' tape in turn, as the design.
var cardTapeTones = [...]cozyTone{toneButter, toneLavender, toneRose, toneSage}

// Cozy review card ornaments, mm, from the design (px / 3.78).
const (
	cardTapeW      = 14.3
	cardTapeH      = 4.0
	cardTapeDeg    = -5.0
	cardFlowerSize = 5.0
	cozyInset      = 0.5 // least room between an ornament and the cut frame
)

// cozyCardDeco is where the ornaments of a Cozy review card go.
type cozyCardDeco struct {
	Tape      cozyTape // across the top edge of the cover
	Flower    cozySpot // right of the stars, at the end of their row
	HasTape   bool     // false when the cover area is too narrow for it
	HasFlower bool     // false when the card has no stars
}

// cardTapeMinW is the shortest tape a card takes: a narrower cover area
// has none.
const cardTapeMinW = 2 * cardTapeH

// cozyCardOrnaments places the ornaments of card c: the tape centred on
// the cover's top edge, kept within the cover area so it never reaches the
// text column or the frame (shortened when the area is narrower than the
// tape, left out when it is narrower than cardTapeMinW), and the flower at
// the right end of the star row, which the stars never fill.
func cozyCardOrnaments(c cardParts) cozyCardDeco {
	var o cozyCardDeco
	left, right := c.Card.X+cozyInset, c.Text.X-cardTextGap
	tape := cozyTape{X: c.Cover.X + c.Cover.W/2, Y: c.Cover.Y, W: cardTapeW, H: cardTapeH, Deg: cardTapeDeg}
	if room := right - left; tape.bounds().W > room {
		// The bounds are |cos|·W + |sin|·H wide: the longest tape that fits.
		sin, cos := math.Sincos(tape.Deg * math.Pi / 180)
		tape.W = (room - math.Abs(sin)*tape.H) / math.Abs(cos)
	}
	if tape.W >= cardTapeMinW {
		half := tape.bounds().W / 2
		tape.X = max(left+half, min(tape.X, right-half))
		o.Tape, o.HasTape = tape, true
	}
	if len(c.Stars) > 0 {
		star := c.Stars[0]
		o.Flower = cozySpot{X: c.Text.X + c.Text.W - cardFlowerSize/2, Y: star.Y + star.H/2, Size: cardFlowerSize}
		o.HasFlower = true
	}
	return o
}

// drawCardContent draws what a review card holds inside its cut line: the
// cover, title, creator, date field, stars and writing lines.
func drawCardContent(pdf *pdfDoc, l lettering, c cardParts, image string, imgOpts fpdf.ImageOptions, title, creator, label string) {
	pdf.ImageOptions(image, c.Cover.X, c.Cover.Y, c.Cover.W, c.Cover.H, false, imgOpts, 0, "")

	drawTitleAndCreator(pdf, l, c.Title, c.Creator, title, creator)

	// Date label, and a rule to the right edge to write the date on.
	pdf.SetFont(textFont, "", labelFontSize)
	base := baseline(c.Date.Y, labelFontSize)
	ruleX := c.Date.X
	for _, line := range fitLines(label, c.Date.W-minDateRule, 1, pdf.GetStringWidth) {
		pdf.Text(c.Date.X, base, line)
		ruleX += pdf.GetStringWidth(line) + labelRuleGap
	}
	writeLines(pdf, Line{X1: ruleX, Y1: base, X2: c.Date.X + c.Date.W, Y2: base})

	ratingStars(pdf, c.Stars)

	var lines []Line
	for _, w := range c.Lines {
		lines = append(lines, Line{X1: w.X, Y1: w.Y, X2: w.X + w.W, Y2: w.Y})
	}
	writeLines(pdf, lines...)
}

// writeLines draws horizontal lines to write on: thin grey rules, or in
// Cozy dotted lines.
func writeLines(pdf *pdfDoc, lines ...Line) {
	if pdf.cozy() {
		for _, l := range lines {
			cozyWriteLine(pdf, l.X1, l.X2, l.Y1)
		}
		return
	}
	pdf.SetDrawColor(writingGrey, writingGrey, writingGrey)
	pdf.SetLineWidth(ruleWidth)
	for _, l := range lines {
		pdf.Line(l.X1, l.Y1, l.X2, l.Y2)
	}
}

// ratingStars outlines an empty star in each of boxes: grey, or in Cozy
// rose.
func ratingStars(pdf *pdfDoc, boxes []Box) {
	if pdf.cozy() {
		cozyRatingStars(pdf, boxes)
		return
	}
	pdf.SetDrawColor(starGrey, starGrey, starGrey)
	pdf.SetLineWidth(starLineWidth)
	for _, b := range boxes {
		pdf.Polygon(starPoints(b), "D")
	}
}

// drawTitleAndCreator writes title, in the lettering l (the default one is
// bold Go), in up to titleLines lines in titleBox, then creator on one
// line right under the title's last line, in creatorBox's width; text that
// does not fit ends with "…". A bundled font keeps a safety margin for
// swashes (see lettering.fitWidth).
func drawTitleAndCreator(pdf *pdfDoc, l lettering, titleBox, creatorBox Box, title, creator string) {
	pdf.SetTextColor(titleGrey, titleGrey, titleGrey)
	l.setFont(pdf, titleFontSize)
	y := titleBox.Y
	for _, line := range fitLines(title, l.fitWidth(titleBox.W), titleLines, pdf.GetStringWidth) {
		l.text(pdf, titleBox.X, baseline(y, titleFontSize), titleFontSize, line)
		y += lineHeight(titleFontSize)
	}
	pdf.SetTextColor(textGrey, textGrey, textGrey)
	pdf.SetFont(textFont, "", creatorFontSize)
	for _, line := range fitLines(creator, creatorBox.W, 1, pdf.GetStringWidth) {
		pdf.Text(creatorBox.X, baseline(y, creatorFontSize), line)
	}
}

// starPoints returns the 10 corners of a five-pointed star, point up, as
// large as fits in b and centred in it, starting at the top point.
func starPoints(b Box) []fpdf.PointType {
	cos36 := math.Cos(math.Pi / 5)
	sin72 := math.Sin(2 * math.Pi / 5)
	// A star of outer radius r is 2r·sin 72° wide and r(1 + cos 36°) tall.
	r := min(b.H/(1+cos36), b.W/(2*sin72))
	inner := r * math.Sin(math.Pi/10) / math.Sin(3*math.Pi/10)
	cx := b.X + b.W/2
	cy := b.Y + (b.H-r*(1+cos36))/2 + r
	pts := make([]fpdf.PointType, 10)
	for i := range pts {
		radius := r
		if i%2 == 1 {
			radius = inner
		}
		a := -math.Pi/2 + float64(i)*math.Pi/5
		pts[i] = fpdf.PointType{X: cx + radius*math.Cos(a), Y: cy + radius*math.Sin(a)}
	}
	return pts
}
