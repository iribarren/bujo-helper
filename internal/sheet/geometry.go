package sheet

import (
	"encoding/json"
	"fmt"
	"time"
)

// Page geometry: the rectangles a page kind lays out, in millimetres, for
// apps that draw the same page themselves (or check that they do) rather
// than show the PDF. They come from the functions the drawing uses, so the
// two cannot drift apart.

// The elements of a page's geometry.
const (
	// ElementArea is the space below the title band a month calendar's
	// grid is laid out in.
	ElementArea = "area"
	// ElementCell is the rounded border of a Cozy month calendar cell;
	// Index is row × 7 + column and Day its day of the month, 0 for a
	// blank cell.
	ElementCell = "cell"
	// ElementPill is the pill behind a Cozy month calendar's weekday
	// header; Index is the column.
	ElementPill = "pill"
	// ElementRow is a task list row; Index counts rows from the top, as
	// for the next three.
	ElementRow = "row"
	// ElementBox is a task list row's checkbox.
	ElementBox = "box"
	// ElementLine is a task list row's write-on line: from X to X + W at
	// Y, H 0.
	ElementLine = "line"
	// ElementText is where a task list row's text goes: X is the left end
	// of the baseline, Y the baseline, W the width the text may take and
	// H the font size, in mm.
	ElementText = "text"
)

// PageElement is a rectangle of a page's geometry, in mm from the top left
// of the page: what it is (one of the Element constants), which one, and
// for a calendar cell its day.
type PageElement struct {
	Element    string
	Index      int
	Day        int // a calendar cell's day of the month, 0 for a blank cell or another element
	X, Y, W, H float64
}

// geometer is a pageDoc that shares its geometry.
type geometer interface {
	// elements returns the page's elements on page.
	elements(page Page) []PageElement
}

// PageGeometry returns the page of the paper and the elements the page
// kind lays out with the shared settings s and its options, a JSON object
// (empty for the defaults), as BuildPage draws them in the Cozy style:
// the month calendar's area, cells and pills, and the task list's rows,
// checkboxes, lines and texts. A kind without a geometry is an error, as
// are an unknown kind, setting or option. A month calendar's month or
// year of 0 is the current one, as when it is drawn.
func PageGeometry(kind string, s PageSettings, options json.RawMessage) (Page, []PageElement, error) {
	_, paper, doc, err := preparePage(kind, s, options)
	if err != nil {
		return Page{}, nil, err
	}
	g, ok := doc.(geometer)
	if !ok {
		return Page{}, nil, fmt.Errorf("page kind %q has no geometry", kind)
	}
	return paper.Page, g.elements(paper.Page), nil
}

// boxElement is the element of box b.
func boxElement(element string, index, day int, b Box) PageElement {
	return PageElement{Element: element, Index: index, Day: day, X: b.X, Y: b.Y, W: b.W, H: b.H}
}

// elements are the area, then the pills, then the cells, of the Cozy
// month grid (see cozyShapes).
func (o CalendarOptions) elements(page Page) []PageElement {
	shapes := o.cozyShapes(page)
	out := []PageElement{boxElement(ElementArea, 0, 0, shapes.Area)}
	for c, b := range shapes.Pills {
		out = append(out, boxElement(ElementPill, c, 0, b))
	}
	for i, cell := range shapes.Cells {
		out = append(out, boxElement(ElementCell, i, cell.Day, cell.Box))
	}
	return out
}

// elements are, row by row, the row, its checkbox, its line and its text
// (see tasksLayout).
func (o TasksOptions) elements(page Page) []PageElement {
	var out []PageElement
	for i, r := range tasksLayout(page, o.Rows) {
		out = append(out,
			boxElement(ElementRow, i, 0, r.Row),
			boxElement(ElementBox, i, 0, r.Box),
			PageElement{Element: ElementLine, Index: i, X: r.Line.X1, Y: r.Line.Y, W: r.Line.X2 - r.Line.X1},
			PageElement{Element: ElementText, Index: i, X: r.Text.X, Y: r.Text.Baseline, W: r.Text.W, H: tasksTextHeight},
		)
	}
	return out
}

// MonthWeeks lays out month (1–12) of year in week rows of 7 days as the
// month calendar does, the first column being weekStart (one of
// CalendarWeekStarts; anything else is Monday): each cell is its day of
// the month, or 0 for a blank cell.
func MonthWeeks(year, month int, weekStart string) [][7]int {
	return monthWeeks(year, time.Month(month), calendarWeekday(weekStart))
}

// Weekdays returns the short weekday names of labels (English for missing
// ones) in the order a month calendar from weekStart prints them.
func Weekdays(labels PageLabels, weekStart string) []string {
	return weekdaysFrom(labels.resolved().Weekdays, calendarWeekday(weekStart))
}
