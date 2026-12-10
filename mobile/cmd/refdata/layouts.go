package main

import (
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"

	"bujo-helper/internal/i18n"
	"bujo-helper/internal/sheet"
)

// The page layout reference data: the dot grid, the kitchen conversions
// sheet, the plant field lines and the habit tracker, on the four papers
// the tablet notebooks use.

// layoutPaper is a paper the layouts are written for.
type layoutPaper struct {
	ID   string
	Page sheet.Page
}

// layoutPapers are A5, B5, A4 and US Letter.
var layoutPapers = []layoutPaper{
	{"a5", sheet.A5},
	{"b5", sheet.B5},
	{"a4", sheet.A4},
	{"letter", sheet.Letter},
}

// num is v as the shortest decimal that reads back as the same float64, so
// a port computing the same sums compares with no rounding error of its own.
func num(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }

// textFactors are a stand-in for the fonts: a width of the text's runes ×
// the font size × a factor in mm, one for the regular face and one for the
// bold. Text measured by the real fonts depends on the platform, so the
// layouts that fit text to boxes are written with this measure and the port
// is tested with the same one.
type textFactors struct {
	Name          string
	Regular, Bold float64
}

// measure is the width of text at pt points, in mm.
func (f textFactors) measure(text string, bold bool, pt float64) float64 {
	k := f.Regular
	if bold {
		k = f.Bold
	}
	return float64(utf8.RuneCountInString(text)) * pt * k
}

// dotGridSpacings are the spacings of a dot grid in mm, as the desktop
// offers them (sheet.DotSpacings).
var dotGridSpacings = sheet.DotSpacings

// dotGridTSV is the dot grid's columns, rows and origin on each paper at
// each spacing, with the title band.
func dotGridTSV() string {
	var b strings.Builder
	b.WriteString("paper\tspacing\tcolumns\trows\tx\ty\tpitch\n")
	for _, p := range layoutPapers {
		for _, spacing := range dotGridSpacings {
			g := sheet.NewDotGrid(p.Page, float64(spacing), true)
			fmt.Fprintf(&b, "%s\t%d\t%d\t%d\t%s\t%s\t%s\n", p.ID, spacing, g.Columns, g.Rows, num(g.X), num(g.Y), num(g.Pitch))
		}
	}
	return b.String()
}

// conversionsFactors are the measures the conversions sheet is laid out
// with: narrow, so every text fits at its largest size; wide, so the cells
// shrink; and huge, so they shrink to their smallest size and are cut with
// "…".
var conversionsFactors = []textFactors{
	{"narrow", 0.17, 0.19},
	{"wide", 0.31, 0.34},
	{"huge", 0.68, 0.76},
}

// conversionsTSV is the conversions sheet on each paper with each measure,
// in English: the headings, table boxes, header fills, rules and texts, in
// the order the sheet holds them. index is the place in that order, or the
// table for a fill; pt is a text's size and centred is 1 for a centred
// text; for a rule w is its length and h is 0.
func conversionsTSV() string {
	labels := catalogLabels(i18n.EN)
	var b strings.Builder
	b.WriteString("case\telement\tindex\tx\ty\tw\th\tpt\tcentred\ttext\n")
	row := func(id, element string, index int, x, y, w, h, pt float64, centred bool, text string) {
		c := 0
		if centred {
			c = 1
		}
		fmt.Fprintf(&b, "%s\t%s\t%d\t%s\t%s\t%s\t%s\t%s\t%d\t%s\n", id, element, index, num(x), num(y), num(w), num(h), num(pt), c, text)
	}
	for _, p := range layoutPapers {
		for _, f := range conversionsFactors {
			id := p.ID + "-" + f.Name
			// The headings are in the lettering font, which the sheet measures as a regular face of its own:
			// the stand-in for it is the bold factor, whatever the flag.
			heading := func(text string, _ bool, pt float64) float64 { return f.measure(text, true, pt) }
			s := sheet.ConversionsPageSheet(p.Page, labels, heading, f.measure)
			for i, h := range s.Headings {
				row(id, "heading", i, h.Box.X, h.Box.Y, h.Box.W, h.Box.H, h.Size, true, h.Text)
			}
			for i, t := range s.Tables {
				row(id, "table", i, t.X, t.Y, t.W, t.H, 0, false, "")
			}
			for _, fill := range s.Fills {
				row(id, "fill", fill.Table, fill.Box.X, fill.Box.Y, fill.Box.W, fill.Box.H, 0, false, "")
			}
			for i, r := range s.Grid.Lines {
				row(id, "rule", i, r.X1, r.Y, r.X2-r.X1, 0, 0, false, "")
			}
			for i, t := range s.Grid.Texts {
				row(id, "text", i, t.Box.X, t.Box.Y, t.Box.W, t.Box.H, t.Size, t.Centred, t.Text)
			}
		}
	}
	return b.String()
}

// plantFieldLinesMax is the largest line total the plant sharing is
// written for: more than any page of the tablet's papers holds.
const plantFieldLinesMax = 150

// plantFieldLinesTSV shares each total of writing lines, from 0 to
// plantFieldLinesMax, between light, water, soil and notes.
func plantFieldLinesTSV() string {
	var b strings.Builder
	b.WriteString("lines\tlight\twater\tsoil\tnotes\n")
	for n := 0; n <= plantFieldLinesMax; n++ {
		f := sheet.PlantFieldLines(n)
		fmt.Fprintf(&b, "%d\t%d\t%d\t%d\t%d\n", n, f[0], f[1], f[2], f[3])
	}
	return b.String()
}

// habitsFactor is the measure the habit tracker is laid out with: wide
// enough that the day numbers shrink on the narrow papers and long names
// are cut.
var habitsFactor = textFactors{Name: "habits", Regular: 0.30, Bold: 0.30}

// habitSet is a list of habits the tracker is laid out for.
type habitSet struct {
	Name   string
	Habits []string
}

// habitSets are no habits (a page of blank rows), a few short ones, a dozen
// of very different lengths, and the most a tracker holds.
func habitSets() []habitSet {
	many := make([]string, sheet.MaxHabits)
	for i := range many {
		many[i] = fmt.Sprintf("Habit %02d %s", i+1, strings.Repeat("x", i%9))
	}
	return []habitSet{
		{"none", nil},
		{"short", []string{"Run", "Read", "Meditate", "Water", "Stretch"}},
		{"mixed", []string{
			"Run", "Drink two litres of water", "Write", "Sleep before ten", "Read a chapter of a good book",
			"Call", "Practise the guitar for twenty minutes without looking at the phone", "Walk", "Floss",
			"Take the vitamins", "Plan tomorrow", "No sugar after dinner",
		}},
		{"many", many},
	}
}

// habitMonths are a month of each length: 28, 29, 30 and 31 days.
var habitMonths = []struct{ Year, Month int }{{2027, 2}, {2028, 2}, {2027, 4}, {2026, 12}}

// habitElementMonths are the months whose page elements are written: the
// shortest and the longest.
var habitElementMonths = map[[2]int]bool{{2027, 2}: true, {2026, 12}: true}

// habitCase names a tracker, such as "a5-2026-12-mixed".
func habitCase(p layoutPaper, year, month int, set habitSet) string {
	return fmt.Sprintf("%s-%04d-%02d-%s", p.ID, year, month, set.Name)
}

// habitsLayoutTSV is the habit tracker's geometry for each paper, month
// length and list of habits: the days, the name column, a box's side, a
// row's and the header's height, the day numbers' size and the rows to a
// page, with the habits joined by "|".
func habitsLayoutTSV() string {
	var b strings.Builder
	b.WriteString("case\tpaper\tyear\tmonth\thabits\tdays\tnameW\tbox\trowH\theaderH\tdaySize\tperPage\n")
	for _, p := range layoutPapers {
		for _, m := range habitMonths {
			for _, set := range habitSets() {
				o := sheet.HabitsOptions{Year: m.Year, Month: m.Month, Habits: set.Habits}
				g := sheet.HabitsPageLayout(o, p.Page, habitsFactor.measure)
				fmt.Fprintf(&b, "%s\t%s\t%d\t%d\t%s\t%d\t%s\t%s\t%s\t%s\t%s\t%d\n", habitCase(p, m.Year, m.Month, set), p.ID, m.Year, m.Month,
					strings.Join(set.Habits, "|"), g.Days, num(g.NameW), num(g.Box), num(g.RowH), num(g.HeaderH), num(g.DaySize), g.PerPage)
			}
		}
	}
	return b.String()
}

// habitsElementsTSV is the elements of the first page of the trackers of
// habitElementMonths: each day number's text (row 0), each habit's name as
// the page cuts it (the text), the first and the last day's box of the first
// and the last row and each blank row's writing line, with the box or the
// line in mm. A name's x, y, w and h are the box it is centred in.
func habitsElementsTSV() string {
	var b strings.Builder
	b.WriteString("case\telement\trow\tday\tx\ty\tw\th\tpt\ttext\n")
	row := func(id, element string, r, day int, x, y, w, h, pt float64, text string) {
		fmt.Fprintf(&b, "%s\t%s\t%d\t%d\t%s\t%s\t%s\t%s\t%s\t%s\n", id, element, r, day, num(x), num(y), num(w), num(h), num(pt), text)
	}
	for _, p := range layoutPapers {
		for _, m := range habitMonths {
			if !habitElementMonths[[2]int{m.Year, m.Month}] {
				continue
			}
			for _, set := range habitSets() {
				o := sheet.HabitsOptions{Year: m.Year, Month: m.Month, Habits: set.Habits}
				g := sheet.HabitsPageLayout(o, p.Page, habitsFactor.measure)
				page := sheet.HabitsPageSheets(o, p.Page, habitsFactor.measure)[0]
				id := habitCase(p, m.Year, m.Month, set)
				// The texts are the day numbers, then the habits' names.
				for i, t := range page.Texts {
					if i < g.Days {
						row(id, "day", 0, i+1, t.Box.X, t.Box.Y, t.Box.W, t.Box.H, t.Size, t.Text)
					} else {
						row(id, "name", i-g.Days, 0, t.Box.X, t.Box.Y, t.Box.W, t.Box.H, t.Size, t.Text)
					}
				}
				for i, l := range page.Lines {
					row(id, "line", i, 0, l.X1, l.Y, l.X2-l.X1, 0, 0, "")
				}
				// The boxes of the first and the last row, in days the first
				// and the last.
				rows := len(page.Boxes) / g.Days
				for _, r := range []int{0, rows - 1} {
					for _, d := range []int{1, g.Days} {
						box := page.Boxes[r*g.Days+d-1]
						row(id, "box", r, d, box.X, box.Y, box.W, box.H, 0, "")
					}
				}
			}
		}
	}
	return b.String()
}
