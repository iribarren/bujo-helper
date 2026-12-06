package sheet

import (
	"encoding/json"
	"fmt"
)

// TasksKind is the ID of the task list page kind: rows to tick off, each a
// checkbox and a write-on line, the first ones filled in with tasks, done
// or not.
const TasksKind = "tasks"

// Task list limits.
const (
	DefaultTaskRows = 12
	MaxTaskRows     = 30
)

// Task list drawing settings: lengths in millimetres, font sizes in
// points. A row's checkbox and text sit on its write-on line, near the
// bottom of the row.
const (
	tasksBoxInset   = 1.0              // between a row's left edge and its checkbox
	tasksBoxSize    = ChecklistBoxSize // side of the checkbox
	tasksLineLift   = 2.0              // between a row's bottom and its write-on line
	tasksLineGap    = 3.0              // between the checkbox and the write-on line
	tasksTextGap    = 3.5              // between the checkbox and the task's text
	tasksTextLift   = 1.0              // between the write-on line and the text's baseline
	tasksRightPad   = 1.0              // between the line's end and the row's right edge
	tasksTextSize   = 11.0             // task text, pt
	tasksTickWidth  = 0.5              // the tick of a done task
	tasksTextHeight = tasksTextSize * mmPerPoint
)

// TasksOptions are the options of a task list page.
type TasksOptions struct {
	Rows int `json:"rows"` // 1–MaxTaskRows
	// Entries fill the rows from the top, at most Rows; the rows after
	// them are blank. Texts are normalised as habits are (see
	// normalizeHabit); a blank one leaves its row unwritten.
	Entries []TaskEntry `json:"entries"`
}

// TaskEntry is a task written on a row of a task list, ticked if Done.
type TaskEntry struct {
	Text string `json:"text"`
	Done bool   `json:"done"`
}

var defaultTasks = TasksOptions{Rows: DefaultTaskRows, Entries: []TaskEntry{}}

// decodeTasks decodes task list options, like decodeOptions, with the
// entry texts normalised.
func decodeTasks(raw json.RawMessage) (pageDoc, error) {
	doc, err := decodeOptions(defaultTasks)(raw)
	if err != nil {
		return nil, err
	}
	o := doc.(TasksOptions)
	entries := make([]TaskEntry, len(o.Entries))
	for i, e := range o.Entries {
		entries[i] = TaskEntry{Text: normalizeHabit(e.Text), Done: e.Done}
	}
	o.Entries = entries
	return o, nil
}

func (o TasksOptions) validate() error {
	if o.Rows < 1 || o.Rows > MaxTaskRows {
		return fmt.Errorf("task list: %d rows, want 1 to %d", o.Rows, MaxTaskRows)
	}
	if len(o.Entries) > o.Rows {
		return fmt.Errorf("task list: %d tasks, want at most %d (the rows)", len(o.Entries), o.Rows)
	}
	return nil
}

// pages is always 1: the rows share one page.
func (o TasksOptions) pages() int { return 1 }

// defaultTitle is the task list title of the labels.
func (o TasksOptions) defaultTitle(labels PageLabels) string { return labels.TasksTitle }

// taskRow is a row of a task list as it is drawn: its box, its checkbox,
// its write-on line and where a task's text goes.
type taskRow struct {
	Row, Box Box
	Line     moonRule // from X1 to X2 at Y
	Text     taskText
}

// taskText places a task's text: the left end X of its baseline, the
// baseline, and the width the text may take.
type taskText struct {
	X, Baseline, W float64
}

// tasksLayout lays out rows rows down the space below the title band of
// page (see moonArea), each as tall as the others: the write-on line
// tasksLineLift above the row's bottom, from tasksLineGap right of the
// checkbox to tasksRightPad short of the row's right edge; the checkbox
// tasksBoxInset in from the row's left edge, standing on the line; the
// text's baseline tasksTextLift above the line, from tasksTextGap right of
// the checkbox to the line's end.
func tasksLayout(page Page, rows int) []taskRow {
	area := moonArea(page)
	h := area.H / float64(rows)
	out := make([]taskRow, rows)
	for i := range out {
		r := Box{X: area.X, Y: area.Y + float64(i)*h, W: area.W, H: h}
		lineY := r.Y + r.H - tasksLineLift
		right := r.X + r.W - tasksRightPad
		box := Box{X: r.X + tasksBoxInset, Y: lineY - tasksBoxSize, W: tasksBoxSize, H: tasksBoxSize}
		textX := box.X + box.W + tasksTextGap
		out[i] = taskRow{
			Row:  r,
			Box:  box,
			Line: moonRule{X1: box.X + box.W + tasksLineGap, X2: right, Y: lineY},
			Text: taskText{X: textX, Baseline: lineY - tasksTextLift, W: right - textX},
		}
	}
	return out
}

// draw draws the page: the title centred in its band at the top in the
// lettering l (dressed as the month calendar's in Cozy, see drawCozyPage),
// and the rows below it as tasksLayout lays them out, with the entries
// written on the first ones.
func (o TasksOptions) draw(pdf *pdfDoc, page Page, title string, l lettering, labels PageLabels) error {
	if err := addRegularTextFont(pdf); err != nil {
		return err
	}
	pdf.AddPage()
	if pdf.cozy() {
		if err := drawCozyPage(pdf, page, title, l, cozyLooks[TasksKind]); err != nil {
			return err
		}
	} else {
		drawPageTitle(pdf, page, title, l)
	}
	measure := pdfMeasure(pdf)
	for i, r := range tasksLayout(page, o.Rows) {
		var task TaskEntry
		if i < len(o.Entries) {
			task = o.Entries[i]
		}
		drawTaskRow(pdf, r, task, l.colourIn, measure)
	}
	return pdf.Error()
}

// drawTaskRow draws row r with task on it: the checkbox (see
// drawCheckbox), ticked if the task is done, and in Cozy filled sage
// behind its outline unless colourIn; the write-on line (see writeLines);
// and the text, cut with "…" to the line's end, in ink (muted when done)
// in Cozy and in grey in Classic.
func drawTaskRow(pdf *pdfDoc, r taskRow, task TaskEntry, colourIn bool, measure measureFunc) {
	cozy := pdf.cozy()
	if task.Done && cozy && !colourIn {
		fillRounded(pdf, r.Box, cozyCheckR, sage)
	}
	drawCheckbox(pdf, r.Box)
	if task.Done {
		tick := rgb{checkboxGrey, checkboxGrey, checkboxGrey}
		if cozy {
			tick = toneSage.colours().Ink
		}
		drawTick(pdf, r.Box, tick)
	}
	writeLines(pdf, Line{X1: r.Line.X1, Y1: r.Line.Y, X2: r.Line.X2, Y2: r.Line.Y})
	text := fitText(task.Text, r.Text.W, tasksTextSize, measure)
	if text == "" {
		return
	}
	c := rgb{textGrey, textGrey, textGrey}
	switch {
	case cozy && task.Done:
		c = muted
	case cozy:
		c = ink
	}
	pdf.SetTextColor(c.R, c.G, c.B)
	pdf.SetFont(textFont, "", tasksTextSize)
	pdf.Text(r.Text.X, r.Text.Baseline, text)
}

// fillRounded fills b in c with corners of radius r.
func fillRounded(pdf *pdfDoc, b Box, r float64, c rgb) {
	defer saveGState(pdf).restore(pdf)
	setFill(pdf, c)
	roundedRect(pdf, b, r, "F")
}

// drawTick strokes a tick across the checkbox b in c: two strokes with
// round caps and joins, down from the left and up to the top right.
func drawTick(pdf *pdfDoc, b Box, c rgb) {
	defer saveGState(pdf).restore(pdf)
	setDraw(pdf, c)
	pdf.SetLineWidth(tasksTickWidth)
	pdf.SetLineCapStyle("round")
	pdf.SetLineJoinStyle("round")
	pdf.MoveTo(b.X+0.22*b.W, b.Y+0.52*b.H)
	pdf.LineTo(b.X+0.43*b.W, b.Y+0.72*b.H)
	pdf.LineTo(b.X+0.78*b.W, b.Y+0.30*b.H)
	pdf.DrawPath("D")
}
