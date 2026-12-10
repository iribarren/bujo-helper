// Command refdata writes reference data for a mobile app that draws
// bujo-helper's month calendar and task list pages itself: Cozy PDFs to
// compare with by eye, and the calendar maths, the page geometry and the
// moon phases as TSV to test against.
//
// Usage:
//
//	go run ./mobile/cmd/refdata -out DIR
//
// It writes DIR/ref/*.pdf, DIR/testdata/*.tsv and DIR/testdata/README.txt
// (see readme), replacing files of the same names.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"

	"bujo-helper/internal/i18n"
	"bujo-helper/internal/sheet"
	"bujo-helper/mobile/pages"
)

func main() {
	out := flag.String("out", "", "directory to write ref/ and testdata/ into")
	flag.Parse()
	if *out == "" || flag.NArg() > 0 {
		fmt.Fprintln(os.Stderr, "usage: refdata -out DIR")
		os.Exit(2)
	}
	if err := run(*out, revision()); err != nil {
		log.Fatal(err)
	}
}

// Reference page settings: A5, the default title and lettering font.
const (
	paper           = "a5"
	settingsJSON    = `{"paper":"` + paper + `"}`
	calendarOptions = `{"month":12,"year":2026,"weekStart":"mon"}`
	firstYear       = 1990
	lastYear        = 2060
)

// tasksOptions are the reference task lists, by language: 12 rows, the
// first task done.
var tasksOptions = map[i18n.Lang][]sheet.TaskEntry{
	i18n.EN: {{Text: "Water the plants", Done: true}, {Text: "Pack the charger"}, {Text: "Call the vet"}},
	i18n.ES: {{Text: "Regar las plantas", Done: true}, {Text: "Meter el cargador"}, {Text: "Llamar al veterinario"}},
}

// calendarCase is a month calendar whose geometry the reference data
// holds, with the week rows it must have.
type calendarCase struct {
	Year, Month int
	WeekStart   string
	Weeks       int
}

// id is the case's name in the TSV, such as "2027-02-mon".
func (c calendarCase) id() string {
	return fmt.Sprintf("%04d-%02d-%s", c.Year, c.Month, c.WeekStart)
}

// calendarCases are a 4-, a 5- and a 6-week month from Monday, and the
// reference month from Sunday: February 2027 starts on a Monday and has 28
// days, December 2026 starts on a Tuesday, and March 2026 on a Sunday.
var calendarCases = []calendarCase{
	{2027, 2, sheet.CalendarMonday, 4},
	{2026, 12, sheet.CalendarMonday, 5},
	{2026, 3, sheet.CalendarMonday, 6},
	{2026, 12, sheet.CalendarSunday, 5},
}

// tasksCases are the task lists whose geometry the reference data holds,
// by row count.
var tasksCases = []int{12, 8}

// run writes the reference data into dir, naming commit in the README.
func run(dir, commit string) error {
	ref, data := filepath.Join(dir, "ref"), filepath.Join(dir, "testdata")
	for _, d := range []string{ref, data} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return err
		}
	}
	for _, lang := range []i18n.Lang{i18n.EN, i18n.ES} {
		labels, err := json.Marshal(catalogLabels(lang))
		if err != nil {
			return err
		}
		tasks, err := json.Marshal(sheet.TasksOptions{Rows: sheet.DefaultTaskRows, Entries: tasksOptions[lang]})
		if err != nil {
			return err
		}
		for _, p := range []struct{ name, kind, options string }{
			{"calendar-2026-12", sheet.CalendarKind, calendarOptions},
			{"tasks", sheet.TasksKind, string(tasks)},
		} {
			pdf, err := pages.Render(p.kind, settingsJSON, string(labels), p.options)
			if err != nil {
				return fmt.Errorf("%s (%s): %w", p.name, lang, err)
			}
			if err := os.WriteFile(filepath.Join(ref, p.name+"-"+string(lang)+".pdf"), pdf, 0o644); err != nil {
				return err
			}
		}
	}
	geometry, err := calendarGeometry()
	if err != nil {
		return err
	}
	tasksGeometry, err := tasksGeometryTSV()
	if err != nil {
		return err
	}
	moonEvents, err := moonEventsTSV()
	if err != nil {
		return err
	}
	moonDays, err := moonDaysTSV()
	if err != nil {
		return err
	}
	mapCountries, err := mapCountriesTSV()
	if err != nil {
		return err
	}
	mapRings, err := mapRingsTSV()
	if err != nil {
		return err
	}
	for name, content := range map[string]string{
		"calendar-weeks.tsv":       weeksTSV(),
		"weekdays.tsv":             weekdaysTSV(),
		"calendar-a5-geometry.tsv": geometry,
		"tasks-a5-geometry.tsv":    tasksGeometry,
		"moon-events.tsv":          moonEvents,
		"moon-days.tsv":            moonDays,
		"dot-grid.tsv":             dotGridTSV(),
		"conversions-layout.tsv":   conversionsTSV(),
		"plant-field-lines.tsv":    plantFieldLinesTSV(),
		"habits-layout.tsv":        habitsLayoutTSV(),
		"habits-elements.tsv":      habitsElementsTSV(),
		"map-countries.tsv":        mapCountries,
		"map-views.tsv":            mapViewsTSV(),
		"map-grid.tsv":             mapGridTSV(),
		"map-rings.tsv":            mapRings,
		"README.txt":               readme(commit),
	} {
		if err := os.WriteFile(filepath.Join(data, name), []byte(content), 0o644); err != nil {
			return err
		}
	}
	return nil
}

// catalogLabels are the page labels of lang, as the desktop app builds
// them from its catalog.
func catalogLabels(lang i18n.Lang) sheet.PageLabels {
	return sheet.CatalogPageLabels(func(key string) string { return i18n.T(lang, key) }, string(lang))
}

// weekStarts are the week starts, Monday first.
var weekStarts = []string{sheet.CalendarMonday, sheet.CalendarSunday}

// weeksTSV lays out every month from firstYear to lastYear from either
// week start: the rows joined by ";", the days of a row by ",", 0 for a
// blank cell.
func weeksTSV() string {
	var b strings.Builder
	b.WriteString("year\tmonth\tweekstart\tweeks\n")
	for year := firstYear; year <= lastYear; year++ {
		for month := 1; month <= 12; month++ {
			for _, ws := range weekStarts {
				var rows []string
				for _, week := range sheet.MonthWeeks(year, month, ws) {
					days := make([]string, len(week))
					for i, d := range week {
						days[i] = strconv.Itoa(d)
					}
					rows = append(rows, strings.Join(days, ","))
				}
				fmt.Fprintf(&b, "%d\t%d\t%s\t%s\n", year, month, ws, strings.Join(rows, ";"))
			}
		}
	}
	return b.String()
}

// weekdaysTSV lists the English weekday labels from either week start.
func weekdaysTSV() string {
	var b strings.Builder
	b.WriteString("weekstart\tnames\n")
	for _, ws := range weekStarts {
		fmt.Fprintf(&b, "%s\t%s\n", ws, strings.Join(sheet.Weekdays(sheet.PageLabels{}, ws), ","))
	}
	return b.String()
}

// geometryHeader starts a geometry TSV.
const geometryHeader = "case\telement\tindex\tday\tx\ty\tw\th\n"

// writeGeometry appends the elements of case id to b.
func writeGeometry(b *strings.Builder, id string, elements []sheet.PageElement) {
	for _, e := range elements {
		fmt.Fprintf(b, "%s\t%s\t%d\t%d\t%.4f\t%.4f\t%.4f\t%.4f\n", id, e.Element, e.Index, e.Day, e.X, e.Y, e.W, e.H)
	}
}

// calendarGeometry is the geometry TSV of calendarCases on A5, checking
// that each has its week rows.
func calendarGeometry() (string, error) {
	var b strings.Builder
	b.WriteString(geometryHeader)
	for _, c := range calendarCases {
		if n := len(sheet.MonthWeeks(c.Year, c.Month, c.WeekStart)); n != c.Weeks {
			return "", fmt.Errorf("%s has %d weeks, want %d", c.id(), n, c.Weeks)
		}
		options := fmt.Sprintf(`{"month":%d,"year":%d,"weekStart":%q}`, c.Month, c.Year, c.WeekStart)
		_, elements, err := sheet.PageGeometry(sheet.CalendarKind, sheet.PageSettings{Paper: paper}, json.RawMessage(options))
		if err != nil {
			return "", fmt.Errorf("%s: %w", c.id(), err)
		}
		writeGeometry(&b, c.id(), elements)
	}
	return b.String(), nil
}

// tasksGeometryTSV is the geometry TSV of tasksCases on A5, as "rows12"
// and so on.
func tasksGeometryTSV() (string, error) {
	var b strings.Builder
	b.WriteString(geometryHeader)
	for _, rows := range tasksCases {
		id := "rows" + strconv.Itoa(rows)
		_, elements, err := sheet.PageGeometry(sheet.TasksKind, sheet.PageSettings{Paper: paper}, json.RawMessage(fmt.Sprintf(`{"rows":%d}`, rows)))
		if err != nil {
			return "", fmt.Errorf("%s: %w", id, err)
		}
		writeGeometry(&b, id, elements)
	}
	return b.String(), nil
}

// readme describes the data and how it was made.
func readme(commit string) string {
	var cases []string
	for _, c := range calendarCases {
		cases = append(cases, fmt.Sprintf("%s (%d weeks)", c.id(), c.Weeks))
	}
	return `Reference data for drawing bujo-helper's month calendar, task list, moon, dot grid,
kitchen conversions, habit tracker, plant care and visited map pages on a tablet.

Generated by bujo-helper commit ` + commit + ` with:

    go run ./mobile/cmd/refdata -out DIR

ref/ (next to this folder)
  calendar-2026-12-en.pdf, calendar-2026-12-es.pdf
      Cozy month calendar, A5, December 2026, weeks from Monday, the default
      title and lettering font, labels from the app's catalog in English and
      Spanish (mobile/pages.Render).
  tasks-en.pdf, tasks-es.pdf
      Cozy task list, A5, 12 rows, three tasks, the first done.

testdata/
  calendar-weeks.tsv
      year, month, weekstart (mon or sun), weeks: every month from ` + strconv.Itoa(firstYear) + `-01 to
      ` + strconv.Itoa(lastYear) + `-12 laid out as the calendar does (internal/sheet monthWeeks):
      rows joined by ";", the 7 days of a row by ",", 0 for a blank cell.
  weekdays.tsv
      weekstart, names: the English weekday labels in display order.
  calendar-a5-geometry.tsv, tasks-a5-geometry.tsv
      case, element, index, day, x, y, w, h: the page elements in mm from
      the top left of an A5 page, 4 decimals (internal/sheet PageGeometry,
      the functions the drawing uses). Calendar cases: ` + strings.Join(cases, ", ") + `.
      Elements: area (the space below the title band); pill (weekday header
      pill, index = column); cell (the rounded border of a day cell, index =
      row * 7 + column, day = day of the month, 0 for blank). Task list cases:
      rows12, rows8. Elements per row (index from the top): row; box (the
      checkbox); line (the write-on line from x to x + w at y, h = 0); text
      (x = start of the baseline, y = baseline, w = width the text may take,
      h = font size, 11 pt).
  moon-events.tsv
      k, event, jde, unix: every true new and full moon from ` + strconv.Itoa(moonEventsFirstYear) + `-01-01 to the end of
      ` + strconv.Itoa(moonEventsLastYear) + ` (internal/sheet moonEvents, Meeus's Astronomical Algorithms, chapter
      49). k is the lunation: an integer for a new moon, and a half more for the full moon
      after it, 0 being the new moon of 6 January 2000. event is new or full. jde is the Julian
      Ephemeris Day (Terrestrial Time) of moonPhaseJDE(k), 9 decimals. unix is the time in UTC
      as Unix seconds: moonPhaseTime takes ΔT off and rounds to whole seconds.
  moon-days.tsv
      zone, year, month, day, phase, event: every day of every month from ` + strconv.Itoa(moonDaysFirstYear) + `-01 to
      ` + strconv.Itoa(moonDaysLastYear) + `-12 in ` + strings.Join(moonZones, " and ") + ` (internal/sheet moonMonth). Pacific/Auckland is +12 in
      winter and +13 in summer, so its local dates are often a day ahead of UTC's. phase is the
      lunation fraction at local noon in [0, 1), 12 decimals: 0 new, 0.5 full. event is the new
      or full moon that falls on that local date (none, new or full).
  dot-grid.tsv
      paper, spacing, columns, rows, x, y, pitch: the dot grid on a5, b5, a4 and letter at each spacing
      (4, 5 and 6 mm), with the title band (internal/sheet newDotGrid). columns and rows count dots;
      x and y are the first dot's centre in mm from the top left of the page. Numbers are written as
      the shortest decimal that reads back as the same float64.
  conversions-layout.tsv
      case, element, index, x, y, w, h, pt, centred, text: the kitchen conversions sheet in English on
      the four papers (internal/sheet ConversionsOptions.sheet, in the default lettering). The case is
      the paper and a measure of text: the sheet fits text to boxes, and the fonts' widths depend on
      the platform, so the data is made with a stand-in, a width of the text's characters x the size in
      points x a factor in mm: ` + factorsText(conversionsFactors) + `
      (regular for the cells and the caption, bold for the headings). narrow fits every text at its largest size, wide shrinks the cells and huge cuts
      texts with "…". Elements, in the order the sheet holds them: heading (index = table; the box the
      heading is centred in, pt its size), table (the box of its header and rows), fill (index = table;
      the header row's fill), rule (the line between two rows from x to x + w at y, h = 0), text (a
      cell's or a caption's box, pt its size, centred 1 or 0, text as it is cut). Tables are in the
      order volume, weight, oven, cups to grams.
  plant-field-lines.tsv
      lines, light, water, soil, notes: how ` + strconv.Itoa(plantFieldLinesMax) + ` writing lines and fewer are shared between the four fields
      of a plant (internal/sheet plantFieldLines).
  habits-layout.tsv
      case, paper, year, month, habits, days, nameW, box, rowH, headerH, daySize, perPage: the habit
      tracker's geometry (internal/sheet HabitsOptions.layout) on the four papers, in February 2027,
      February 2028, April 2027 and December 2026 (28 to 31 days), for no habits, a few, a dozen of
      different lengths and the 40 a tracker holds. habits are joined by "|". Text is measured with
      a stand-in of ` + num(habitsFactor.Regular) + ` mm per character per point, which shrinks the day numbers on the
      narrow papers and cuts long names. nameW is the name column, box a day box's side, rowH and headerH heights, daySize the day
      numbers' size in points and perPage the rows to a page; all in mm.
  habits-elements.tsv
      case, element, row, day, x, y, w, h, pt, text: the first page's elements for the cases of
      December 2026 and February 2027 (internal/sheet HabitsOptions.sheets). Elements: day (the day
      number's text, in its header cell), name (a habit's name as it is cut with "…", in the box it is
      written in, row from 0), box (a day box: the first and last day of the first and the last row),
      line (a blank row's writing line, from x to x + w at y, h = 0).
  map-countries.tsv
      key, iso2, iso3, continent, nameEN, nameES, names, rings, points, minLon, minLat, maxLon, maxLat:
      the countries of the embedded map (internal/sheet/mapdata/countries.bin) in the file's order.
      key is the ISO 3166 alpha-3 code, or the English name where Natural Earth has none (the key the
      tablet stores a visited country under; they are all different). names are every name joined by
      "|". points counts the points of every ring, a ring's first point counted again at its end. Bounds
      are in degrees.
  map-views.tsv
      region, centreLon, centreLat, minLon, maxLon, minLat, maxLat, minX, minY, maxX, maxY, boundary,
      outline, thirdLon, thirdLat: each region's centre and lon/lat box (mapRegionViews), the bounds of
      its view in projected units (newMapView, 10 decimals), the number of points on its boundary and
      on its outline (the world's only), and the boundary's point a third of the way along.
  map-grid.tsv
      region, lon, lat, x, y, distance, wrapEast, wrapWest: every ` + strconv.Itoa(mapGridStep) + `° from 180° W to 180° E and from 75° S to
      75° N projected in each region's view (Natural Earth for the world, Lambert azimuthal equal-area
      for the continents), 10 decimals; distance is the angular distance in degrees from the region's
      centre (from 0, 0 for the world); wrapEast and wrapWest are the longitude 190° east and west
      of lon, wrapped into [-180, 180).
  map-rings.tsv
      region, key, rings, kept, x0, y0, x1, y1, x2, y2: for each region and country, its rings and how
      many of them the view keeps (keepRing: a continent view skips a ring that has a point more than
      100° from its centre), and the first ring's first point, the point a third of the way along and
      the one two thirds along, projected in the view.
`
}

// factorsText lists the stand-in text measures, such as "narrow 0.17 0.19".
func factorsText(factors []textFactors) string {
	var out []string
	for _, f := range factors {
		out = append(out, f.Name+" "+num(f.Regular)+" and "+num(f.Bold))
	}
	return strings.Join(out, ", ")
}

// revision is the commit this program was built from, with "-dirty" when
// the tree had changes: from the build info when the build stamped it,
// else from git, else "unknown".
func revision() string {
	if info, ok := debug.ReadBuildInfo(); ok {
		var rev, modified string
		for _, s := range info.Settings {
			switch s.Key {
			case "vcs.revision":
				rev = s.Value
			case "vcs.modified":
				modified = s.Value
			}
		}
		if rev != "" {
			if modified == "true" {
				rev += "-dirty"
			}
			return rev
		}
	}
	rev, err := exec.Command("git", "rev-parse", "HEAD").Output()
	if err != nil {
		return "unknown"
	}
	out := strings.TrimSpace(string(rev))
	// A status git cannot give counts as changes.
	status, err := exec.Command("git", "status", "--porcelain").Output()
	if err != nil || len(bytes.TrimSpace(status)) > 0 {
		out += "-dirty"
	}
	return out
}
