package sheet

import (
	"bytes"
	"fmt"
	"path/filepath"

	"github.com/go-pdf/fpdf"
)

// buildPolaroids draws a polaroid per image on grid, on pdf: the frame's
// cut border, the image in its window and the title (from the file name)
// as a caption in the band below; in Cozy, with ornaments and a snip hint
// (see drawCozyPolaroid).
func buildPolaroids(pdf *pdfDoc, grid Grid, paths []string, ratios []float64) error {
	pages, err := grid.Cells(len(paths))
	if err != nil {
		return err
	}
	var polaroids []polaroidParts
	var covers []Box
	for _, page := range pages {
		for _, cell := range page {
			p := layoutPolaroid(cell, ratios[len(polaroids)])
			polaroids = append(polaroids, p)
			covers = append(covers, p.Cover)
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
			title, _ := ParseName(paths[i])
			if pdf.cozy() {
				drawCozyPolaroid(pdf, polaroids[i], i, name, imgOpts, title)
			} else {
				drawPolaroid(pdf, polaroids[i], name, imgOpts, title)
			}
			if err := pdf.Error(); err != nil {
				return fmt.Errorf("%s: %w", filepath.Base(paths[i]), err)
			}
			i++
		}
	}
	return nil
}

// drawPolaroid draws one polaroid with the registered image: the frame's
// grey cut border, the image and the title, regular, centred in up to
// polaroidCaptionLines lines in the caption.
func drawPolaroid(pdf *pdfDoc, p polaroidParts, image string, imgOpts fpdf.ImageOptions, title string) {
	pdf.SetDrawColor(borderGrey, borderGrey, borderGrey)
	pdf.SetLineWidth(borderWidth)
	pdf.Rect(p.Frame.X, p.Frame.Y, p.Frame.W, p.Frame.H, "D")
	drawPolaroidContent(pdf, p, image, imgOpts, title)
}

// drawPolaroidContent draws the image and caption of a polaroid, and
// returns the caption's lines.
func drawPolaroidContent(pdf *pdfDoc, p polaroidParts, image string, imgOpts fpdf.ImageOptions, title string) []captionLine {
	pdf.ImageOptions(image, p.Cover.X, p.Cover.Y, p.Cover.W, p.Cover.H, false, imgOpts, 0, "")

	pdf.SetTextColor(titleGrey, titleGrey, titleGrey)
	pdf.SetFont(textFont, "", p.FontSize)
	lines := layoutPolaroidCaption(p.Caption, title, p.FontSize, pdf.GetStringWidth)
	for _, l := range lines {
		pdf.Text(l.X, baseline(l.Y, p.FontSize), l.Text)
	}
	return lines
}

// Cozy polaroid ornaments, as shares of the cover height or the frame,
// from the design (a 50 mm cover in a 41.3 mm wide frame).
const (
	polaroidCornerR     = 2.6   // mm, at most the border
	polaroidTapeShare   = 0.385 // tape length / frame width
	polaroidTapeAspect  = 16.0 / 60
	polaroidTapeDrop    = 0.85 // tape centre below the frame top / border
	polaroidHeartShare  = 0.064
	polaroidHeartGap    = 0.026
	polaroidSparkShare  = 0.058
	polaroidSparkBorder = 0.7 // most sparkle size / border
)

// polaroidTapeTilts are the tilts of the polaroids' tape in turn.
var polaroidTapeTilts = [...]float64{-6, 5}

// polaroidTapeTones are the tones of the polaroids' tape in turn.
var polaroidTapeTones = [...]cozyTone{toneRose, toneSage, toneButter, toneLavender}

// drawCozyPolaroid draws the i-th polaroid of a sheet in the Cozy style:
// the dashed rounded cut frame, the image and caption as drawPolaroid
// draws them, then tilted washi tape at the top centre, a heart by the
// caption and a sparkle in the bottom-right corner (see
// cozyPolaroidOrnaments).
func drawCozyPolaroid(pdf *pdfDoc, p polaroidParts, i int, image string, imgOpts fpdf.ImageOptions, title string) {
	border := p.Window.X - p.Frame.X
	cozyFrame(pdf, p.Frame, min(polaroidCornerR, border))
	lines := drawPolaroidContent(pdf, p, image, imgOpts, title)
	o := cozyPolaroidOrnaments(p, i, lines)
	o.Tape.draw(pdf, polaroidTapeTones[i%len(polaroidTapeTones)], false)
	if o.HasHeart {
		o.Heart.draw(pdf, cozyHeart, toneRose, false)
	}
	o.Sparkle.draw(pdf, cozySparkle, toneButter, false)
}

// cozyPolaroidDeco is where the ornaments of a Cozy polaroid go.
type cozyPolaroidDeco struct {
	Tape     cozyTape // over the top border and the image's top edge
	Heart    cozySpot // right of the caption's last line
	HasHeart bool     // whether the heart fits in the caption
	Sparkle  cozySpot // in the right border, by the bottom corner
}

// cozyPolaroidOrnaments places the ornaments of the i-th polaroid p, whose
// caption is lines: the tape centred across the top border, tilted in
// turn; the heart right of the last line of the caption if it fits in the
// caption, or centred in it with no caption; the sparkle in the right
// border beside the caption band, which never holds text.
func cozyPolaroidOrnaments(p polaroidParts, i int, lines []captionLine) cozyPolaroidDeco {
	border := p.Window.X - p.Frame.X
	cover := p.Window.H
	tapeW := p.Frame.W * polaroidTapeShare
	o := cozyPolaroidDeco{
		Tape: cozyTape{
			X: p.Frame.X + p.Frame.W/2, Y: p.Frame.Y + border*polaroidTapeDrop,
			W: tapeW, H: tapeW * polaroidTapeAspect, Deg: polaroidTapeTilts[i%len(polaroidTapeTilts)],
		},
	}
	size := cover * polaroidSparkShare
	size = min(size, border*polaroidSparkBorder)
	o.Sparkle = cozySpot{X: p.Frame.X + p.Frame.W - border/2, Y: p.Frame.Y + p.Frame.H - border, Size: size}

	heart := cover * polaroidHeartShare
	if len(lines) == 0 {
		o.Heart = cozySpot{X: p.Caption.X + p.Caption.W/2, Y: p.Caption.Y + p.Caption.H/2, Size: heart}
		o.HasHeart = true
		return o
	}
	last := lines[len(lines)-1]
	o.Heart = cozySpot{X: last.X + last.W + cover*polaroidHeartGap + heart/2, Y: last.Y + last.H/2, Size: heart}
	o.HasHeart = o.Heart.X+heart/2 <= p.Caption.X+p.Caption.W+fitTolerance
	return o
}
