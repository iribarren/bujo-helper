package sheet

import (
	"bytes"
	"fmt"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

// cozyPageCase is a make page drawn in both styles.
type cozyPageCase struct {
	Name     string
	Kind     string
	Settings PageSettings
	Options  string
}

// eightHabits are the habits of a typical tracker.
const eightHabits = `["Drink water","Read 20 pages","Stretch","Journal","Walk outside","Vitamins","Tidy for 10 min","No phone in bed"]`

// manyHabits is a habit list that runs over two pages.
func manyHabits() string {
	var h []string
	for i := range MaxHabits {
		h = append(h, strconv.Quote(fmt.Sprintf("Habit number %d", i+1)))
	}
	return "[" + strings.Join(h, ",") + "]"
}

// cozyPageCases are the kinds Cozy restyles in T4, in their layouts, with
// and without a title, in a bundled lettering and in the default one.
func cozyPageCases() []cozyPageCase {
	month := `"month":12,"year":2026`
	return []cozyPageCase{
		{"calendar", CalendarKind, PageSettings{}, `{` + month + `}`},
		{"calendar sunday first", CalendarKind, PageSettings{Font: "pacifico"}, `{"month":2,"year":2026,"weekStart":"sun"}`},
		{"calendar titled", CalendarKind, PageSettings{Title: "A very long title for a month calendar page that fills the band"}, `{` + month + `}`},
		{"habits", HabitsKind, PageSettings{}, `{` + month + `,"habits":` + eightHabits + `}`},
		{"habits blank", HabitsKind, PageSettings{Font: "pacifico"}, `{` + month + `}`},
		{"habits over two pages", HabitsKind, PageSettings{Title: "Habits"}, `{` + month + `,"habits":` + manyHabits() + `}`},
		{"moon grid", MoonKind, PageSettings{}, `{` + month + `,"layout":"grid"}`},
		{"moon row", MoonKind, PageSettings{}, `{` + month + `,"layout":"row","hemisphere":"south"}`},
		{"moon year", MoonKind, PageSettings{Font: "pacifico"}, `{` + month + `,"layout":"year"}`},
		{"dot grid", DotGridKind, PageSettings{Title: "Little wins"}, `{}`},
		{"dot grid untitled", DotGridKind, PageSettings{}, `{"spacing":4}`},
		{"conversions", ConversionsKind, PageSettings{}, `{}`},
		{"conversions lettered", ConversionsKind, PageSettings{Font: "pacifico", Title: "Kitchen"}, `{}`},
	}
}

// cozyPageOf is s in the Cozy style.
func cozyPageOf(s PageSettings) PageSettings {
	s.Style = StyleCozy
	return s
}

// anyShownText matches a line of text however its colour is set: a grey,
// an RGB colour, or none when the fill colour already matches.
var anyShownText = regexp.MustCompile(`(?:q (?:[0-9.]+ g|[0-9.]+ [0-9.]+ [0-9.]+ rg) )?BT ([0-9.-]+) ([0-9.-]+) Td (\((?:[^\\)]|\\.)*\)) Tj ET(?: Q)?`)

// pageTexts returns the lines of text of stream, in order, whatever their
// colour, leaving out the snip hint.
func pageTexts(stream string) []streamText {
	var out []streamText
	for _, m := range anyShownText.FindAllStringSubmatch(stream, -1) {
		for _, t := range shownTexts("q 0 g BT " + m[1] + " " + m[2] + " Td " + m[3] + " Tj ET Q") {
			t.Grey = ""
			if t.Text != cozySnipText {
				out = append(out, t)
			}
		}
	}
	return out
}

// pagePoints returns the points of the paths of stream, in mm from the top
// left of page (see pathPointsMM).
func pagePoints(stream string, page Page) []pathPoint {
	pts := pathPointsMM(stream)
	for i := range pts {
		pts[i].Y += page.Height - A4.Height
	}
	return pts
}

// Classic pages never stroke in the cozy cut colour, titled or not, in
// Colour-in or not (the quote cards' classic cut line shares the dash, not
// the colour); Classic is otherwise checked byte for byte by
// TestClassicStyleIsByteIdentical.
func TestClassicPagesDrawNoCozyFrame(t *testing.T) {
	for _, k := range PageKinds {
		for _, colourIn := range []bool{false, true} {
			s := PageSettings{Title: "Ideas 2026", ColourIn: colourIn}
			if strings.Contains(pageStreams(renderPage(t, k.ID, s, "")), rgbOp(cutLine, "RG")) {
				t.Errorf("classic %s (colour-in %v) strokes in the cozy cut colour", k.ID, colourIn)
			}
		}
	}
}

// Cozy restyles every T4 kind: the page differs from Classic and has the
// dashed cut frame, its dash reset after it.
func TestCozyRestylesThePages(t *testing.T) {
	for _, c := range cozyPageCases() {
		t.Run(c.Name, func(t *testing.T) {
			classic := pageStreams(renderPage(t, c.Kind, c.Settings, c.Options))
			cozy := pageStreams(renderPage(t, c.Kind, cozyPageOf(c.Settings), c.Options))
			if cozy == classic {
				t.Fatal("cozy draws the same page as classic")
			}
			i := strings.Index(cozy, rgbOp(cutLine, "RG")+"\n"+fmt.Sprintf("%.2f w", cozyFrameWidth*ptPerMM)+"\n"+cozyDashOp)
			if i < 0 {
				t.Fatalf("no cozy frame: the cut colour, width and dash")
			}
			if !strings.Contains(cozy[i:], noDashOp) {
				t.Error("the cozy dash is never reset")
			}
		})
	}
}

// Cozy keeps the layout of every T4 kind on every paper: as many pages,
// each with the same lines of text in the same places.
func TestCozyKeepsThePageLayout(t *testing.T) {
	for _, paper := range []string{DefaultPaper, "letter", "a5"} {
		for _, c := range cozyPageCases() {
			t.Run(paper+" "+c.Name, func(t *testing.T) {
				s := c.Settings
				s.Paper = paper
				classic := pageStreamList(renderPage(t, c.Kind, s, c.Options))
				cozy := pageStreamList(renderPage(t, c.Kind, cozyPageOf(s), c.Options))
				if len(cozy) != len(classic) {
					t.Fatalf("cozy prints %d pages, classic %d", len(cozy), len(classic))
				}
				if c.Kind != DotGridKind && len(pageTexts(classic[0])) == 0 {
					t.Fatal("no text found on the classic page")
				}
				for i := range classic {
					if got, want := pageTexts(cozy[i]), pageTexts(classic[i]); !reflect.DeepEqual(got, want) {
						t.Errorf("page %d: cozy texts\n%v\nwant\n%v", i+1, got, want)
					}
				}
			})
		}
	}
}

// Every point a Cozy page draws lies on the page, on every paper.
func TestCozyPagesDrawOnThePage(t *testing.T) {
	for _, paper := range Papers {
		for _, c := range cozyPageCases() {
			s := cozyPageOf(c.Settings)
			s.Paper = paper.ID
			box := Box{W: paper.Page.Width, H: paper.Page.Height}
			for _, p := range pagePoints(pageStreams(renderPage(t, c.Kind, s, c.Options)), paper.Page) {
				if !inBox(p, box) {
					t.Errorf("%s %s: point %v is off the page", paper.ID, c.Name, p)
					break
				}
			}
		}
	}
}

// textObject matches a line of text with the colour it sets.
var textObject = regexp.MustCompile(`(?s)q (?:[0-9.]+ g|[0-9.]+ [0-9.]+ [0-9.]+ rg) BT .*? ET Q`)

// In Colour-in, Cozy pages fill their ornaments white: every fill colour
// is one Classic Colour-in uses too, white, the snip hint's, or the soft
// dot colour of the dot grid.
func TestCozyPagesColourInFillsOnlyWhite(t *testing.T) {
	for _, c := range cozyPageCases() {
		t.Run(c.Name, func(t *testing.T) {
			s := c.Settings
			s.ColourIn = true
			allowed := map[string]bool{
				rgbOp(white, "rg"):   true,
				"1.000 g":            true,
				rgbOp(muted, "rg"):   true,
				rgbOp(softDot, "rg"): true,
			}
			for _, op := range cozyFillOps(pageStreams(renderPage(t, c.Kind, s, c.Options))) {
				allowed[op] = true
			}
			cozy := textObject.ReplaceAllString(pageStreams(renderPage(t, c.Kind, cozyPageOf(s), c.Options)), "")
			for _, op := range cozyFillOps(cozy) {
				if !allowed[op] {
					t.Errorf("colour-in fills with %s", op)
				}
			}
		})
	}
}

// cozyPageKinds are the kinds with a Cozy page look.
var cozyPageKinds = []string{CalendarKind, HabitsKind, MoonKind, DotGridKind, ConversionsKind}

// titleFixture lays out title on paper in the lettering font.
func titleFixture(t *testing.T, page Page, title, font string) pageTitle {
	t.Helper()
	pdf := newPDF(page)
	l := newLettering(font, false)
	if err := l.add(pdf); err != nil {
		t.Fatal(err)
	}
	return layoutPageTitle(pdf, page, title, l)
}

// The ornaments beside a Cozy page title, and the ribbon or pill behind
// it, stay in the title band and clear of the title text, for short and
// long titles on every paper; the back holds the text.
func TestCozyPageTitleOrnamentsAvoidTheTitle(t *testing.T) {
	titles := []string{"Up", "December 2026", "Kitchen conversions", "A very long title for a page that fills the whole band from side to side"}
	for _, kind := range cozyPageKinds {
		look, ok := cozyLooks[kind]
		if !ok {
			t.Fatalf("no cozy look for %s", kind)
		}
		for _, paper := range Papers {
			for _, font := range []string{DefaultLetteringFont, "pacifico"} {
				for _, title := range titles {
					name := fmt.Sprintf("%s %s %s %q", kind, paper.ID, font, title)
					tt := titleFixture(t, paper.Page, title, font)
					if !boxInside(tt.Text, tt.Band) {
						t.Fatalf("%s: text %v leaves the band %v", name, tt.Text, tt.Band)
					}
					d := look.Title(tt)
					if d.Back.W > 0 && (!boxInside(d.Back, tt.Band) || !boxInside(tt.Text, d.Back)) {
						t.Errorf("%s: back %v leaves the band or does not hold the text %v", name, d.Back, tt.Text)
					}
					for _, o := range d.Orns {
						b := o.box()
						if !boxInside(b, tt.Band) || overlap(b, tt.Text) || (d.Back.W > 0 && overlap(b, d.Back)) {
							t.Errorf("%s: ornament %v leaves the band or meets the title %v", name, b, tt.Text)
						}
					}
				}
			}
		}
	}
}

// snipWidth measures the snip hint's text as it is drawn.
func snipWidth(t *testing.T) float64 {
	t.Helper()
	pdf := newPDF(A4)
	if err := addLetteringFont(pdf, LetteringFont(cozyHandFont)); err != nil {
		t.Fatal(err)
	}
	pdf.SetFont(cozyHandFont, "", cozySnipPt)
	return pdf.GetStringWidth(cozySnipText)
}

// contentBox is where a page's content may go: within MinMargin margins.
func contentBox(page Page) Box {
	return Box{X: MinMargin, Y: MinMargin, W: page.Width - 2*MinMargin, H: page.Height - 2*MinMargin}
}

// The page frame, the snip hint on its bottom edge and the ornaments on
// its edges stay on the page, in the margins, clear of the content and of
// each other, on every paper.
func TestCozyPageFrameOrnamentsStayInTheMargins(t *testing.T) {
	textW := snipWidth(t)
	for _, kind := range cozyPageKinds {
		look := cozyLooks[kind]
		for _, paper := range Papers {
			name := kind + " " + paper.ID
			page := paper.Page
			content := contentBox(page)
			frame := cozyPageFrame(page)
			if !boxInside(frame, Box{W: page.Width, H: page.Height}) || overlap(padded(content, cozyFrameWidth/2), Box{X: frame.X, Y: frame.Y, W: frame.W, H: 0}) {
				t.Errorf("%s: frame %v leaves the page or meets the content", name, frame)
			}
			if !boxInside(padded(content, cozyFrameWidth), frame) {
				t.Errorf("%s: frame %v does not hold the content %v", name, frame, content)
			}
			snip, ok := cozyFrameSnip(frame, textW)
			if !ok {
				t.Errorf("%s: no snip hint", name)
			}
			boxes := []Box{snip}
			for _, o := range look.Edge(frame) {
				boxes = append(boxes, o.box())
			}
			for i, b := range boxes {
				if !boxInside(b, Box{W: page.Width, H: page.Height}) || overlap(b, content) {
					t.Errorf("%s: ornament %v leaves the page or meets the content %v", name, b, content)
				}
				for _, o := range boxes[:i] {
					if overlap(b, o) {
						t.Errorf("%s: ornaments %v and %v overlap", name, b, o)
					}
				}
			}
		}
	}
}

// The habit bullets sit in the left margin, between the frame and the
// rows, one per row, beside it.
func TestCozyHabitBulletsSitInTheMargin(t *testing.T) {
	for _, paper := range Papers {
		pdf := newPDF(paper.Page)
		if err := addRegularTextFont(pdf); err != nil {
			t.Fatal(err)
		}
		o := HabitsOptions{Month: 12, Year: 2026, Habits: normalizeHabits(strings.Split("a,b,c,d,e,f,g,h", ","))}
		g := o.layout(paper.Page, pdfMeasure(pdf))
		frame := cozyPageFrame(paper.Page)
		spots := cozyHabitBullets(g, frame, 8)
		if len(spots) != 8 {
			t.Fatalf("%s: %d bullets for 8 rows", paper.ID, len(spots))
		}
		for r, s := range spots {
			b := s.box()
			if b.X < frame.X+cozyFrameWidth || b.X+b.W > g.Area.X || overlap(b, contentBox(paper.Page)) {
				t.Errorf("%s: bullet %v meets the frame or the rows", paper.ID, b)
			}
			top := g.Area.Y + g.HeaderH + float64(r)*g.RowH
			if s.Y < top || s.Y > top+g.RowH {
				t.Errorf("%s: bullet %d at %v, its row is %v to %v", paper.ID, r, s.Y, top, top+g.RowH)
			}
		}
	}
}

// The sparkle of a new or full moon sits in its cell, clear of the day
// number, the moon and the mark as they are drawn, in the grid and row
// layouts and every hemisphere's months.
func TestCozyMoonSparklesAvoidTheCell(t *testing.T) {
	pdf := newPDF(A4)
	if err := addRegularTextFont(pdf); err != nil {
		t.Fatal(err)
	}
	width := func(text string, pt float64) float64 {
		pdf.SetFont(textFont, "", pt)
		return pdf.GetStringWidth(text)
	}
	labels := PageLabels{}.resolved()
	sparkles := 0
	for _, paper := range Papers {
		for _, layout := range []string{MoonGrid, MoonRow} {
			for month := 1; month <= 12; month++ {
				o := MoonOptions{Month: month, Year: 2026, Layout: layout, Hemisphere: MoonNorth}
				s := o.sheet(paper.Page, labels, time.UTC)
				for _, c := range s.Cells {
					spot, ok := cozyMoonSparkle(layout, c, width)
					if !ok {
						continue
					}
					if c.Event == noMoonEvent {
						t.Errorf("a sparkle on a day with no event")
					}
					sparkles++
					b := spot.box()
					name := fmt.Sprintf("%s %s %d: sparkle %v", paper.ID, layout, month, b)
					if !boxInside(b, c.Box) || overlap(b, c.Moon) {
						t.Errorf("%s leaves the cell %v or meets the moon %v", name, c.Box, c.Moon)
					}
					for _, tb := range c.textBoxes(width) {
						if overlap(b, tb) {
							t.Errorf("%s meets the text %v", name, tb)
						}
					}
				}
			}
		}
	}
	if sparkles == 0 {
		t.Error("no moon cell has a sparkle")
	}
}

// The highlight of a new or full moon holds its moon and texts as drawn,
// so its border crosses none of them, and stays inside the page frame, in
// every layout on every paper.
func TestCozyMoonHighlightsHoldTheirCell(t *testing.T) {
	pdf := newPDF(A4)
	if err := addRegularTextFont(pdf); err != nil {
		t.Fatal(err)
	}
	width := func(text string, pt float64) float64 {
		pdf.SetFont(textFont, "", pt)
		return pdf.GetStringWidth(text)
	}
	labels := PageLabels{}.resolved()
	for _, paper := range Papers {
		inner := padded(cozyPageFrame(paper.Page), cozyFrameWidth)
		for _, layout := range MoonLayouts {
			o := MoonOptions{Month: 12, Year: 2026, Layout: layout, Hemisphere: MoonNorth}
			for _, c := range o.sheet(paper.Page, labels, time.UTC).Cells {
				if c.Event == noMoonEvent {
					continue
				}
				h := moonEventBox(layout, c)
				if !boxInside(h, inner) {
					t.Errorf("%s %s: highlight %v leaves the frame", paper.ID, layout, h)
				}
				for _, b := range append(c.textBoxes(width), c.Moon) {
					if !boxInside(b, h) {
						t.Errorf("%s %s: highlight %v does not hold %v", paper.ID, layout, h, b)
					}
				}
			}
		}
	}
}

// filledRects returns the fill colour of every rectangle stream fills
// (re then f), in order, leaving out white ones (the snip hint's band).
func filledRects(stream string) []string {
	var out []string
	fill := ""
	ops := streamOps(stream)
	for i, o := range ops {
		switch {
		case o.Op == "rg" || o.Op == "g":
			fill = strings.Join(o.Args, " ") + " " + o.Op
		case o.Op == "re" && i+1 < len(ops) && ops[i+1].Op == "f" && fill != "1.000 g" && fill != rgbOp(white, "rg"):
			out = append(out, fill)
		}
	}
	return out
}

// Every Cozy kitchen conversions table with a header row gets its header
// tinted in the table's tone, on every paper, the header tied to its table
// by the layout rather than by its box: a header box that does not start
// exactly at its table's corner is still tinted.
func TestCozyConversionsTintEveryHeader(t *testing.T) {
	for _, paper := range Papers {
		for _, shift := range []float64{0, 0.01} {
			pdf := newPDF(paper.Page)
			pdf.SetCompression(false)
			pdf.style = StyleCozy
			if err := addRegularTextFont(pdf); err != nil {
				t.Fatal(err)
			}
			l := newLettering(DefaultLetteringFont, false)
			if err := l.add(pdf); err != nil {
				t.Fatal(err)
			}
			s := ConversionsOptions{}.sheet(paper.Page, l, l.measure(pdf), pdfMeasure(pdf), PageLabels{}.resolved())
			if len(s.Fills) != 2 {
				t.Fatalf("%s: %d header rows, want 2", paper.ID, len(s.Fills))
			}
			var want []string
			for i := range s.Fills {
				s.Fills[i].Box.X += shift
				s.Fills[i].Box.Y += shift
				want = append(want, rgbOp(conversionsTones[s.Fills[i].Table%len(conversionsTones)].colours().Label, "rg"))
			}
			pdf.AddPage()
			if err := drawCozyConversions(pdf, paper.Page, "", l, s); err != nil {
				t.Fatal(err)
			}
			var out bytes.Buffer
			if err := pdf.Output(&out); err != nil {
				t.Fatal(err)
			}
			if got := filledRects(pageStreams(out.Bytes())); !reflect.DeepEqual(got, want) {
				t.Errorf("%s shifted %v: header fills %v, want %v", paper.ID, shift, got, want)
			}
		}
	}
}
