package pages

import (
	"bytes"
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"bujo-helper/internal/sheet"
)

const (
	december = `{"month":12,"year":2026,"weekStart":"mon"}`
	tasks    = `{"rows":12,"entries":[{"text":"Water the plants","done":true},{"text":"Pack the charger"}]}`
)

// Render returns a whole PDF of the page in the Cozy style: its trim hint
// embeds the handwriting font, which Classic never does.
func TestRender(t *testing.T) {
	tests := []struct {
		name, kind, settings, labels, options string
	}{
		{"calendar", sheet.CalendarKind, `{"paper":"a5"}`, "", december},
		{"calendar in Spanish", sheet.CalendarKind, `{"paper":"a5"}`, `{"months":["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"],"weekdays":["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"],"trim":"recorta","language":"es"}`, december},
		{"tasks", sheet.TasksKind, `{"paper":"a5","title":"Trip"}`, `{"tasksTitle":"Lista"}`, tasks},
		{"tasks, default settings and options", sheet.TasksKind, "", "", ""},
		{"dot grid", sheet.DotGridKind, `{"colourIn":true,"font":"pacifico"}`, "", `{}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := Render(tt.kind, tt.settings, tt.labels, tt.options)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.HasPrefix(out, []byte("%PDF-")) || !bytes.HasSuffix(bytes.TrimSpace(out), []byte("%%EOF")) {
				t.Fatalf("not a whole PDF: %q…", out[:min(len(out), 16)])
			}
			if !bytes.Contains(out, []byte("/BaseFont /utf8patrick-hand")) {
				t.Error("not drawn in the Cozy style: no trim hint font")
			}
		})
	}
}

func TestRenderErrors(t *testing.T) {
	tests := []struct {
		name, kind, settings, labels, options, wantErr string
	}{
		{"unknown kind", "starmap", "", "", "", `"starmap"`},
		{"settings not JSON", sheet.TasksKind, `{paper}`, "", "", "page settings"},
		{"unknown setting", sheet.TasksKind, `{"style":"classic"}`, "", "", `"style"`},
		{"settings carry labels", sheet.TasksKind, `{"labels":{}}`, "", "", `"labels"`},
		{"trailing settings", sheet.TasksKind, `{} {}`, "", "", "page settings"},
		{"unknown paper", sheet.TasksKind, `{"paper":"a3"}`, "", "", `"a3"`},
		{"labels not JSON", sheet.TasksKind, "", `[`, "", "page labels"},
		{"unknown label", sheet.TasksKind, "", `{"taskTitle":"x"}`, "", `"taskTitle"`},
		{"calendar without options", sheet.CalendarKind, "", "", "", "month and the year"},
		{"calendar this month", sheet.CalendarKind, "", "", `{"month":0,"year":2026}`, "month and the year"},
		{"calendar this year", sheet.CalendarKind, "", "", `{"month":12}`, "month and the year"},
		{"habits this month", sheet.HabitsKind, "", "", `{"year":2026}`, "month and the year"},
		{"moon this month", sheet.MoonKind, "", "", `{}`, "month and the year"},
		{"calendar month out of range", sheet.CalendarKind, "", "", `{"month":13,"year":2026}`, "13"},
		{"calendar month as a string", sheet.CalendarKind, "", "", `{"month":"12","year":2026}`, "month"},
		{"tasks out of range", sheet.TasksKind, "", "", `{"rows":31}`, "31 rows"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := Render(tt.kind, tt.settings, tt.labels, tt.options)
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("err = %v, want one containing %q", err, tt.wantErr)
			}
			if out != nil {
				t.Errorf("%d bytes with the error", len(out))
			}
		})
	}
}

// Labels decode into the page labels by field name, in any case.
func TestPageLabels(t *testing.T) {
	got, err := pageLabels(`{"tasksTitle":"Lista","Trim":"recorta","NEWMOON":"Nueva","conversions":{"cupsToGrams":"Tazas a gramos"},"weekdays":["L","M","X","J","V","S","D"]}`)
	if err != nil {
		t.Fatal(err)
	}
	want := sheet.PageLabels{TasksTitle: "Lista", Trim: "recorta", NewMoon: "Nueva", Weekdays: []string{"L", "M", "X", "J", "V", "S", "D"}}
	want.Conversions.CupsToGrams = "Tazas a gramos"
	if !reflect.DeepEqual(got, want) {
		t.Errorf("labels %+v, want %+v", got, want)
	}
	if got, err := pageLabels("  "); err != nil || !reflect.DeepEqual(got, sheet.PageLabels{}) {
		t.Errorf("blank labels %+v, %v", got, err)
	}
}

// Geometry returns the page size and the elements of the internal
// geometry, a day on calendar cells only.
func TestGeometry(t *testing.T) {
	for _, tt := range []struct{ kind, options string }{{sheet.CalendarKind, december}, {sheet.TasksKind, tasks}, {sheet.TasksKind, `{"rows":8}`}} {
		t.Run(tt.kind+tt.options, func(t *testing.T) {
			raw, err := Geometry(tt.kind, `{"paper":"a5"}`, tt.options)
			if err != nil {
				t.Fatal(err)
			}
			var got struct {
				Kind     string
				Page     struct{ W, H float64 }
				Elements []map[string]any
			}
			if err := json.Unmarshal([]byte(raw), &got); err != nil {
				t.Fatal(err)
			}
			if got.Kind != tt.kind || got.Page.W != 148 || got.Page.H != 210 {
				t.Errorf("kind %q page %v", got.Kind, got.Page)
			}
			_, want, err := sheet.PageGeometry(tt.kind, sheet.PageSettings{Paper: "a5"}, json.RawMessage(tt.options))
			if err != nil {
				t.Fatal(err)
			}
			if len(got.Elements) != len(want) {
				t.Fatalf("%d elements, want %d", len(got.Elements), len(want))
			}
			for i, w := range want {
				e := got.Elements[i]
				_, hasDay := e["day"]
				if e["element"] != w.Element || e["index"] != float64(w.Index) || e["x"] != w.X || e["y"] != w.Y || e["w"] != w.W || e["h"] != w.H || hasDay != (w.Element == sheet.ElementCell) {
					t.Fatalf("element %d: %v, want %+v", i, e, w)
				}
				if hasDay && e["day"] != float64(w.Day) {
					t.Errorf("element %d: day %v, want %d", i, e["day"], w.Day)
				}
			}
		})
	}
	// The shape, verbatim, of a calendar's first elements.
	raw, err := Geometry(sheet.CalendarKind, `{"paper":"a5"}`, december)
	if err != nil {
		t.Fatal(err)
	}
	if prefix := `{"kind":"calendar","page":{"w":148,"h":210},"elements":[{"element":"area","index":0,"x":8,"y":20,"w":132,"h":182},{"element":"pill","index":0,`; !strings.HasPrefix(raw, prefix) {
		t.Errorf("geometry starts %.160s, want %s", raw, prefix)
	}
	if !strings.Contains(raw, `{"element":"cell","index":0,"day":0,`) || !strings.Contains(raw, `{"element":"cell","index":1,"day":1,`) {
		t.Error("the first cells are not blank, then the 1st (a Tuesday)")
	}
}

func TestGeometryErrors(t *testing.T) {
	tests := []struct {
		name, kind, settings, options, wantErr string
	}{
		{"kind without a geometry", sheet.DotGridKind, "", "", "no geometry"},
		{"unknown kind", "starmap", "", "", `"starmap"`},
		{"calendar this month", sheet.CalendarKind, "", `{"year":2026}`, "month and the year"},
		{"bad settings", sheet.TasksKind, `{"paper":5}`, "", "page settings"},
		{"bad options", sheet.TasksKind, "", `{"rows":0}`, "0 rows"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := Geometry(tt.kind, tt.settings, tt.options)
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("err = %v, want one containing %q", err, tt.wantErr)
			}
			if out != "" {
				t.Errorf("geometry %q with the error", out)
			}
		})
	}
}
