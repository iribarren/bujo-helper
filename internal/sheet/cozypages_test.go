package sheet

import (
	"bytes"
	"fmt"
	"image/color"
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
		{"tasks", TasksKind, PageSettings{}, `{"rows":12,"entries":[{"text":"Water the plants","done":true},{"text":"Pack the charger"},{"text":""},{"text":"Call the vet","done":true}]}`},
		{"tasks full", TasksKind, PageSettings{Font: "pacifico", Title: "Trip"}, `{"rows":30,"entries":[{"text":"` + strings.Repeat("A task far too long for its row ", 6) + `","done":true}]}`},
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
// colour, leaving out the snip and trim hints.
func pageTexts(stream string) []streamText {
	var out []streamText
	for _, m := range anyShownText.FindAllStringSubmatch(stream, -1) {
		for _, t := range shownTexts("q 0 g BT " + m[1] + " " + m[2] + " Td " + m[3] + " Tj ET Q") {
			t.Grey = ""
			if t.Text != cozySnipText && t.Text != cozyTrimText {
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

// Cozy restyles every kind: the page differs from Classic and has the
// dashed cut frame (the page's, or each card's), its dash reset after it.
func TestCozyRestylesThePages(t *testing.T) {
	for _, c := range allCozyPageCases(t) {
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

// Cozy keeps the layout of every kind on every paper: as many pages, each
// with the same lines of text in the same places (but for the recipe
// bullets, drawn as checkboxes) and the same images in the same places.
func TestCozyKeepsThePageLayout(t *testing.T) {
	for _, paper := range []string{DefaultPaper, "letter", "a5"} {
		for _, c := range allCozyPageCases(t) {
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
					if got, want := pageTexts(cozy[i]), withoutBullets(pageTexts(classic[i])); !reflect.DeepEqual(got, want) {
						t.Errorf("page %d: cozy texts\n%v\nwant\n%v", i+1, got, want)
					}
					if got, want := drawnImage.FindAllString(cozy[i], -1), drawnImage.FindAllString(classic[i], -1); !reflect.DeepEqual(got, want) {
						t.Errorf("page %d: cozy images %v, want %v", i+1, got, want)
					}
				}
			})
		}
	}
}

// Every point a Cozy page adds lies on the page, on every paper.
func TestCozyPagesDrawOnThePage(t *testing.T) {
	for _, paper := range Papers {
		for _, c := range allCozyPageCases(t) {
			s := cozyPageOf(c.Settings)
			s.Paper = paper.ID
			box := Box{W: paper.Page.Width, H: paper.Page.Height}
			// Classic's own points may leave the page where it clips them,
			// as the map does.
			classic := map[pathPoint]bool{}
			for _, p := range pagePoints(pageStreams(renderPage(t, c.Kind, c.Settings.withPaper(paper.ID), c.Options)), paper.Page) {
				classic[p] = true
			}
			for _, p := range pagePoints(pageStreams(renderPage(t, c.Kind, s, c.Options)), paper.Page) {
				if !inBox(p, box) && !classic[p] {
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
	for _, c := range allCozyPageCases(t) {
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

// cozyPageKinds are the kinds with a Cozy page frame: recipes and plants
// at page size.
var cozyPageKinds = []string{CalendarKind, HabitsKind, MoonKind, DotGridKind, ConversionsKind, MapKind, RecipesKind, PlantsKind, TasksKind}

// cozyTitledKinds are the kinds whose Cozy look dresses a title.
var cozyTitledKinds = []string{CalendarKind, HabitsKind, MoonKind, DotGridKind, ConversionsKind, QuotesKind, MapKind, TasksKind}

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
	for _, kind := range cozyTitledKinds {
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

// snipWidth measures the snip hint text as it is drawn.
func snipWidth(t *testing.T, text string) float64 {
	t.Helper()
	pdf := newPDF(A4)
	if err := addLetteringFont(pdf, LetteringFont(cozyHandFont)); err != nil {
		t.Fatal(err)
	}
	pdf.SetFont(cozyHandFont, "", cozySnipPt)
	return pdf.GetStringWidth(text)
}

// contentBox is where a page's content may go: within MinMargin margins.
func contentBox(page Page) Box {
	return Box{X: MinMargin, Y: MinMargin, W: page.Width - 2*MinMargin, H: page.Height - 2*MinMargin}
}

// The page frame, the trim hint on its bottom edge and the ornaments on
// its edges stay on the page, in the margins, clear of the content and of
// each other, on every paper, with the English and the Spanish hint; the
// English one leaves every edge ornament in place.
func TestCozyPageFrameOrnamentsStayInTheMargins(t *testing.T) {
	for _, hint := range []string{cozyTrimText, spanishTrim} {
		textW := snipWidth(t, hint)
		for _, kind := range cozyPageKinds {
			look := cozyLooks[kind]
			for _, paper := range Papers {
				name := kind + " " + paper.ID + " " + hint
				checkCozyPageFrame(t, name, paper.Page, look, textW, hint == cozyTrimText)
			}
		}
	}
}

// checkCozyPageFrame checks the frame of page, the trim hint textW wide on
// it and look's edge ornaments clear of the hint (all of them with
// allEdges).
func checkCozyPageFrame(t *testing.T, name string, page Page, look cozyPageLook, textW float64, allEdges bool) {
	t.Helper()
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
	edges := edgesClearOf(look.Edge(frame), snip)
	if allEdges && len(edges) != len(look.Edge(frame)) {
		t.Errorf("%s: %d of %d edge ornaments clear the hint", name, len(edges), len(look.Edge(frame)))
	}
	for _, o := range edges {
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

// someQuotes are quotes of every length, with and without an author, one
// from Wikiquote.
func someQuotes() []QuoteCard {
	return []QuoteCard{
		{Text: "Not all those who wander are lost.", Author: "J.R.R. Tolkien"},
		{Text: "If you look the right way, you can see that the whole world is a garden.", Author: "Frances Hodgson Burnett", Source: SourceWikiquote},
		{Text: "Short."},
		{Text: repeatTo("Isn't it nice to think that tomorrow is a new day with no mistakes in it yet? ", MaxQuoteRunes), Author: repeatTo("L. M. Montgomery ", MaxQuoteAuthorRunes)},
		{Text: "I am not afraid of storms, for I am learning how to sail my ship.", Author: "Louisa May Alcott"},
	}
}

// cozyCardPageCases are the kinds Cozy restyles in T5: quote cards in
// every style and count, recipe and plant cards in every size with and
// without a photo or plate, blank ones, and visited maps. Their images are
// written to a temporary directory of t.
func cozyCardPageCases(t *testing.T) []cozyPageCase {
	t.Helper()
	dir := t.TempDir()
	tall := writeImage(t, dir, "Monstera - Monstera deliciosa.jpg", 60, 120, colorOf(40, 140, 60))
	wide := writeImage(t, dir, "soup.png", 120, 50, colorOf(200, 120, 40))
	soup, bread := shortRecipe("Soup"), shortRecipe("Bread")
	soup.Photo = tall
	bread.Photo = wide
	fern := shortPlant("Fern")
	plants := []Plant{{Image: tall, Water: "Weekly"}, {Image: wide}, fern}
	var cases []cozyPageCase
	for _, style := range QuoteStyles {
		for _, n := range QuotesPerPage {
			cases = append(cases, cozyPageCase{fmt.Sprintf("quotes %s %d", style, n), QuotesKind, PageSettings{}, quotesJSON(someQuotes(), style, n)})
		}
	}
	cases = append(cases,
		cozyPageCase{"quotes blank", QuotesKind, PageSettings{Title: "Little words"}, quotesJSON(nil, QuotesClassic, 6)},
		cozyPageCase{"quotes lettered", QuotesKind, PageSettings{Font: "pacifico"}, quotesJSON(someQuotes(), QuotesFramed, 4)},
	)
	for _, size := range RecipeSizes {
		cases = append(cases,
			cozyPageCase{"recipes " + size, RecipesKind, PageSettings{}, recipesJSON([]Recipe{soup, bread, shortRecipe("Salad"), longRecipe()}, size)},
			cozyPageCase{"recipes blank " + size, RecipesKind, PageSettings{}, recipesJSON(nil, size)},
			cozyPageCase{"plants " + size, PlantsKind, PageSettings{Font: "pacifico"}, plantsJSON(plants, size)},
			cozyPageCase{"plants blank " + size, PlantsKind, PageSettings{}, plantsJSON(nil, size)},
		)
	}
	return append(cases,
		cozyPageCase{"map", MapKind, PageSettings{}, `{"countries":["France","Spain","Japan","Peru"],"list":true}`},
		cozyPageCase{"map europe untitled", MapKind, PageSettings{}, `{"region":"europe","countries":["Italy"],"list":false}`},
		cozyPageCase{"map lettered", MapKind, PageSettings{Font: "pacifico", Title: "Where we have been"}, `{"countries":["Chile"]}`},
	)
}

// allCozyPageCases are the make pages of every kind Cozy restyles.
func allCozyPageCases(t *testing.T) []cozyPageCase {
	t.Helper()
	return append(cozyPageCases(), cozyCardPageCases(t)...)
}

// withoutBullets is texts without the recipe bullets, which Cozy draws as
// checkboxes.
func withoutBullets(texts []streamText) []streamText {
	var out []streamText
	for _, t := range texts {
		if t.Text != "•" {
			out = append(out, t)
		}
	}
	return out
}

// checkDress reports, for a card's dress d inside card, where an ornament
// leaves the card or meets one of avoid, a back, a checkbox or another
// ornament, or a back or checkbox leaves the card or meets one of avoid
// other than its own label (one whose centre it holds).
func checkDress(t *testing.T, name string, card Box, d cozyDress, avoid []Box) {
	t.Helper()
	room := cozyCardRoom(card)
	var pieces []Box
	for _, b := range d.Backs {
		pieces = append(pieces, b.Box)
	}
	pieces = append(pieces, d.Checks...)
	for _, p := range pieces {
		if !boxInside(p, room) {
			t.Errorf("%s: back %v leaves the card %v", name, p, card)
		}
		for _, a := range avoid {
			if overlap(p, a) && !inBox(pathPoint{a.X + a.W/2, a.Y + a.H/2}, p) {
				t.Errorf("%s: back %v meets the text %v", name, p, a)
			}
		}
	}
	for i, o := range d.Orns {
		b := o.box()
		if !boxInside(b, room) {
			t.Errorf("%s: ornament %v leaves the card %v", name, b, card)
		}
		for _, a := range append(append([]Box{}, avoid...), pieces...) {
			if overlap(b, a) {
				t.Errorf("%s: ornament %v meets %v", name, b, a)
			}
		}
		for _, p := range d.Orns[:i] {
			if overlap(b, p.box()) {
				t.Errorf("%s: ornaments %v and %v overlap", name, b, p.box())
			}
		}
	}
}

// The dress of a Cozy quote card stays in the card, clear of its lines,
// author and the other cards' dress, in every style and count on every
// paper; each back holds its author.
func TestCozyQuoteDressAvoidsTheText(t *testing.T) {
	l, qm, tm := quoteMeasures(t, DefaultLetteringFont, false)
	orns := 0
	for _, paper := range Papers {
		for _, style := range QuoteStyles {
			for _, n := range QuotesPerPage {
				o := QuotesOptions{Quotes: someQuotes(), Style: style, PerPage: n}
				for _, s := range o.sheets(paper.Page, l, qm, tm, PageLabels{}.resolved()) {
					for i, c := range s.Cards {
						name := fmt.Sprintf("%s %s %d card %d", paper.ID, style, n, i)
						d := cozyQuoteDress(style, i, c)
						if c.Author.Text != "" && style != QuotesClassic && (len(d.Backs) != 1 || !boxInside(c.Author.Box, d.Backs[0].Box)) {
							t.Errorf("%s: backs %v do not hold the author %v", name, d.Backs, c.Author.Box)
						}
						if c.Frame != (Box{}) {
							for _, b := range d.Backs {
								if !boxInside(b.Box, c.Frame) {
									t.Errorf("%s: back %v crosses the frame %v", name, b.Box, c.Frame)
								}
							}
						}
						checkDress(t, name, c.Card, d, quoteTextBoxes(c))
						orns += len(d.Orns)
					}
				}
			}
		}
	}
	if orns == 0 {
		t.Error("no quote card has an ornament")
	}
}

// recipeSheetsOn lays out o on paper with the measures it prints with.
func recipeSheetsOn(t *testing.T, o RecipesOptions, page Page) []recipesSheet {
	t.Helper()
	l, lm, tm := quoteMeasures(t, DefaultLetteringFont, false)
	return o.sheets(page, l, lm, tm, PageLabels{}.resolved())
}

// The dress of a Cozy recipe card stays in the card, clear of its texts,
// writing lines and photo (tape on its corners excepted); each back holds
// its label, each checkbox replaces its bullet, clear of the ingredient,
// and the heart divider's lines stay clear too, for every size on every
// paper, with and without photos, and on blank and continuation cards.
func TestCozyRecipeDressAvoidsTheContent(t *testing.T) {
	photo := "/photo.jpg"
	soup, bread := shortRecipe("Soup"), shortRecipe("Bread")
	soup.Photo = photo
	recipes := []Recipe{soup, bread, longRecipe()}
	hearts, tapes := 0, 0
	for _, paper := range Papers {
		for _, size := range RecipeSizes {
			for _, list := range [][]Recipe{recipes, nil} {
				o := RecipesOptions{Recipes: list, Size: size}
				for p, s := range recipeSheetsOn(t, o, paper.Page) {
					for i, c := range s.Cards {
						name := fmt.Sprintf("%s %s page %d card %d", paper.ID, size, p, i)
						d, backOf, divider := cozyRecipeDress(c, size, i)
						avoid := recipeTextBoxes(c)
						for _, orn := range d.Orns {
							if orn.Doodle != nil {
								if c.Photo != (Box{}) && overlap(orn.box(), c.Photo) {
									t.Errorf("%s: ornament %v meets the photo %v", name, orn.box(), c.Photo)
								}
							} else {
								tapes++
							}
						}
						checkDress(t, name, c.Card, d, avoid)
						// Each back belongs to one text and holds its centre.
						owners := make([]int, len(d.Backs))
						for k, b := range backOf {
							if b < 0 {
								continue
							}
							owners[b]++
							tx := c.Texts[k].Box
							if !inBox(pathPoint{tx.X + tx.W/2, tx.Y + tx.H/2}, d.Backs[b].Box) {
								t.Errorf("%s: back %v does not hold %q %v", name, d.Backs[b].Box, c.Texts[k].Text, tx)
							}
						}
						for b, n := range owners {
							if n != 1 {
								t.Errorf("%s: back %v belongs to %d texts", name, d.Backs[b].Box, n)
							}
						}
						bullets := 0
						for _, tx := range c.Texts {
							if tx.Part == recipeBullet {
								bullets++
							}
						}
						if len(d.Checks) != bullets {
							t.Errorf("%s: %d checkboxes for %d bullets", name, len(d.Checks), bullets)
						}
						for _, l := range divider {
							line := Box{X: l.X1, Y: l.Y1 - cozyDotWidth/2, W: l.X2 - l.X1, H: cozyDotWidth}
							for _, a := range append(avoid, c.Photo) {
								if overlap(line, a) {
									t.Errorf("%s: divider line %v meets %v", name, line, a)
								}
							}
							if !boxInside(line, cozyCardRoom(c.Card)) {
								t.Errorf("%s: divider line %v leaves the card", name, line)
							}
						}
						if len(divider) > 0 {
							hearts++
						}
					}
				}
			}
		}
	}
	if hearts == 0 || tapes == 0 {
		t.Errorf("%d heart dividers and %d photo tapes, want some of each", hearts, tapes)
	}
}

// colouredText matches, in order, a line of text with its colour (empty
// when fpdf left it to the fill colour) or a fill colour set on its own.
var colouredText = regexp.MustCompile(`(?:q ([0-9.]+ g|[0-9.]+ [0-9.]+ [0-9.]+ rg) )?BT ([0-9.-]+) ([0-9.-]+) Td (\((?:[^\\)]|\\.)*\)) Tj ET(?: Q)?|(?:^|\s)([0-9.]+ g|[0-9.]+ [0-9.]+ [0-9.]+ rg)\b`)

// colouredTexts returns the lines of text of stream, in order, each with
// the colour it is filled in, as fpdf writes it: its own, or the fill
// colour last set when fpdf did not write one.
func colouredTexts(stream string) []streamText {
	var out []streamText
	fill := ""
	for _, m := range colouredText.FindAllStringSubmatch(stream, -1) {
		if m[5] != "" {
			fill = m[5]
			continue
		}
		colour := m[1]
		if colour == "" {
			colour = fill
		}
		for _, t := range shownTexts("q 0 g BT " + m[2] + " " + m[3] + " Td " + m[4] + " Tj ET Q") {
			t.Grey = colour
			out = append(out, t)
		}
	}
	return out
}

// textColourOp is how fpdf writes c as a text colour.
func textColourOp(c rgb) string {
	if c.R == c.G && c.G == c.B {
		return fmt.Sprintf("%.3f g", float64(c.R)/255)
	}
	return rgbOp(c, "rg")
}

// Each label on a Cozy recipe card's pill is drawn in its pill's dark ink:
// the meta line in lavender's, the ingredients heading in sage's, the
// method heading and every step number in rose's; the meta line of a blank
// card, which has no pill, stays muted. Checked for every size on every
// paper, over continuation cards.
func TestCozyRecipeLabelsTakeTheirPillsInk(t *testing.T) {
	labels := PageLabels{}.resolved()
	recipes := []Recipe{shortRecipe("Soup"), longRecipe(), shortRecipe("Bread")}
	numbers := 0
	for _, paper := range Papers {
		for _, size := range RecipeSizes {
			for _, list := range [][]Recipe{recipes, nil} {
				name := fmt.Sprintf("%s %s %d recipes", paper.ID, size, len(list))
				o := RecipesOptions{Recipes: list, Size: size}
				pdf := newPDF(paper.Page)
				pdf.SetCompression(false)
				pdf.style = StyleCozy
				l := newLettering(DefaultLetteringFont, false)
				if err := o.draw(pdf, paper.Page, "", l, labels); err != nil {
					t.Fatal(err)
				}
				sheets := o.sheets(paper.Page, l, l.measure(pdf), pdfMeasure(pdf), labels)
				var buf bytes.Buffer
				if err := pdf.Output(&buf); err != nil {
					t.Fatal(err)
				}
				streams := pageStreamList(buf.Bytes())
				if len(streams) != len(sheets) {
					t.Fatalf("%s: %d pages for %d sheets", name, len(streams), len(sheets))
				}
				for p, s := range sheets {
					var want []streamText
					for _, c := range s.Cards {
						for _, tx := range c.Texts {
							var colour rgb
							switch {
							case tx.Part == recipeMeta && c.Recipe > 0:
								colour = toneLavender.colours().Ink
							case tx.Part == recipeMeta:
								colour = muted
							case tx.Part == recipeHeading && tx.Text == labels.RecipeIngredients:
								colour = toneSage.colours().Ink
							case tx.Part == recipeHeading:
								colour = toneRose.colours().Ink
							case tx.Part == recipeNumber:
								colour = toneRose.colours().Ink
								numbers++
							default:
								continue
							}
							want = append(want, streamText{Grey: textColourOp(colour), Text: tx.Text})
						}
					}
					// The labels are found in order among the page's texts.
					j := 0
					for _, got := range colouredTexts(streams[p]) {
						if j < len(want) && got.Text == want[j].Text {
							if got.Grey != want[j].Grey {
								t.Errorf("%s page %d: %q drawn in %q, want its pill's ink %q", name, p+1, got.Text, got.Grey, want[j].Grey)
							}
							j++
						}
					}
					if j != len(want) {
						t.Errorf("%s page %d: found %d of %d labels", name, p+1, j, len(want))
					}
				}
			}
		}
	}
	if numbers == 0 {
		t.Error("no step numbers checked")
	}
}

// The dress of a Cozy plant card stays in the card, clear of its texts
// and writing lines; each field label's pill holds it and stops short of
// the writing line beside it, for every size on every paper, with tall,
// wide and no plates, and on blank cards.
func TestCozyPlantDressAvoidsTheContent(t *testing.T) {
	pdf := newPDF(A4)
	if err := addPlantTextFonts(pdf, true); err != nil {
		t.Fatal(err)
	}
	l := newLettering(DefaultLetteringFont, false)
	if err := l.add(pdf); err != nil {
		t.Fatal(err)
	}
	m := plantMeasure{title: l.measure(pdf), text: pdfMeasure(pdf), italic: pdfItalicMeasure(pdf)}
	plants := []Plant{{Image: "/Monstera - Monstera deliciosa.jpg", Water: "Weekly"}, shortPlant("Fern"), {Image: "/Basil.png"}}
	leaves := 0
	for _, paper := range Papers {
		for _, size := range RecipeSizes {
			for _, list := range [][]Plant{plants, nil} {
				o := PlantsOptions{Plants: list, Size: size}
				for p, s := range o.sheets(paper.Page, l, m, PageLabels{}.resolved()) {
					for i, c := range s.Cards {
						for _, ratio := range []float64{0.5, 1, 2.4} {
							var plate Box
							if c.Plate != (Box{}) {
								plate = containBox(c.Plate, ratio)
							}
							name := fmt.Sprintf("%s %s page %d card %d plate %v", paper.ID, size, p, i, ratio)
							d := cozyPlantDress(c, size, plate, i)
							checkDress(t, name, c.Card, d, plantTextBoxes(c))
							labels := 0
							for _, tx := range c.Texts {
								if tx.Part != plantLabel {
									continue
								}
								b := d.Backs[labels]
								labels++
								if !boxInside(tx.Box, b.Box) {
									t.Errorf("%s: pill %v does not hold %v", name, b.Box, tx.Box)
								}
								for _, r := range c.Rules {
									if r.Y >= b.Box.Y && r.Y <= b.Box.Y+b.Box.H && r.X1 < b.Box.X+b.Box.W {
										t.Errorf("%s: pill %v meets the writing line %v", name, b.Box, r)
									}
								}
							}
							if labels != len(d.Backs) {
								t.Errorf("%s: %d pills for %d labels", name, len(d.Backs), labels)
							}
							for _, orn := range d.Orns {
								if orn.Doodle != nil {
									leaves++
								}
							}
						}
					}
				}
			}
		}
	}
	if leaves == 0 {
		t.Error("no plant name has leaves")
	}
}

// The snip hint of a Cozy page of cards sits in the bottom margin, on the
// page and clear of every card, for quote, recipe and plant cards of
// every size on every paper.
func TestCozyCardSnipClearsTheCards(t *testing.T) {
	textW := max(snipWidth(t, cozySnipText), snipWidth(t, spanishSnip))
	l, qm, tm := quoteMeasures(t, DefaultLetteringFont, false)
	for _, paper := range Papers {
		page := paper.Page
		snip := cozySnipBox(page.Width/2, page.Height-MinMargin/2, textW)
		if !boxInside(snip, Box{W: page.Width, H: page.Height}) {
			t.Errorf("%s: snip %v leaves the page", paper.ID, snip)
		}
		var cards []Box
		for _, n := range QuotesPerPage {
			o := QuotesOptions{Quotes: someQuotes(), Style: QuotesClassic, PerPage: n}
			for _, c := range o.sheets(page, l, qm, tm, PageLabels{}.resolved())[0].Cards {
				cards = append(cards, c.Card)
			}
			cards = append(cards, o.sheets(page, l, qm, tm, PageLabels{}.resolved())[0].Credit.Box)
		}
		for _, size := range []string{RecipesA6, Recipes4x6} {
			cards = append(cards, recipeSlots(page, size)...)
		}
		for _, c := range cards {
			if overlap(snip, c) {
				t.Errorf("%s: snip %v meets the card %v", paper.ID, snip, c)
			}
		}
	}
}

// spanishSnip and spanishTrim are the Spanish hints the app prints.
const (
	spanishSnip = "recorta por la línea discontinua"
	spanishTrim = "recorta a la medida de tu cuaderno por la línea discontinua"
)

// hintTexts returns the texts of the pages of pdf that are one of hints.
func hintTexts(pdf []byte, hints ...string) []string {
	var out []string
	for _, s := range pageStreamList(pdf) {
		for _, t := range colouredTexts(s) {
			for _, h := range hints {
				if t.Text == h {
					out = append(out, t.Text)
				}
			}
		}
	}
	return out
}

// The Cozy hints come from the labels: a print sheet and a page of cards
// print the snip hint, every other make page the trim hint on its frame,
// in English by default and in the labels' words when given; Classic
// prints neither.
func TestCozyHintsFollowTheLabels(t *testing.T) {
	all := []string{cozySnipText, cozyTrimText, spanishSnip, spanishTrim}
	paths := creditFixtures(t)
	for _, c := range []struct {
		name   string
		labels Labels
		want   string
	}{
		{"default", Labels{}, cozySnipText},
		{"spanish", Labels{Snip: " " + spanishSnip + " "}, spanishSnip},
	} {
		opts := Options{Format: cardsFormat, Labels: c.labels}
		if got := hintTexts(render(t, paths, opts), all...); len(got) != 0 {
			t.Errorf("classic cards %s: hints %q, want none", c.name, got)
		}
		got := hintTexts(render(t, paths, cozyOf(opts)), all...)
		if len(got) == 0 {
			t.Errorf("cozy cards %s: no hint", c.name)
		}
		for _, h := range got {
			if h != c.want {
				t.Errorf("cozy cards %s: hint %q, want %q", c.name, h, c.want)
			}
		}
	}
	month := `{"month":12,"year":2026}`
	quotes := quotesJSON(someQuotes(), QuotesClassic, 6)
	for _, c := range []struct {
		name, kind, options string
		labels              PageLabels
		want                string
	}{
		{"calendar default", CalendarKind, month, PageLabels{}, cozyTrimText},
		{"calendar spanish", CalendarKind, month, PageLabels{Snip: spanishSnip, Trim: spanishTrim}, spanishTrim},
		{"quotes default", QuotesKind, quotes, PageLabels{}, cozySnipText},
		{"quotes spanish", QuotesKind, quotes, PageLabels{Snip: spanishSnip, Trim: spanishTrim}, spanishSnip},
	} {
		for _, paper := range Papers {
			s := PageSettings{Paper: paper.ID, Labels: c.labels}
			name := c.name + " " + paper.ID
			if got := hintTexts(renderPage(t, c.kind, s, c.options), all...); len(got) != 0 {
				t.Errorf("classic %s: hints %q, want none", name, got)
			}
			got := hintTexts(renderPage(t, c.kind, cozyPageOf(s), c.options), all...)
			if len(got) == 0 {
				t.Errorf("cozy %s: no hint", name)
			}
			for _, h := range got {
				if h != c.want {
					t.Errorf("cozy %s: hint %q, want %q", name, h, c.want)
				}
			}
		}
	}
}

// In Cozy, recipe and plant cards and quote cards draw each card's cut
// line as the kit's cut frame: as many dashed cut-colour frames as cards,
// and no Classic grey cut line.
func TestCozyCardsCutAlongTheirFrames(t *testing.T) {
	frame := rgbOp(cutLine, "RG") + "\n" + fmt.Sprintf("%.2f w", cozyFrameWidth*ptPerMM) + "\n" + cozyDashOp
	classicCut := fmt.Sprintf("%.3f %.3f %.3f RG", float64(quotesCutR)/255, float64(quotesCutG)/255, float64(quotesCutB)/255)
	for _, c := range []struct {
		name, kind, options string
		cards               int
	}{
		{"quotes 8", QuotesKind, quotesJSON(nil, QuotesBold, 8), 8},
		{"recipes a6", RecipesKind, recipesJSON(nil, RecipesA6), 2},
		{"plants 4x6", PlantsKind, plantsJSON(nil, Recipes4x6), 2},
		{"recipes page", RecipesKind, recipesJSON(nil, RecipesPage), 1},
	} {
		stream := pageStreams(renderPage(t, c.kind, cozyPageOf(PageSettings{}), c.options))
		if n := strings.Count(stream, frame); n != c.cards {
			t.Errorf("%s: %d cut frames, want %d", c.name, n, c.cards)
		}
		if strings.Contains(stream, classicCut) {
			t.Errorf("%s: draws the classic cut line", c.name)
		}
	}
}

// colorOf is the opaque colour r, g, b.
func colorOf(r, g, b uint8) color.Color { return color.RGBA{r, g, b, 255} }

// withPaper is s on paper.
func (s PageSettings) withPaper(paper string) PageSettings {
	s.Paper = paper
	return s
}
