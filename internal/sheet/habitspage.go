package sheet

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// HabitsKind is the ID of the habit tracker page kind: a habit per row and
// a box per day of the month, to tick off each day a habit is kept.
const HabitsKind = "habits"

// Habit list limits.
const (
	MaxHabits     = 40 // habits in a tracker
	MaxHabitRunes = 60 // characters in a habit
)

// Habit tracker drawing settings: lengths in millimetres, font sizes in
// points.
const (
	habitsNameSize    = 7.0 // habit names
	habitsMaxDaySize  = 6.0 // day-number header, shrunk to fit narrow boxes
	habitsMinDaySize  = 4.0
	habitsMaxBox      = 6.0 // largest day box
	habitsMinName     = 20.0
	habitsMaxNameFrac = 0.3 // widest name column, of the width
	habitsRowRatio    = 1.5 // row height, of the box size
	habitsMinRow      = 6.0 // lowest row, room to write a habit by hand
	habitsPad         = 1.0 // around habit names and day numbers
)

// HabitsOptions are the options of a habit tracker page.
type HabitsOptions struct {
	Month int `json:"month"` // 1–12; 0 means the current month
	Year  int `json:"year"`  // MinCalendarYear–MaxCalendarYear; 0 means the current year
	// Habits are the rows, normalised by normalizeHabit, blank ones
	// dropped: at most MaxHabits of at most MaxHabitRunes characters. None
	// prints blank rows to write habits in by hand.
	Habits []string `json:"habits"`
}

var defaultHabits = HabitsOptions{Habits: []string{}}

// decodeHabits decodes habit tracker options, like decodeOptions, with the
// habits normalised and blank ones dropped, and resolves a month or year of 0
// to the current one.
func decodeHabits(raw json.RawMessage) (pageDoc, error) {
	doc, err := decodeOptions(defaultHabits)(raw)
	if err != nil {
		return nil, err
	}
	o := doc.(HabitsOptions)
	o.Habits = normalizeHabits(o.Habits)
	if o.Month, o.Year, err = currentMonth(o.Month, o.Year, "habit tracker"); err != nil {
		return nil, err
	}
	return o, nil
}

// normalizeHabits returns habits normalised by normalizeHabit, without the
// blank ones; never nil.
func normalizeHabits(habits []string) []string {
	out := []string{}
	for _, h := range habits {
		if h = normalizeHabit(h); h != "" {
			out = append(out, h)
		}
	}
	return out
}

// normalizeHabit returns h with each run of control or space characters
// (tabs, new lines, any unicode.IsControl rune) replaced by one space and
// none at either end, so "Read\tbooks" prints as "Read books" and a habit
// of only such characters is blank. A pasted list can carry tabs or stray
// control codes the user cannot see; printing a space is kinder than an
// error naming an invisible character.
func normalizeHabit(h string) string {
	var b strings.Builder
	gap := false
	for _, r := range h {
		if unicode.IsControl(r) || unicode.IsSpace(r) {
			gap = true
			continue
		}
		if gap && b.Len() > 0 {
			b.WriteByte(' ')
		}
		gap = false
		b.WriteRune(r)
	}
	return b.String()
}

// validate checks the month, the year and the habits as they print:
// normalised, blank ones dropped.
func (o HabitsOptions) validate() error {
	if err := validateMonth(o.Month, o.Year, "habit tracker"); err != nil {
		return err
	}
	habits := normalizeHabits(o.Habits)
	if len(habits) > MaxHabits {
		return fmt.Errorf("habit tracker: %d habits, want at most %d", len(habits), MaxHabits)
	}
	for _, h := range habits {
		if n := utf8.RuneCountInString(h); n > MaxHabitRunes {
			return fmt.Errorf("habit tracker habit %q: %d characters, want at most %d", h, n, MaxHabitRunes)
		}
	}
	return nil
}

// pages is the page count on A4, the default paper, and at least 1: it has
// no error to return, so if pagesOn fails (only if the embedded Go font
// does not load) it reports the one page the tracker always takes. PageCount
// does not use it: it asks pagesOn for the chosen paper and returns its
// error.
func (o HabitsOptions) pages() int {
	n, err := o.pagesOn(A4)
	if err != nil {
		return 1
	}
	return max(1, n)
}

// pagesOn is how many pages the tracker takes on page: its rows run over
// pages when they do not fit.
func (o HabitsOptions) pagesOn(page Page) (int, error) {
	pdf := newPDF(page)
	if err := addRegularTextFont(pdf); err != nil {
		return 0, err
	}
	return len(o.sheets(page, pdfMeasure(pdf))), nil
}

// defaultTitle is the HabitsTitle label with the month name in place of
// "{month}", e.g. "Habits · February". The label is not a format string,
// so a translation cannot inject formatting verbs.
func (o HabitsOptions) defaultTitle(labels PageLabels) string {
	return strings.ReplaceAll(labels.HabitsTitle, "{month}", labels.Months[o.Month-1])
}

// draw draws the pages, each with the title centred in its band at the top
// in the lettering l and the tracker rows below it.
func (o HabitsOptions) draw(pdf *pdfDoc, page Page, title string, l lettering, _ PageLabels) error {
	if err := addRegularTextFont(pdf); err != nil {
		return err
	}
	if pdf.cozy() {
		return o.drawCozy(pdf, page, title, l)
	}
	for _, s := range o.sheets(page, pdfMeasure(pdf)) {
		pdf.AddPage()
		drawPageTitle(pdf, page, title, l)
		drawGridSheet(pdf, s)
	}
	return pdf.Error()
}

// habitsLayout is the geometry of a habit tracker page, below the title
// band: the name column, then a column of square boxes per day.
type habitsLayout struct {
	Area    Box
	Days    int
	NameW   float64 // the name column
	Box     float64 // a day box's side, and the day columns' width
	RowH    float64
	HeaderH float64 // the day-number header row
	DaySize float64 // the day numbers' font size
	PerPage int     // rows per page
}

// layout sizes the tracker on page. The name column fits the longest habit
// name (measured by measure) between habitsMinName and habitsMaxNameFrac
// of the width, or takes that widest share with no habits; the boxes share
// the rest, up to habitsMaxBox, and the name column takes any width the
// boxes leave. Rows are habitsRowRatio boxes high, at least habitsMinRow.
func (o HabitsOptions) layout(page Page, measure measureFunc) habitsLayout {
	area := moonArea(page)
	days := daysIn(o.Year, time.Month(o.Month))
	nameW := area.W * habitsMaxNameFrac
	if len(o.Habits) > 0 {
		longest := 0.0
		for _, h := range o.Habits {
			longest = max(longest, measure(h, false, habitsNameSize))
		}
		nameW = min(max(longest+2*habitsPad, habitsMinName), nameW)
	}
	box := min((area.W-nameW)/float64(days), habitsMaxBox)
	nameW = area.W - box*float64(days)

	// The widest day number fits its column with a little room.
	widest := func(pt float64) float64 {
		w := 0.0
		for d := 1; d <= days; d++ {
			w = max(w, measure(strconv.Itoa(d), false, pt))
		}
		return w
	}
	daySize := habitsMaxDaySize
	for daySize > habitsMinDaySize && widest(daySize) > box-habitsPad/2 {
		daySize -= 0.5
	}
	headerH := lineHeight(daySize) + 1.5
	rowH := max(box*habitsRowRatio, habitsMinRow)
	return habitsLayout{
		Area:    area,
		Days:    days,
		NameW:   nameW,
		Box:     box,
		RowH:    rowH,
		HeaderH: headerH,
		DaySize: daySize,
		PerPage: max(1, int(math.Floor((area.H-headerH)/rowH+1e-9))),
	}
}

// sheets lays out the tracker's pages, rows from the top of the space
// below the title band: on each page the day-number header row, then a row
// per habit, its name in the name column (cut with "…" if too long) and a
// box per day centred down the row. Rows that do not fit go on further
// pages. With no habits, one page of blank rows, each with a writing line
// in the name column.
func (o HabitsOptions) sheets(page Page, measure measureFunc) []gridSheet {
	g := o.layout(page, measure)
	pages := o.pageRows(g)
	left := g.Area.X + g.NameW
	out := make([]gridSheet, len(pages))
	for p, rows := range pages {
		s := &out[p]
		for d := 0; d < g.Days; d++ {
			s.Texts = append(s.Texts, moonText{Text: strconv.Itoa(d + 1), Box: Box{X: left + float64(d)*g.Box, Y: g.Area.Y, W: g.Box, H: g.HeaderH}, Size: g.DaySize, Centred: true})
		}
		for r, habit := range rows {
			y := g.Area.Y + g.HeaderH + float64(r)*g.RowH
			boxY := y + (g.RowH-g.Box)/2
			if habit == "" {
				s.Lines = append(s.Lines, moonRule{X1: g.Area.X + habitsPad, X2: left - habitsPad, Y: boxY + g.Box})
			} else {
				nameBox := Box{X: g.Area.X + habitsPad, Y: y, W: g.NameW - 2*habitsPad, H: g.RowH}
				s.Texts = append(s.Texts, moonText{Text: fitText(habit, nameBox.W, habitsNameSize, measure), Box: nameBox, Size: habitsNameSize})
			}
			for d := 0; d < g.Days; d++ {
				s.Boxes = append(s.Boxes, Box{X: left + float64(d)*g.Box, Y: boxY, W: g.Box, H: g.Box})
			}
		}
	}
	return out
}

// pageRows are the rows of each page of the tracker laid out as g: the
// habits, g.PerPage a page, or one page of blank ("") rows with none.
func (o HabitsOptions) pageRows(g habitsLayout) [][]string {
	var pages [][]string
	if len(o.Habits) == 0 {
		pages = [][]string{make([]string, g.PerPage)}
	}
	for i := 0; i < len(o.Habits); i += g.PerPage {
		pages = append(pages, o.Habits[i:min(i+g.PerPage, len(o.Habits))])
	}
	return pages
}

// Cozy habit tracker settings, mm.
const (
	habitsBullet   = 1.8  // a row's bullet, in the left margin
	habitsCheck    = 0.32 // a check circle's radius, of the box size
	habitsCheckMax = 1.9
	habitsCheckW   = 0.3
)

// drawCozy draws the tracker's pages in the Cozy style: on each, the page
// frame and title (see drawCozyPage), weekend columns tinted butter (left
// out in Colour-in), a bullet per row in the left margin in turn rose,
// butter, sage and lavender, dotted rules under the header and each row
// (a blank row's only under its days, its writing line being dotted too),
// a small round check circle in each day box, and the same names and day
// numbers in the same places.
func (o HabitsOptions) drawCozy(pdf *pdfDoc, page Page, title string, l lettering) error {
	measure := pdfMeasure(pdf)
	g := o.layout(page, measure)
	frame := cozyPageFrame(page)
	left := g.Area.X + g.NameW
	pages := o.pageRows(g)
	for i, s := range o.sheets(page, measure) {
		rows := len(pages[i])
		pdf.AddPage()
		if err := drawCozyPage(pdf, page, title, l, cozyLooks[HabitsKind]); err != nil {
			return err
		}
		bottom := g.Area.Y + g.HeaderH + float64(rows)*g.RowH
		if !l.colourIn {
			g0 := saveGState(pdf)
			setFill(pdf, weekendTint)
			for d := 0; d < g.Days; d++ {
				if weekendDay(o.Year, time.Month(o.Month), d+1) {
					pdf.Rect(left+float64(d)*g.Box, g.Area.Y, g.Box, bottom-g.Area.Y, "F")
				}
			}
			g0.restore(pdf)
		}
		rules := []Line{{X1: g.Area.X, Y1: g.Area.Y + g.HeaderH, X2: g.Area.X + g.Area.W, Y2: g.Area.Y + g.HeaderH}}
		for r, habit := range pages[i] {
			// A blank row's name column has its writing line instead.
			x1 := g.Area.X
			if habit == "" {
				x1 = left
			}
			y := g.Area.Y + g.HeaderH + float64(r+1)*g.RowH
			rules = append(rules, Line{X1: x1, Y1: y, X2: g.Area.X + g.Area.W, Y2: y})
		}
		for _, r := range s.Lines {
			rules = append(rules, Line{X1: r.X1, Y1: r.Y, X2: r.X2, Y2: r.Y})
		}
		writeLines(pdf, rules...)
		for r, spot := range cozyHabitBullets(g, frame, rows) {
			cozyBulletDot(pdf, spot, cozyTone(r%len(cozyTones)), l.colourIn)
		}
		drawCheckCircles(pdf, s.Boxes)
		drawTexts(pdf, ink, s.Texts...)
	}
	return pdf.Error()
}

// weekendDay reports whether day of month in year is a Saturday or a
// Sunday.
func weekendDay(year int, month time.Month, day int) bool {
	wd := time.Date(year, month, day, 0, 0, 0, 0, time.UTC).Weekday()
	return wd == time.Saturday || wd == time.Sunday
}

// cozyHabitBullets places the bullets of the first rows rows of a page of
// the tracker laid out as g: centred down each row, midway between the
// page frame and the name column, in the left margin.
func cozyHabitBullets(g habitsLayout, frame Box, rows int) []cozySpot {
	x := (frame.X + cozyFrameWidth/2 + g.Area.X) / 2
	out := make([]cozySpot, rows)
	for r := range out {
		out[r] = cozySpot{X: x, Y: g.Area.Y + g.HeaderH + (float64(r)+0.5)*g.RowH, Size: habitsBullet}
	}
	return out
}

// cozyBulletDot fills a round bullet on s in tone's tape colour, or, in
// colour-in, outlines it in ink on white.
func cozyBulletDot(pdf *pdfDoc, s cozySpot, tone cozyTone, colourIn bool) {
	defer saveGState(pdf).restore(pdf)
	if colourIn {
		setFill(pdf, white)
		setDraw(pdf, ink)
		pdf.SetLineWidth(cozyThinLine)
		pdf.Circle(s.X, s.Y, s.Size/2, "FD")
		return
	}
	setFill(pdf, tone.colours().Tape)
	pdf.Circle(s.X, s.Y, s.Size/2, "F")
}

// drawCheckCircles outlines a small circle in the middle of each box, to
// tick, in the light check colour.
func drawCheckCircles(pdf *pdfDoc, boxes []Box) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, checkDot)
	pdf.SetLineWidth(habitsCheckW)
	for _, b := range boxes {
		r := min(b.W*habitsCheck, habitsCheckMax)
		pdf.Circle(b.X+b.W/2, b.Y+b.H/2, r, "D")
	}
}

// habitsTitleDeco sets a habit tracker's title on a rose ribbon with
// notched ends, or a rose pill when the band is too narrow for it, with a
// lavender sparkle each side when there is room.
func habitsTitleDeco(t pageTitle) cozyTitleDeco {
	d := cozyTitleDeco{Tone: toneRose}
	core := t.Text
	if b, ok := titleBack(t, titleRibbonPadX); ok {
		d.Back, d.Ribbon, core = b, true, b
	} else if b, ok := titleBack(t, titlePillPadX); ok {
		d.Back, core = b, b
	}
	spark := []cozyOrn{doodleOrn(cozySparkle, titleDoodle, toneLavender, false)}
	d.Orns = cozyBeside(t.Band, core, spark, spark)
	return d
}

// habitsEdge puts a butter flower on the frame's right side, low down.
func habitsEdge(frame Box) []cozyOrn {
	return []cozyOrn{edgeDoodle(frame, cozyFlower, frame.Y+frame.H*0.85, false, toneButter)}
}
