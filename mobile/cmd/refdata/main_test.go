package main

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// run writes the four PDFs, the TSVs with their headers and a line per
// month, week start, element, moon or day, and a README naming the commit.
func TestRun(t *testing.T) {
	dir := t.TempDir()
	if err := run(dir, "abc1234"); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"calendar-2026-12-en.pdf", "calendar-2026-12-es.pdf", "tasks-en.pdf", "tasks-es.pdf"} {
		pdf, err := os.ReadFile(filepath.Join(dir, "ref", name))
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
			t.Errorf("%s is not a PDF", name)
		}
	}
	lines := func(name string) []string {
		t.Helper()
		raw, err := os.ReadFile(filepath.Join(dir, "testdata", name))
		if err != nil {
			t.Fatal(err)
		}
		return strings.Split(strings.TrimSuffix(string(raw), "\n"), "\n")
	}

	weeks := lines("calendar-weeks.tsv")
	if weeks[0] != "year\tmonth\tweekstart\tweeks" || len(weeks) != 1+(lastYear-firstYear+1)*12*2 {
		t.Errorf("calendar-weeks.tsv: header %q, %d lines", weeks[0], len(weeks))
	}
	// February 2027 from Monday: four full weeks.
	if want := "2027\t2\tmon\t1,2,3,4,5,6,7;8,9,10,11,12,13,14;15,16,17,18,19,20,21;22,23,24,25,26,27,28"; !slices.Contains(weeks, want) {
		t.Errorf("calendar-weeks.tsv has no line %q", want)
	}
	if want := "2026\t12\tsun\t0,0,1,2,3,4,5;6,7,8,9,10,11,12;13,14,15,16,17,18,19;20,21,22,23,24,25,26;27,28,29,30,31,0,0"; !slices.Contains(weeks, want) {
		t.Errorf("calendar-weeks.tsv has no line %q", want)
	}

	if got, want := strings.Join(lines("weekdays.tsv"), "\n"), "weekstart\tnames\nmon\tMon,Tue,Wed,Thu,Fri,Sat,Sun\nsun\tSun,Mon,Tue,Wed,Thu,Fri,Sat"; got != want {
		t.Errorf("weekdays.tsv:\n%s\nwant\n%s", got, want)
	}

	calendar := lines("calendar-a5-geometry.tsv")
	// Each case: the area, 7 pills and 7 cells a week.
	if calendar[0] != strings.TrimSuffix(geometryHeader, "\n") || len(calendar) != 1+(8+28)+(8+35)+(8+42)+(8+35) {
		t.Errorf("calendar-a5-geometry.tsv: header %q, %d lines", calendar[0], len(calendar))
	}
	if want := "2026-12-mon\tarea\t0\t0\t8.0000\t20.0000\t132.0000\t182.0000"; !slices.Contains(calendar, want) {
		t.Errorf("calendar-a5-geometry.tsv has no line %q", want)
	}
	tasks := lines("tasks-a5-geometry.tsv")
	if tasks[0] != strings.TrimSuffix(geometryHeader, "\n") || len(tasks) != 1+4*12+4*8 {
		t.Errorf("tasks-a5-geometry.tsv: header %q, %d lines", tasks[0], len(tasks))
	}
	// The first row's checkbox: 1 mm in, standing 2 mm above the row's bottom.
	if want := "rows12\tbox\t0\t0\t9.0000\t28.1667\t5.0000\t5.0000"; !slices.Contains(tasks, want) {
		t.Errorf("tasks-a5-geometry.tsv has no line %q", want)
	}

	// Moon events: about 24.7 a year for 201 years, from the new moon before 1900, in order, the 2000-01-06
	// new moon (k = 0) among them. The digits depend on the platform's floating point, so only their start is checked.
	events := lines("moon-events.tsv")
	if events[0] != "k\tevent\tjde\tunix" || !strings.HasPrefix(events[1], "-1237.0\tnew\t") {
		t.Errorf("moon-events.tsv: header %q, first line %q", events[0], events[1])
	}
	if n := len(events) - 1; n < 4900 || n > 5050 {
		t.Errorf("moon-events.tsv: %d events", n)
	}
	if !slices.ContainsFunc(events, func(line string) bool { return strings.HasPrefix(line, "0.0\tnew\t2451550.26") }) {
		t.Errorf("moon-events.tsv has no new moon of k = 0 at JDE 2451550.26")
	}
	// Moon days: every day of 2024-2030 in each zone. The new moon of 9 February 2024 at 22:59 UTC is on the
	// 9th in UTC and on the 10th in Auckland.
	days := lines("moon-days.tsv")
	if days[0] != "zone\tyear\tmonth\tday\tphase\tevent" || len(days) != 1+2*2557 {
		t.Errorf("moon-days.tsv: header %q, %d lines", days[0], len(days))
	}
	eventOn := func(zone string, day int) string {
		prefix := fmt.Sprintf("%s\t2024\t2\t%d\t", zone, day)
		for _, line := range days {
			if strings.HasPrefix(line, prefix) {
				return line[strings.LastIndex(line, "\t")+1:]
			}
		}
		return "missing"
	}
	if got := [4]string{eventOn("UTC", 9), eventOn("UTC", 10), eventOn("Pacific/Auckland", 9), eventOn("Pacific/Auckland", 10)}; got != [4]string{"new", "none", "none", "new"} {
		t.Errorf("new moon of February 2024 on 9th and 10th in UTC and in Auckland: %v", got)
	}

	readme := strings.Join(lines("README.txt"), "\n")
	if !strings.Contains(readme, "commit abc1234") || !strings.Contains(readme, "go run ./mobile/cmd/refdata -out DIR") {
		t.Errorf("README.txt does not say how it was made:\n%s", readme)
	}
	for _, name := range []string{
		"moon-events.tsv", "moon-days.tsv", "dot-grid.tsv", "conversions-layout.tsv", "plant-field-lines.tsv",
		"habits-layout.tsv", "habits-elements.tsv", "map-countries.tsv", "map-views.tsv", "map-grid.tsv", "map-rings.tsv",
	} {
		if !strings.Contains(readme, name) {
			t.Errorf("README.txt does not describe %s", name)
		}
	}
}

// layoutLines reads a TSV that run wrote, without its header: the header
// must be the one named.
func layoutLines(t *testing.T, dir, name, header string) []string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(dir, "testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSuffix(string(raw), "\n"), "\n")
	if lines[0] != header {
		t.Fatalf("%s: header %q, want %q", name, lines[0], header)
	}
	return lines[1:]
}

// The layout TSVs hold a line for each case and element, and the lines
// that show the stand-in measures and the papers do their work.
func TestRunLayoutData(t *testing.T) {
	dir := t.TempDir()
	if err := run(dir, "abc1234"); err != nil {
		t.Fatal(err)
	}

	// Three spacings on four papers. A5 is 132 mm across inside the margins and 182 mm down below the title
	// band: 26 pitches of 5 mm and 36 down, so 27 dots by 37, centred by 1 mm each way.
	dots := layoutLines(t, dir, "dot-grid.tsv", "paper\tspacing\tcolumns\trows\tx\ty\tpitch")
	if len(dots) != 4*3 || !slices.Contains(dots, "a5\t5\t27\t37\t9\t21\t5") {
		t.Errorf("dot-grid.tsv: %d lines, or no A5 at 5 mm: %q", len(dots), dots)
	}

	// Four headings, four tables, a fill for the oven and the cups tables, and the rules and texts between rows,
	// for each of 4 papers and 3 measures.
	conversions := layoutLines(t, dir, "conversions-layout.tsv", "case\telement\tindex\tx\ty\tw\th\tpt\tcentred\ttext")
	count := map[string]int{}
	for _, line := range conversions {
		f := strings.Split(line, "\t")
		count[f[1]]++
		count[f[0]+" "+f[1]]++
		if f[1] == "text" && f[9] != strings.TrimSpace(f[9]) {
			t.Errorf("conversions-layout.tsv: text %q has spaces at an end", f[9])
		}
	}
	for element, want := range map[string]int{"heading": 4, "table": 4, "fill": 2} {
		if count[element] != 12*want {
			t.Errorf("conversions-layout.tsv: %d %s lines, want %d", count[element], element, 12*want)
		}
	}
	// The rules between rows: 8, 4, 9 and 10; the texts: 18 and 10 in the first two tables, 30 and the caption in
	// the oven table, and the cups table's "1 cup" header and its 20 cells.
	if count["a5-narrow rule"] != 31 || count["a5-narrow text"] != 80 || count["a5-huge text"] != 80 {
		t.Errorf("conversions-layout.tsv: A5 rules %d and texts %d, want 31 and 80", count["a5-narrow rule"], count["a5-narrow text"])
	}
	hasText := func(prefix, want string) bool {
		return slices.ContainsFunc(conversions, func(l string) bool { return strings.HasPrefix(l, prefix) && strings.HasSuffix(l, want) })
	}
	if !hasText("a5-narrow\ttext", "\t12\t0\t1 cup") && !hasText("a5-narrow\ttext", "\t12\t1\t1 cup") {
		t.Errorf("conversions-layout.tsv: no 1 cup text at 12 pt on A5 with the narrow measure")
	}
	if !slices.ContainsFunc(conversions, func(l string) bool { return strings.HasPrefix(l, "a5-huge\t") && strings.Contains(l, "…") }) {
		t.Errorf("conversions-layout.tsv: the huge measure cuts no text on A5")
	}

	plants := layoutLines(t, dir, "plant-field-lines.tsv", "lines\tlight\twater\tsoil\tnotes")
	if len(plants) != plantFieldLinesMax+1 || plants[7] != "7\t1\t1\t1\t4" || plants[8] != "8\t2\t2\t2\t2" || plants[30] != "30\t2\t2\t2\t24" {
		t.Errorf("plant-field-lines.tsv: %d lines, 7: %q, 8: %q, 30: %q", len(plants), plants[7], plants[8], plants[30])
	}

	// 4 papers, 4 month lengths, 4 lists of habits.
	habits := layoutLines(t, dir, "habits-layout.tsv", "case\tpaper\tyear\tmonth\thabits\tdays\tnameW\tbox\trowH\theaderH\tdaySize\tperPage")
	if len(habits) != 4*4*4 {
		t.Errorf("habits-layout.tsv: %d lines", len(habits))
	}
	// A5 with no habits in a 28-day month: the name column takes 30% of the width, the boxes the rest.
	if !slices.ContainsFunc(habits, func(l string) bool { return strings.HasPrefix(l, "a5-2027-02-none\ta5\t2027\t2\t\t28\t39.5999") }) {
		t.Errorf("habits-layout.tsv: no A5 line for February 2027 with no habits")
	}
	elements := layoutLines(t, dir, "habits-elements.tsv", "case\telement\trow\tday\tx\ty\tw\th\tpt\ttext")
	// Two months, 4 papers, 4 lists: the day numbers, a name or a line a row, 4 boxes.
	cases := map[string]bool{}
	for _, line := range elements {
		cases[line[:strings.Index(line, "\t")]] = true
	}
	if len(cases) != 2*4*4 {
		t.Errorf("habits-elements.tsv: %d cases, want %d", len(cases), 2*4*4)
	}
	if !slices.ContainsFunc(elements, func(l string) bool {
		return strings.HasPrefix(l, "a5-2026-12-mixed\tname\t6\t") && strings.Contains(l, "…")
	}) {
		t.Errorf("habits-elements.tsv: no cut name in the mixed list on A5")
	}
}

// The map TSVs hold the 241 countries with different keys, the 7 regions
// and the grid and the rings in each.
func TestRunMapData(t *testing.T) {
	dir := t.TempDir()
	if err := run(dir, "abc1234"); err != nil {
		t.Fatal(err)
	}
	header := "key\tiso2\tiso3\tcontinent\tnameEN\tnameES\tnames\trings\tpoints\tminLon\tminLat\tmaxLon\tmaxLat"
	countries := layoutLines(t, dir, "map-countries.tsv", header)
	if len(countries) != 241 {
		t.Errorf("map-countries.tsv: %d countries, want 241", len(countries))
	}
	keys := map[string]bool{}
	rings, points := 0, 0
	for _, line := range countries {
		f := strings.Split(line, "\t")
		keys[f[0]] = true
		var r, p int
		fmt.Sscan(f[7], &r)
		fmt.Sscan(f[8], &p)
		rings, points = rings+r, points+p
	}
	if len(keys) != 241 || !keys["FRA"] || !keys["Kosovo"] || !keys["Somaliland"] || keys[""] {
		t.Errorf("map-countries.tsv: %d keys, FRA %v, Kosovo %v, Somaliland %v", len(keys), keys["FRA"], keys["Kosovo"], keys["Somaliland"])
	}
	if rings != 1502 || points != 48917 {
		t.Errorf("map-countries.tsv: %d rings and %d points, want 1502 and 48917", rings, points)
	}

	views := layoutLines(t, dir, "map-views.tsv", "region\tcentreLon\tcentreLat\tminLon\tmaxLon\tminLat\tmaxLat\tminX\tminY\tmaxX\tmaxY\tboundary\toutline\tthirdLon\tthirdLat")
	if len(views) != 7 || !strings.HasPrefix(views[0], "world\t0\t0\t-180\t180\t-58\t84\t-2.7353847") {
		t.Errorf("map-views.tsv: %d regions, first %q", len(views), views[0])
	}
	grid := layoutLines(t, dir, "map-grid.tsv", "region\tlon\tlat\tx\ty\tdistance\twrapEast\twrapWest")
	if len(grid) != 7*11*25 {
		t.Errorf("map-grid.tsv: %d points, want %d", len(grid), 7*11*25)
	}
	ringsTSV := layoutLines(t, dir, "map-rings.tsv", "region\tkey\trings\tkept\tx0\ty0\tx1\ty1\tx2\ty2")
	if len(ringsTSV) != 7*241 {
		t.Errorf("map-rings.tsv: %d lines, want %d", len(ringsTSV), 7*241)
	}
	// The world view keeps every ring.
	for _, line := range ringsTSV {
		f := strings.Split(line, "\t")
		if f[0] == "world" && f[2] != f[3] {
			t.Errorf("map-rings.tsv: the world keeps %s of %s rings of %s", f[3], f[2], f[1])
		}
	}
}
