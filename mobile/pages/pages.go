// Package pages draws bujo-helper's generated pages for a mobile app. It
// is meant for gomobile bind, so its exported functions take and return
// only strings, byte slices and errors; everything else travels as JSON.
//
// Every function takes the page kind ID (such as "calendar" or "tasks")
// and its options as a JSON object (empty for the defaults), as the
// desktop app's Pages tab does, for example
//
//	calendar: {"month": 12, "year": 2026, "weekStart": "mon"}
//	tasks:    {"rows": 12, "entries": [{"text": "Call the vet", "done": true}]}
//
// The month and year of a month calendar, habit tracker or moon calendar
// must be given: 0, which on the desktop means the current one, is an
// error here, so the device's clock and time zone never decide what a page
// prints.
//
// settingsJSON holds the settings every kind shares, all optional:
//
//	{"paper": "a5", "cut": "", "title": "", "font": "", "colourIn": false}
//
// paper is one of "a4" (the default), "letter", "a5" and "b5"; title
// replaces the kind's default title; font is a lettering font ID ("" for
// the default). The style is always Cozy.
//
// labelsJSON holds the fixed words pages print, in the UI language; every
// field is optional and a missing or blank one prints English. Field names
// match case-insensitively:
//
//	months       the 12 month names, January first
//	weekdays     the 7 short weekday names, Monday first
//	newMoon, fullMoon
//	mapTitle, mapVisited
//	habitsTitle  with "{month}" where the month name goes
//	quotesTitle, quotesCredit
//	recipeIngredients, recipeSteps, recipeServes, recipeTime, recipeContinued
//	plantLight, plantWater, plantSoil, plantNotes
//	conversions  {title, volume, weight, oven, cupsToGrams, cup, tbsp, tsp,
//	              gasMark, fanOven, ingredients (a list of 10)}
//	snip         the hint at the foot of a page of cut-out cards
//	trim         the hint on the frame of every other page
//	tasksTitle   the task list's default title
//	language     "es" prints Spanish country names, anything else English
//
// Unknown fields in settingsJSON or labelsJSON are errors.
package pages

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"

	"bujo-helper/internal/sheet"
)

// Render returns the PDF of a page in the cozy style.
func Render(kind, settingsJSON, labelsJSON, optionsJSON string) ([]byte, error) {
	s, err := pageSettings(settingsJSON)
	if err != nil {
		return nil, err
	}
	if s.Labels, err = pageLabels(labelsJSON); err != nil {
		return nil, err
	}
	if err := checkDated(kind, optionsJSON); err != nil {
		return nil, err
	}
	s.Style = sheet.StyleCozy
	var buf bytes.Buffer
	if err := sheet.BuildPage(&buf, kind, s, json.RawMessage(optionsJSON)); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// Geometry returns the page's element rects in mm as JSON.
//
// The JSON is {"kind": ..., "page": {"w": ..., "h": ...}, "elements": [...]}
// with each element {"element", "index", "x", "y", "w", "h"}, in mm from
// the top left of the page, and "day" for a calendar cell. The month
// calendar has an "area" (the space below the title band), a "pill" per
// weekday header (index: the column) and a "cell" per grid position, the
// border Cozy draws (index: row × 7 + column; day: its day of the month,
// 0 for a blank cell). The task list has, per row from the top (index),
// its "row", its checkbox "box", its write-on "line" (from x to x + w at
// y, h 0) and its "text" (x: the start of the baseline, y: the baseline,
// w: the width the text may take, h: the font size). Other kinds are an
// error.
func Geometry(kind, settingsJSON, optionsJSON string) (string, error) {
	s, err := pageSettings(settingsJSON)
	if err != nil {
		return "", err
	}
	if err := checkDated(kind, optionsJSON); err != nil {
		return "", err
	}
	page, elements, err := sheet.PageGeometry(kind, s, json.RawMessage(optionsJSON))
	if err != nil {
		return "", err
	}
	out := geometry{Kind: kind, Page: size{W: page.Width, H: page.Height}, Elements: make([]element, len(elements))}
	for i, e := range elements {
		out.Elements[i] = element{Element: e.Element, Index: e.Index, X: e.X, Y: e.Y, W: e.W, H: e.H}
		if e.Element == sheet.ElementCell {
			day := e.Day
			out.Elements[i].Day = &day
		}
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

// geometry is the JSON Geometry returns.
type geometry struct {
	Kind     string    `json:"kind"`
	Page     size      `json:"page"`
	Elements []element `json:"elements"`
}

// size is a page size in mm.
type size struct {
	W float64 `json:"w"`
	H float64 `json:"h"`
}

// element is a page element in the JSON Geometry returns.
type element struct {
	Element string  `json:"element"`
	Index   int     `json:"index"`
	Day     *int    `json:"day,omitempty"` // calendar cells only
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	W       float64 `json:"w"`
	H       float64 `json:"h"`
}

// pageSettings decodes the shared settings from JSON; blank is the
// defaults.
func pageSettings(raw string) (sheet.PageSettings, error) {
	var s sheet.PageSettings
	err := decodeStrict("page settings", raw, &s)
	return s, err
}

// pageLabels decodes the labels from JSON; blank is English.
func pageLabels(raw string) (sheet.PageLabels, error) {
	var l sheet.PageLabels
	err := decodeStrict("page labels", raw, &l)
	return l, err
}

// decodeStrict decodes the JSON object raw into v, which it leaves alone
// when raw is blank. Unknown fields and anything after the object are
// errors naming what.
func decodeStrict(what, raw string, v any) error {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("%s: %w", what, err)
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return fmt.Errorf("%s: unexpected data after the object", what)
	}
	return nil
}

// datedKinds are the kinds whose options hold a month and a year that, at
// 0, mean the current ones.
var datedKinds = map[string]bool{sheet.CalendarKind: true, sheet.HabitsKind: true, sheet.MoonKind: true}

// checkDated reports a month or year of 0 (or left out) in the options of
// a dated kind. Options that do not decode are left for the page kind to
// report.
func checkDated(kind, optionsJSON string) error {
	if !datedKinds[kind] {
		return nil
	}
	var o struct{ Month, Year int }
	if strings.TrimSpace(optionsJSON) != "" {
		if err := json.Unmarshal([]byte(optionsJSON), &o); err != nil {
			return nil
		}
	}
	if o.Month == 0 || o.Year == 0 {
		return fmt.Errorf("%s: give the month and the year; 0 would mean the device's current one", kind)
	}
	return nil
}
