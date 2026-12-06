package sheet

import (
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"
	"time"
)

// A month calendar's geometry is its area, a pill per column and a cell per
// grid position with its day, as drawCozy draws them.
func TestCalendarGeometry(t *testing.T) {
	page, got, err := PageGeometry(CalendarKind, PageSettings{Paper: "a5"}, json.RawMessage(`{"month":12,"year":2026}`))
	if err != nil {
		t.Fatal(err)
	}
	if page != A5 {
		t.Errorf("page %v, want A5", page)
	}
	o := CalendarOptions{Month: 12, Year: 2026, WeekStart: CalendarMonday}
	shapes := o.cozyShapes(A5)
	weeks := MonthWeeks(2026, 12, CalendarMonday)
	if len(got) != 1+7+7*len(weeks) {
		t.Fatalf("%d elements, want %d", len(got), 1+7+7*len(weeks))
	}
	if want := boxElement(ElementArea, 0, 0, Box{X: 8, Y: 20, W: 132, H: 182}); got[0] != want {
		t.Errorf("area %+v, want %+v", got[0], want)
	}
	for c := range 7 {
		if want := boxElement(ElementPill, c, 0, shapes.Pills[c]); got[1+c] != want {
			t.Errorf("pill %+v, want %+v", got[1+c], want)
		}
	}
	for r, week := range weeks {
		for c, day := range week {
			i := r*7 + c
			e := got[8+i]
			if e.Element != ElementCell || e.Index != i || e.Day != day || boxElement(ElementCell, i, day, shapes.Cells[i].Box) != e {
				t.Errorf("cell %d: %+v, want day %d in %v", i, e, day, shapes.Cells[i].Box)
			}
		}
	}
	// 1 December 2026 is a Tuesday: the first cell is blank, the second the 1st.
	if got[8].Day != 0 || got[9].Day != 1 {
		t.Errorf("first cells %+v %+v", got[8], got[9])
	}
}

// A task list's geometry is, per row, the row, its checkbox, its line (no
// height) and its text (the font size high), from tasksLayout.
func TestTasksGeometry(t *testing.T) {
	_, got, err := PageGeometry(TasksKind, PageSettings{Paper: "a5"}, json.RawMessage(`{"rows":8}`))
	if err != nil {
		t.Fatal(err)
	}
	rows := tasksLayout(A5, 8)
	if len(got) != 4*len(rows) {
		t.Fatalf("%d elements, want %d", len(got), 4*len(rows))
	}
	for i, r := range rows {
		want := []PageElement{
			boxElement(ElementRow, i, 0, r.Row),
			boxElement(ElementBox, i, 0, r.Box),
			{Element: ElementLine, Index: i, X: r.Line.X1, Y: r.Line.Y, W: r.Line.X2 - r.Line.X1},
			{Element: ElementText, Index: i, X: r.Text.X, Y: r.Text.Baseline, W: r.Text.W, H: 11 * 25.4 / 72},
		}
		if !reflect.DeepEqual(got[4*i:4*i+4], want) {
			t.Errorf("row %d: %+v, want %+v", i, got[4*i:4*i+4], want)
		}
	}
	if math.Abs(got[3].H-3.880556) > 1e-6 {
		t.Errorf("text height %v mm, want 11 pt", got[3].H)
	}
}

// Kinds without a geometry, unknown kinds and bad options are errors; a
// calendar month of 0 is the current one.
func TestPageGeometryErrors(t *testing.T) {
	tests := []struct {
		kind, options, wantErr string
	}{
		{DotGridKind, "", "no geometry"},
		{"starmap", "", `"starmap"`},
		{TasksKind, `{"rows":0}`, "rows"},
		{CalendarKind, `{"month":13}`, "13"},
	}
	for _, tt := range tests {
		if _, _, err := PageGeometry(tt.kind, PageSettings{}, json.RawMessage(tt.options)); err == nil || !strings.Contains(err.Error(), tt.wantErr) {
			t.Errorf("%s %s: err %v, want one containing %q", tt.kind, tt.options, err, tt.wantErr)
		}
	}
	if _, _, err := PageGeometry(TasksKind, PageSettings{Paper: "a3"}, nil); err == nil {
		t.Error("unknown paper accepted")
	}
	fixCalendarClock(t, time.Date(2027, 2, 10, 12, 0, 0, 0, time.UTC))
	_, got, err := PageGeometry(CalendarKind, PageSettings{}, nil)
	if err != nil || len(got) != 1+7+4*7 {
		t.Errorf("current month (February 2027, 4 weeks): %d elements, %v", len(got), err)
	}
}

func TestMonthWeeksAndWeekdays(t *testing.T) {
	if w := MonthWeeks(2027, 2, CalendarMonday); len(w) != 4 || w[0][0] != 1 || w[3][6] != 28 {
		t.Errorf("February 2027 from Monday: %v", w)
	}
	if w := MonthWeeks(2026, 3, CalendarMonday); len(w) != 6 || w[0][6] != 1 {
		t.Errorf("March 2026 from Monday: %v", w)
	}
	if w := MonthWeeks(2026, 12, CalendarSunday); len(w) != 5 || w[0][2] != 1 {
		t.Errorf("December 2026 from Sunday: %v", w)
	}
	if got := strings.Join(Weekdays(PageLabels{}, CalendarSunday), ","); got != "Sun,Mon,Tue,Wed,Thu,Fri,Sat" {
		t.Errorf("weekdays from Sunday %s", got)
	}
	if got := strings.Join(Weekdays(spanishPageLabels, CalendarMonday), ","); got != "Lun,Mar,Mié,Jue,Vie,Sáb,Dom" {
		t.Errorf("Spanish weekdays %s", got)
	}
}
