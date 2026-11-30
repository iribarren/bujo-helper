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
