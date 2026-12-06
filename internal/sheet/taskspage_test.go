package sheet

import (
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

func TestTasksRegistryEntry(t *testing.T) {
	k, err := PageKindByID(TasksKind)
	if err != nil {
		t.Fatal(err)
	}
	if k.Label != "Task list" || k.FileTag != "tasks" || !k.UsesTitle || k.UsesCut {
		t.Errorf("tasks kind %+v", k)
	}
	raw, _ := json.Marshal(k.Defaults)
	if string(raw) != `{"rows":12,"entries":[]}` {
		t.Errorf("defaults %s", raw)
	}
	if last := PageKinds[len(PageKinds)-1]; last.ID != TasksKind {
		t.Errorf("tasks kind not last")
	}
	if n, err := PageCount(TasksKind, PageSettings{}, nil); n != 1 || err != nil {
		t.Errorf("PageCount = %d, %v, want 1", n, err)
	}
}

func TestDecodeTasksOptions(t *testing.T) {
	kind, err := PageKindByID(TasksKind)
	if err != nil {
		t.Fatal(err)
	}
	thirty := "[" + strings.TrimSuffix(strings.Repeat(`{"text":"x"},`, 30), ",") + "]"
	tests := []struct {
		name    string
		raw     string
		want    TasksOptions
		wantErr string // part of the error; "" for none
	}{
		{"no options: 12 blank rows", "", TasksOptions{Rows: 12, Entries: []TaskEntry{}}, ""},
		{"null", "null", TasksOptions{Rows: 12, Entries: []TaskEntry{}}, ""},
		{"empty object", "{}", TasksOptions{Rows: 12, Entries: []TaskEntry{}}, ""},
		{"null entries", `{"entries":null}`, TasksOptions{Rows: 12, Entries: []TaskEntry{}}, ""},
		{"explicit", `{"rows":3,"entries":[{"text":"Call the vet","done":true},{"text":"Pack"}]}`,
			TasksOptions{Rows: 3, Entries: []TaskEntry{{"Call the vet", true}, {"Pack", false}}}, ""},
		{"texts normalised, blank kept", `{"rows":2,"entries":[{"text":"  Water\tthe\nplants "},{"text":" \t"}]}`,
			TasksOptions{Rows: 2, Entries: []TaskEntry{{"Water the plants", false}, {"", false}}}, ""},
		{"one row", `{"rows":1}`, TasksOptions{Rows: 1, Entries: []TaskEntry{}}, ""},
		{"thirty full rows", `{"rows":30,"entries":` + thirty + `}`, TasksOptions{}, ""},
		{"no rows", `{"rows":0}`, TasksOptions{}, "0 rows"},
		{"too many rows", `{"rows":31}`, TasksOptions{}, "31 rows"},
		{"more tasks than rows", `{"rows":1,"entries":[{"text":"a"},{"text":"b"}]}`, TasksOptions{}, "2 tasks"},
		{"too many tasks for the default rows", `{"entries":` + thirty + `}`, TasksOptions{}, "30 tasks"},
		{"unknown field", `{"rows":2,"columns":2}`, TasksOptions{}, `"columns"`},
		{"unknown entry field", `{"entries":[{"text":"a","due":"today"}]}`, TasksOptions{}, `"due"`},
		{"rows as a string", `{"rows":"2"}`, TasksOptions{}, "rows"},
		{"trailing data", `{} {}`, TasksOptions{}, "options"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			doc, err := kind.decode(json.RawMessage(tt.raw))
			if tt.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("err = %v, want one containing %q", err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if tt.want.Rows == 0 {
				return // only checked that it decodes
			}
			if got, ok := doc.(TasksOptions); !ok || !reflect.DeepEqual(got, tt.want) {
				t.Errorf("decoded %#v, want %#v", doc, tt.want)
			}
		})
	}
}

// The layout follows the design on A5 with 12 rows, in mm: rows split the
// space below the title band, the line 2 above the row's bottom from 3
// right of the checkbox to 1 short of the row's end, the 5 mm checkbox 1
// in, standing on the line, and the text 3.5 right of the checkbox, its
// baseline 1 above the line.
func TestTasksLayoutOnA5(t *testing.T) {
	rows := tasksLayout(A5, 12)
	if len(rows) != 12 {
		t.Fatalf("%d rows, want 12", len(rows))
	}
	h := (210.0 - 28) / 12
	near := func(what string, got, want float64) {
		t.Helper()
		if math.Abs(got-want) > 1e-9 {
			t.Errorf("%s = %v, want %v", what, got, want)
		}
	}
	for i, r := range rows {
		top := 20 + float64(i)*h
		bottom := top + h
		near(fmt.Sprintf("row %d x", i), r.Row.X, 8)
		near(fmt.Sprintf("row %d y", i), r.Row.Y, top)
		near(fmt.Sprintf("row %d w", i), r.Row.W, 132)
		near(fmt.Sprintf("row %d h", i), r.Row.H, h)
		near(fmt.Sprintf("box %d x", i), r.Box.X, 9)
		near(fmt.Sprintf("box %d y", i), r.Box.Y, bottom-7)
		near(fmt.Sprintf("box %d w", i), r.Box.W, 5)
		near(fmt.Sprintf("box %d h", i), r.Box.H, 5)
		near(fmt.Sprintf("line %d x1", i), r.Line.X1, 17)
		near(fmt.Sprintf("line %d x2", i), r.Line.X2, 139)
		near(fmt.Sprintf("line %d y", i), r.Line.Y, bottom-2)
		near(fmt.Sprintf("text %d x", i), r.Text.X, 17.5)
		near(fmt.Sprintf("text %d baseline", i), r.Text.Baseline, bottom-3)
		near(fmt.Sprintf("text %d w", i), r.Text.W, 121.5)
	}
}

// On every paper and row count the rows tile the space below the title
// band, top to bottom, and each row's line and text stay inside its row's
// width.
func TestTasksLayoutEveryPaper(t *testing.T) {
	const eps = 1e-9
	for _, p := range Papers {
		area := moonArea(p.Page)
		for n := 1; n <= MaxTaskRows; n++ {
			rows := tasksLayout(p.Page, n)
			if len(rows) != n {
				t.Fatalf("%s/%d: %d rows", p.ID, n, len(rows))
			}
			y := area.Y
			for i, r := range rows {
				if math.Abs(r.Row.Y-y) > eps || r.Row.X != area.X || r.Row.W != area.W {
					t.Errorf("%s/%d: row %d at %v, want it at y %v", p.ID, n, i, r.Row, y)
				}
				y += r.Row.H
				if r.Line.X1 <= r.Box.X+r.Box.W || r.Line.X2 > r.Row.X+r.Row.W || r.Text.X+r.Text.W > r.Row.X+r.Row.W {
					t.Errorf("%s/%d: row %d line %v or text %v leaves the row %v", p.ID, n, i, r.Line, r.Text, r.Row)
				}
			}
			if math.Abs(y-(area.Y+area.H)) > 1e-6 {
				t.Errorf("%s/%d: rows end at %v, want %v", p.ID, n, y, area.Y+area.H)
			}
		}
	}
}

// The task list's default title is the labels' one, "Checklist" in
// English, and a set title replaces it.
func TestBuildTasksTitle(t *testing.T) {
	if got := (TasksOptions{}).defaultTitle(PageLabels{}.resolved()); got != "Checklist" {
		t.Errorf("English title %q", got)
	}
	if got := (TasksOptions{}).defaultTitle(spanishPageLabels.resolved()); got != "Lista" {
		t.Errorf("Spanish title %q", got)
	}
	for _, style := range []string{StyleClassic, StyleCozy} {
		none := pageStreams(renderPage(t, TasksKind, PageSettings{Style: style}, ""))
		explicit := pageStreams(renderPage(t, TasksKind, PageSettings{Style: style, Title: "Checklist"}, ""))
		other := pageStreams(renderPage(t, TasksKind, PageSettings{Style: style, Title: "Trip"}, ""))
		if none != explicit || none == other {
			t.Errorf("%q: the default title is not \"Checklist\", or a set one does not replace it", style)
		}
	}
}

// taskFixture is a task list of 4 rows on A5: two done tasks, one to do
// and a blank row.
const taskFixture = `{"rows":4,"entries":[{"text":"Water the plants","done":true},{"text":"Pack the charger"},{"text":"Call the vet","done":true}]}`

// textsAt returns the texts of stream as written at x, baseline (mm) on
// page, in the order drawn.
func textsAt(stream string, page Page, x, baseline float64) []string {
	var out []string
	wantX := fmt.Sprintf("%.2f", x*ptPerMM)
	wantY := fmt.Sprintf("%.2f", (page.Height-baseline)*ptPerMM)
	for _, tx := range pageTexts(stream) {
		if tx.X == wantX && tx.Y == wantY {
			out = append(out, tx.Text)
		}
	}
	return out
}

// Cozy draws each row where tasksLayout puts it: a sage rounded checkbox,
// filled sage and ticked when done, a dotted line, and the task's text on
// it in ink, or muted when done.
func TestBuildTasksCozy(t *testing.T) {
	stream := pageStreams(renderPage(t, TasksKind, PageSettings{Paper: "a5", Style: StyleCozy}, taskFixture))
	pts := pagePoints(stream, A5)
	rows := tasksLayout(A5, 4)
	for i, r := range rows {
		if !hasPointNear(pts, r.Box.X+cozyCheckR, r.Box.Y) {
			t.Errorf("row %d: no checkbox at %v", i, r.Box)
		}
		if !hasPointNear(pts, r.Line.X1, r.Line.Y) || !hasPointNear(pts, r.Line.X2, r.Line.Y) {
			t.Errorf("row %d: no line at %+v", i, r.Line)
		}
	}
	for i, want := range []string{"Water the plants", "Pack the charger", "Call the vet"} {
		if got := textsAt(stream, A5, rows[i].Text.X, rows[i].Text.Baseline); len(got) != 1 || got[0] != want {
			t.Errorf("row %d: texts %q, want %q", i, got, want)
		}
	}
	if got := textsAt(stream, A5, rows[3].Text.X, rows[3].Text.Baseline); len(got) != 0 {
		t.Errorf("blank row has texts %q", got)
	}
	// The done boxes are filled (besides the title's sage tape), and
	// ticked through the design's points.
	blank := pageStreams(renderPage(t, TasksKind, PageSettings{Paper: "a5", Style: StyleCozy}, `{"rows":4}`))
	if n := strings.Count(stream, rgbOp(sage, "rg")) - strings.Count(blank, rgbOp(sage, "rg")); n != 2 {
		t.Errorf("%d sage fills, want 2", n)
	}
	for _, i := range []int{0, 2} {
		b := rows[i].Box
		if !hasPointNear(pts, b.X+0.22*b.W, b.Y+0.52*b.H) || !hasPointNear(pts, b.X+0.43*b.W, b.Y+0.72*b.H) || !hasPointNear(pts, b.X+0.78*b.W, b.Y+0.30*b.H) {
			t.Errorf("row %d: no tick", i)
		}
	}
	if n := strings.Count(stream, rgbOp(toneSage.colours().Ink, "RG")); n != 2 {
		t.Errorf("%d ticks, want 2", n)
	}
	if n := strings.Count(stream, fmt.Sprintf("[0.00 %.2f] 0.00 d", cozyDotPitch*ptPerMM)); n != 4 {
		t.Errorf("%d dotted lines, want 4", n)
	}
	for _, c := range []struct {
		text string
		col  rgb
	}{{"Water the plants", muted}, {"Pack the charger", ink}} {
		if !strings.Contains(stream, rgbOp(c.col, "rg")+" BT") {
			t.Errorf("no text in %v (%q)", c.col, c.text)
		}
	}
	// In Colour-in the done boxes are not filled.
	colourIn := pageStreams(renderPage(t, TasksKind, PageSettings{Paper: "a5", Style: StyleCozy, ColourIn: true}, taskFixture))
	blankColourIn := pageStreams(renderPage(t, TasksKind, PageSettings{Paper: "a5", Style: StyleCozy, ColourIn: true}, `{"rows":4}`))
	if strings.Count(colourIn, rgbOp(sage, "rg")) != strings.Count(blankColourIn, rgbOp(sage, "rg")) {
		t.Error("colour-in fills the done boxes")
	}
}

// Classic draws grey square checkboxes, solid grey lines, grey ticks and
// texts, and fills nothing.
func TestBuildTasksClassic(t *testing.T) {
	stream := pageStreams(renderPage(t, TasksKind, PageSettings{Paper: "a5"}, taskFixture))
	if n := strings.Count(stream, " re S"); n != 4 {
		t.Errorf("%d stroked squares, want 4", n)
	}
	if fills := len(paintOps.FindAllString(stream, -1)); fills != 0 {
		t.Errorf("%d fills, want none", fills)
	}
	if regexp.MustCompile(`\[[0-9.][^\]]*\] [0-9.]+ d`).MatchString(stream) {
		t.Error("classic lines are dashed")
	}
	if n := strings.Count(stream, fmt.Sprintf("%.2f w", ruleWidth*ptPerMM)); n == 0 {
		t.Error("no line in the writing line width")
	}
	rows := tasksLayout(A5, 4)
	if got := textsAt(stream, A5, rows[1].Text.X, rows[1].Text.Baseline); len(got) != 1 || got[0] != "Pack the charger" {
		t.Errorf("row 1 texts %q", got)
	}
}

// A task too long for its row is cut with "…" to fit the line.
func TestBuildTasksCutsLongTexts(t *testing.T) {
	long := strings.Repeat("A task far too long for its row ", 6)
	opts := fmt.Sprintf(`{"rows":2,"entries":[{"text":%q}]}`, long)
	stream := pageStreams(renderPage(t, TasksKind, PageSettings{Paper: "a5", Style: StyleCozy}, opts))
	r := tasksLayout(A5, 2)[0]
	got := textsAt(stream, A5, r.Text.X, r.Text.Baseline)
	if len(got) != 1 || !strings.HasSuffix(got[0], "…") || len(got[0]) >= len(long) {
		t.Fatalf("texts %q, want the task cut with an ellipsis", got)
	}
	pdf := newPDF(A5)
	if err := addRegularTextFont(pdf); err != nil {
		t.Fatal(err)
	}
	if w := pdfMeasure(pdf)(got[0], false, tasksTextSize); w > r.Text.W {
		t.Errorf("cut text is %.2f mm wide, room for %.2f", w, r.Text.W)
	}
}
