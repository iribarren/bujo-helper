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
	for _, name := range []string{"moon-events.tsv", "moon-days.tsv"} {
		if !strings.Contains(readme, name) {
			t.Errorf("README.txt does not describe %s", name)
		}
	}
}
