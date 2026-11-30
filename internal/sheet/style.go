package sheet

import "strings"

// The printable styles. The app picks one in its settings and fills it in
// Options.Style and PageSettings.Style; the CLI prints Classic.
const (
	// StyleClassic is the plain look every format and page kind printed
	// before styles existed.
	StyleClassic = ""
	// StyleCozy adds the "washi & ink" ornaments: a dashed rounded cut
	// frame, washi tape, doodles and pastel labels.
	StyleCozy = "cozy"
)

// normStyle returns style trimmed and lower-cased if it is StyleCozy, and
// StyleClassic for anything else.
func normStyle(style string) string {
	if s := strings.ToLower(strings.TrimSpace(style)); s == StyleCozy {
		return s
	}
	return StyleClassic
}

// cozySnips reports whether the sheet of o draws the Cozy snip hint at
// the foot of its pages, and so embeds Patrick Hand: in Cozy, every format
// with a cut line does (cards, stubs, spines, polaroids, framed crops, and
// covers in the Border cut mode). A full page or checklist has a page
// frame in its margins instead, and bleed or uncut covers no cut line.
func (o Options) cozySnips() bool {
	if normStyle(o.Style) != StyleCozy {
		return false
	}
	f, err := FormatByID(o.Format)
	if err != nil || f.ID == fullFormat || f.ID == checkFormat {
		return false
	}
	if !f.UsesCut {
		return true
	}
	crop, err := o.cropMode()
	if err != nil {
		return false
	}
	if !crop.UsesCut {
		return true
	}
	cut, err := CutModeByID(o.Cut)
	return err == nil && cut.ID == DefaultCut
}
