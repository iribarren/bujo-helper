package sheet

import (
	"bytes"
	"strings"
	"testing"
)

func TestNormStyle(t *testing.T) {
	tests := []struct {
		name, in, want string
	}{
		{"unset is classic", "", StyleClassic},
		{"cozy", "cozy", StyleCozy},
		{"cozy with spaces and capitals", " Cozy ", StyleCozy},
		{"classic by name", "classic", StyleClassic},
		{"unknown is classic", "washi", StyleClassic},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := normStyle(tt.in); got != tt.want {
				t.Errorf("normStyle(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

// classicStyles are Style values that must all print Classic.
var classicStyles = []string{StyleClassic, "classic", " Classic ", "no-such-style"}

// Classic prints exactly what every format and page kind printed before
// styles existed: the classic, unknown and zero Style give the same bytes.
// It loops over the registries, so new formats and kinds are covered.
func TestClassicStyleIsByteIdentical(t *testing.T) {
	paths := creditFixtures(t)
	for _, f := range Formats {
		t.Run("format "+f.ID, func(t *testing.T) {
			base := Options{Format: f.ID, Header: "Places of 2026", Credits: true}
			want := render(t, paths, base)
			for _, style := range classicStyles {
				opts := base
				opts.Style = style
				if !bytes.Equal(render(t, paths, opts), want) {
					t.Errorf("style %q changed the PDF", style)
				}
			}
		})
	}
	for _, k := range PageKinds {
		t.Run("page "+k.ID, func(t *testing.T) {
			for _, title := range []string{"", "Ideas 2026"} {
				want := renderPage(t, k.ID, PageSettings{Title: title}, "")
				for _, style := range classicStyles {
					if got := renderPage(t, k.ID, PageSettings{Title: title, Style: style}, ""); !bytes.Equal(got, want) {
						t.Errorf("title %q, style %q changed the PDF", title, style)
					}
				}
			}
		})
	}
}

// The style reaches the document every format and page kind draws on,
// before it is drawn: a Cozy print format draws the cozy dashed cut line,
// a Classic one never does.
func TestStyleReachesTheDoc(t *testing.T) {
	paths := creditFixtures(t)
	for _, f := range Formats {
		for _, style := range []string{StyleClassic, StyleCozy} {
			opts := Options{Format: f.ID, Header: "Places of 2026", Style: style}
			pdf, err := build(paths, opts)
			if err != nil {
				t.Fatalf("%s: %v", f.ID, err)
			}
			cozy := style == StyleCozy
			if got := pdf.cozy(); got != cozy {
				t.Errorf("format %s, style %q: cozy() = %v, want %v", f.ID, style, got, cozy)
			}
			drawn := strings.Contains(pageStreams(render(t, paths, opts)), cozyDashOp)
			if drawn != cozy {
				t.Errorf("format %s, style %q: draws the cozy cut line = %v, want %v", f.ID, style, drawn, cozy)
			}
		}
	}
	for _, k := range PageKinds {
		for _, style := range []string{StyleClassic, StyleCozy} {
			pdf, err := buildPage(k.ID, PageSettings{Style: style}, nil)
			if err != nil {
				t.Fatalf("%s: %v", k.ID, err)
			}
			if got, want := pdf.cozy(), style == StyleCozy; got != want {
				t.Errorf("page %s, style %q: cozy() = %v, want %v", k.ID, style, got, want)
			}
		}
	}
}
