package sheet

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"golang.org/x/image/font/gofont/goregular"
)

// CalendarKind is the ID of the month calendar page kind: a month grid of
// day cells to write in, weeks starting on Monday or Sunday.
const CalendarKind = "calendar"

// Week starts of a month calendar.
const (
	CalendarMonday = "mon"
	CalendarSunday = "sun"
)

// CalendarWeekStarts are the week starts to choose from.
var CalendarWeekStarts = []string{CalendarMonday, CalendarSunday}

// Month calendar drawing settings: lengths in millimetres, font sizes in
// points.
const (
	calendarDaySize    = 9.0 // day numbers
	calendarHeaderSize = 8.0 // weekday headers
	calendarPad        = 1.5 // between a cell's border and its day number
	calendarLineWidth  = 0.2 // cell borders
	// calendarMaxCellRatio caps a cell's height at this many times its
	// width, so that on tall paper (A4, Letter) with few week rows cells
	// stay roughly square-ish instead of stretching down the page; the grid
	// is then centred down the space below the title.
	calendarMaxCellRatio = 1.5
)

// The clock and time zone the month calendar and the habit tracker resolve
// "this month" in; tests replace them.
var (
	calendarNow      = time.Now
	calendarLocation = time.Local
)

// CalendarOptions are the options of a month calendar page.
type CalendarOptions struct {
	Month     int    `json:"month"`     // 1–12; 0 means the current month
	Year      int    `json:"year"`      // MinCalendarYear–MaxCalendarYear; 0 means the current year
	WeekStart string `json:"weekStart"` // one of CalendarWeekStarts
}

var defaultCalendar = CalendarOptions{WeekStart: CalendarMonday}

// decodeCalendar decodes month calendar options, like decodeOptions, and
// resolves a month or year of 0 to the current one.
func decodeCalendar(raw json.RawMessage) (pageDoc, error) {
	doc, err := decodeOptions(defaultCalendar)(raw)
	if err != nil {
		return nil, err
	}
	o := doc.(CalendarOptions)
	if o.Month, o.Year, err = currentMonth(o.Month, o.Year, "month calendar"); err != nil {
		return nil, err
	}
	return o, nil
}

// currentMonth resolves a month or year of 0 to the current one in
// calendarLocation. A current year outside MinCalendarYear–MaxCalendarYear
// (a wrong clock) is an error naming what.
func currentMonth(month, year int, what string) (int, int, error) {
	now := calendarNow().In(calendarLocation)
	if month == 0 {
		month = int(now.Month())
	}
	if year == 0 {
		year = now.Year()
		if year < MinCalendarYear || year > MaxCalendarYear {
			return 0, 0, fmt.Errorf("%s: the current year %d is not %d to %d; choose a year", what, year, MinCalendarYear, MaxCalendarYear)
		}
	}
	return month, year, nil
}

// validateMonth reports a month (0–12) or year (0 or
// MinCalendarYear–MaxCalendarYear) out of range, naming what.
func validateMonth(month, year int, what string) error {
	if month < 0 || month > 12 {
		return fmt.Errorf("%s month %d: want 1 to 12", what, month)
	}
	if year != 0 && (year < MinCalendarYear || year > MaxCalendarYear) {
		return fmt.Errorf("%s year %d: want %d to %d", what, year, MinCalendarYear, MaxCalendarYear)
	}
	return nil
}

func (o CalendarOptions) validate() error {
	if err := validateMonth(o.Month, o.Year, "month calendar"); err != nil {
		return err
	}
	if !oneOf(o.WeekStart, CalendarWeekStarts) {
		return fmt.Errorf("month calendar week start %q: want one of %v", o.WeekStart, CalendarWeekStarts)
	}
	return nil
}

// pages is always 1: a month fits one page.
func (o CalendarOptions) pages() int { return 1 }

// defaultTitle is "<Month> <Year>".
func (o CalendarOptions) defaultTitle(labels PageLabels) string {
	return labels.Months[o.Month-1] + " " + strconv.Itoa(o.Year)
}

// calendarWeekday is the weekday a week start names: Sunday for
// CalendarSunday, else Monday.
func calendarWeekday(weekStart string) time.Weekday {
	if weekStart == CalendarSunday {
		return time.Sunday
	}
	return time.Monday
}

// draw draws the page: the title centred in its band at the top in the
// lettering l, and the month grid below it.
func (o CalendarOptions) draw(pdf *pdfDoc, page Page, title string, l lettering, labels PageLabels) error {
	if err := addRegularTextFont(pdf); err != nil {
		return err
	}
	pdf.AddPage()
	if pdf.cozy() {
		return o.drawCozy(pdf, page, title, l, labels)
	}
	drawPageTitle(pdf, page, title, l)
	drawGridSheet(pdf, o.sheet(page, labels))
	return pdf.Error()
}

// calendarGrid is the geometry of a month grid: Weeks rows of 7 cells
// CellW × CellH under a weekday header row HeaderH high, from Top.
type calendarGrid struct {
	Area                 Box
	Start                time.Weekday
	Weeks                [][7]int // day numbers, 0 for a blank cell
	CellW, CellH         float64
	HeaderH, Top, CellsY float64 // CellsY is the top of the first week
}

// grid sizes the month grid in the space below the title band (see
// sheet).
func (o CalendarOptions) grid(page Page) calendarGrid {
	area := moonArea(page)
	start := calendarWeekday(o.WeekStart)
	weeks := monthWeeks(o.Year, time.Month(o.Month), start)
	cellW := area.W / 7
	headerH := lineHeight(calendarHeaderSize) + 2
	cellH := min((area.H-headerH)/float64(len(weeks)), cellW*calendarMaxCellRatio)
	top := area.Y + (area.H-headerH-cellH*float64(len(weeks)))/2
	return calendarGrid{Area: area, Start: start, Weeks: weeks, CellW: cellW, CellH: cellH, HeaderH: headerH, Top: top, CellsY: top + headerH}
}

// cell is the box of the cell in week r, column c.
func (g calendarGrid) cell(r, c int) Box {
	return Box{X: g.Area.X + float64(c)*g.CellW, Y: g.CellsY + float64(r)*g.CellH, W: g.CellW, H: g.CellH}
}

// header is the box of the weekday header of column c.
func (g calendarGrid) header(c int) Box {
	return Box{X: g.Area.X + float64(c)*g.CellW, Y: g.Top, W: g.CellW, H: g.HeaderH}
}

// weekend reports whether column c is a Saturday or a Sunday.
func (g calendarGrid) weekend(c int) bool {
	wd := (int(g.Start) + c) % 7
	return wd == int(time.Saturday) || wd == int(time.Sunday)
}

// sheet lays out the month grid in the space below the title band: a
// weekday header row from the week start, then a cell per day in 7
// columns, the day number at its top left. Cells are as tall as fit, up
// to calendarMaxCellRatio times their width, and the grid is centred down
// the space. Empty cells before the first day and after the last have no
// box.
func (o CalendarOptions) sheet(page Page, labels PageLabels) gridSheet {
	g := o.grid(page)
	var s gridSheet
	for c, wd := range weekdaysFrom(labels.Weekdays, g.Start) {
		s.Texts = append(s.Texts, moonText{Text: wd, Box: g.header(c), Size: calendarHeaderSize, Centred: true})
	}
	for r, week := range g.Weeks {
		for c, day := range week {
			if day == 0 {
				continue
			}
			cell := g.cell(r, c)
			s.Boxes = append(s.Boxes, cell)
			s.Texts = append(s.Texts, moonText{
				Text: strconv.Itoa(day),
				Box:  Box{X: cell.X + calendarPad, Y: cell.Y + calendarPad, W: g.CellW - 2*calendarPad, H: lineHeight(calendarDaySize)},
				Size: calendarDaySize,
			})
		}
	}
	return s
}

// gridSheet is what a month calendar or habit tracker page draws below its
// title: boxes with thin grey borders, lines of text in the Go font and
// grey writing lines.
type gridSheet struct {
	Boxes []Box
	Texts []moonText
	Lines []moonRule
}

// addRegularTextFont embeds the regular text font in pdf: the labels of
// the calendar kinds are all regular, so only that face is embedded (the
// default lettering font adds its bold face for the title).
func addRegularTextFont(pdf *pdfDoc) error {
	pdf.AddUTF8FontFromBytes(textFont, "", goregular.TTF)
	if err := pdf.Error(); err != nil {
		return fmt.Errorf("load fonts: %w", err)
	}
	return nil
}

// drawPageTitle draws title, if any, centred in its band at the top of
// page in the lettering l.
func drawPageTitle(pdf *pdfDoc, page Page, title string, l lettering) {
	if title == "" {
		return
	}
	band := dotGridTitleBand(page)
	drawHeader(pdf, l, band, fitHeader(pdf, l, title, band.W))
}

// drawGridSheet draws s on the current page.
func drawGridSheet(pdf *pdfDoc, s gridSheet) {
	pdf.SetDrawColor(writingGrey, writingGrey, writingGrey)
	pdf.SetLineWidth(calendarLineWidth)
	for _, b := range s.Boxes {
		pdf.Rect(b.X, b.Y, b.W, b.H, "D")
	}
	for _, r := range s.Lines {
		pdf.Line(r.X1, r.Y, r.X2, r.Y)
	}
	pdf.SetTextColor(textGrey, textGrey, textGrey)
	for _, t := range s.Texts {
		pdf.SetFont(textFont, "", t.Size)
		x := t.Box.X
		if t.Centred {
			x += (t.Box.W - pdf.GetStringWidth(t.Text)) / 2
		}
		pdf.Text(x, baseline(t.Box.Y+(t.Box.H-lineHeight(t.Size))/2, t.Size), t.Text)
	}
}

// Cozy month calendar settings, mm.
const (
	calendarPillGap = 1.0 // between weekday pills
	calendarInset   = 0.6 // between a cell and its rounded border
	calendarCellR   = 2.0
)

// drawCozy draws the page in the Cozy style on the page just added: the
// page frame and title (see drawCozyPage), weekday headers on pastel pills
// in turn rose, butter, sage and lavender, day cells with rounded light
// borders, weekends tinted butter (white in Colour-in), blank cells dashed,
// and the same day numbers and weekday names in the same places.
func (o CalendarOptions) drawCozy(pdf *pdfDoc, page Page, title string, l lettering, labels PageLabels) error {
	if err := drawCozyPage(pdf, page, title, l, cozyLooks[CalendarKind]); err != nil {
		return err
	}
	shapes := o.cozyShapes(page)
	s := o.sheet(page, labels)
	for _, cell := range shapes.Cells {
		switch {
		case cell.Day == 0:
			cozyCell(pdf, cell.Box, calendarCellR, blankLine, nil, true)
		case cell.Weekend && !l.colourIn:
			cozyCell(pdf, cell.Box, calendarCellR, cellLine, &weekendTint, false)
		default:
			cozyCell(pdf, cell.Box, calendarCellR, cellLine, nil, false)
		}
	}
	headers, days := s.Texts[:7], s.Texts[7:]
	for c, h := range headers {
		tone := cozyTone(c % len(cozyTones))
		cozyPill(pdf, shapes.Pills[c], tone, l.colourIn)
		label := tone.colours().Ink
		if l.colourIn {
			label = ink
		}
		drawTexts(pdf, label, h)
	}
	drawTexts(pdf, ink, days...)
	return pdf.Error()
}

// cozyCalendar is what a Cozy month calendar draws for its grid, besides
// the texts: a rounded border inside each cell of the grid, row by row
// (the cell in week r, column c is Cells[r*7+c]), and a pill behind each
// weekday header, in column order.
type cozyCalendar struct {
	Area  Box // the space below the title band the grid is laid out in
	Cells []calendarCell
	Pills [7]Box
}

// calendarCell is a day cell of a Cozy month calendar: its day of the
// month (0 for a blank cell), whether it is a weekend day, and the box of
// its rounded border.
type calendarCell struct {
	Day     int
	Weekend bool
	Box     Box
}

// cozyShapes lays out the borders and pills drawCozy draws on page: the
// grid's cells (see grid) less calendarInset all round, and the header
// boxes made pills by calendarPill.
func (o CalendarOptions) cozyShapes(page Page) cozyCalendar {
	g := o.grid(page)
	shapes := cozyCalendar{Area: g.Area}
	for c := range shapes.Pills {
		shapes.Pills[c] = calendarPill(g.header(c))
	}
	for r, week := range g.Weeks {
		for c, day := range week {
			shapes.Cells = append(shapes.Cells, calendarCell{Day: day, Weekend: g.weekend(c), Box: padded(g.cell(r, c), calendarInset)})
		}
	}
	return shapes
}

// calendarPill is the pill behind a weekday header in box: the column less
// calendarPillGap, a little shorter than the header row.
func calendarPill(box Box) Box {
	return Box{X: box.X + calendarPillGap/2, Y: box.Y + 0.4, W: box.W - calendarPillGap, H: box.H - 0.8}
}

// drawTexts draws texts as drawGridSheet does, in colour c.
func drawTexts(pdf *pdfDoc, c rgb, texts ...moonText) {
	pdf.SetTextColor(c.R, c.G, c.B)
	for _, t := range texts {
		pdf.SetFont(textFont, "", t.Size)
		x := t.Box.X
		if t.Centred {
			x += (t.Box.W - pdf.GetStringWidth(t.Text)) / 2
		}
		pdf.Text(x, baseline(t.Box.Y+(t.Box.H-lineHeight(t.Size))/2, t.Size), t.Text)
	}
}

// calendarTitleDeco flanks a month calendar's title with rose and sage
// washi tape, a lavender star beyond the left tape and a butter sparkle
// beyond the right one, as far as the band has room.
func calendarTitleDeco(t pageTitle) cozyTitleDeco {
	left := []cozyOrn{
		tapeOrn(cozyTape{W: titleTapeW, H: titleTapeH, Deg: -6}, toneRose),
		doodleOrn(cozyStar, titleDoodle*0.8, toneLavender, false),
	}
	right := []cozyOrn{
		tapeOrn(cozyTape{W: titleTapeW, H: titleTapeH, Deg: 5}, toneSage),
		doodleOrn(cozySparkle, titleDoodle, toneButter, false),
	}
	return cozyTitleDeco{Orns: cozyBeside(t.Band, t.Text, left, right)}
}

// calendarEdge puts a rose flower on the frame's left side, low down.
func calendarEdge(frame Box) []cozyOrn {
	return []cozyOrn{edgeDoodle(frame, cozyFlower, frame.Y+frame.H*0.82, true, toneRose)}
}
