package sheet

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
)

// Generated pages are printables drawn from typed options rather than a
// list of covers, such as a dot grid page; a few kinds also print images
// the user picks, such as recipe photos and plant plates. Each page kind
// draws from its own typed options, decoded from JSON, plus the settings
// every kind shares (PageSettings). Adding a kind only takes its options
// type and an entry in PageKinds.

// PageSettings are the settings all page kinds share: those of the Page
// and Lettering fieldsets. A kind ignores the ones it does not use (see
// PageKind.UsesCut and UsesTitle).
type PageSettings struct {
	Paper string `json:"paper"` // a Papers ID; "" means DefaultPaper
	Cut   string `json:"cut"`   // a CutModes ID; "" means DefaultCut
	Title string `json:"title"` // printed in a header band at the top
	// Font is the lettering font id of the title (see LetteringFonts); ""
	// or an unknown id means DefaultLetteringFont.
	Font string `json:"font"`
	// ColourIn draws hollow letters (and, for kinds that have them,
	// outlines without fills) to colour in by hand.
	ColourIn bool `json:"colourIn"`
	// Labels are the fixed words kinds print, in the UI language. The app
	// fills them in; the zero value prints English.
	Labels PageLabels `json:"-"`
	// Style is the printable style (StyleClassic or StyleCozy). The app
	// fills it in from its settings; the zero value, or an unknown one,
	// prints Classic.
	Style string `json:"-"`
}

// PageLabels are the fixed words generated pages print, such as month
// names. An empty (or blank) entry, or a list of the wrong length, keeps
// its English default.
type PageLabels struct {
	Months   []string // the 12 month names, January first
	Weekdays []string // the 7 short weekday names, Monday first
	NewMoon  string   // the new moon mark; "New"
	FullMoon string   // the full moon mark; "Full"
	// MapTitle is the visited map's default title; "Places I've been".
	MapTitle string
	// MapVisited is the caption of the visited map's country list;
	// "Countries visited".
	MapVisited string
	// HabitsTitle is the habit tracker's default title, with "{month}"
	// where the month name goes; "Habits · {month}". It is not a format
	// string: only "{month}" is replaced.
	HabitsTitle string
	// QuotesTitle is the quote cards' default title; "Words to keep".
	QuotesTitle string
	// QuotesCredit is the caption of quote card pages holding a Wikiquote
	// quote; "Quotes from Wikiquote (CC BY-SA 4.0)".
	QuotesCredit string
	// RecipeIngredients and RecipeSteps are the column headings of recipe
	// cards; "Ingredients" and "Steps".
	RecipeIngredients string
	RecipeSteps       string
	// RecipeServes and RecipeTime start the parts of a recipe card's meta
	// line, "Serves 4 · Time 30 min"; "Serves" and "Time".
	RecipeServes string
	RecipeTime   string
	// RecipeContinued marks a recipe's continuation cards, in brackets
	// after the title; "continued".
	RecipeContinued string
	// PlantLight, PlantWater, PlantSoil and PlantNotes are the field
	// labels of plant care cards; "Light", "Water", "Soil" and "Notes".
	PlantLight string
	PlantWater string
	PlantSoil  string
	PlantNotes string
	// Conversions are the words of the kitchen conversions page.
	Conversions ConversionLabels
	// Snip is the Cozy hint at the foot of a page of cut-out cards (quote,
	// recipe and plant cards); "snip along the dashes". Trim is the Cozy
	// hint on the frame of every other make page; "trim to your journal
	// along the dashes".
	Snip string
	Trim string
	// TasksTitle is the task list's default title; "Checklist".
	TasksTitle string
	// Language is the language of country names: "es" prints the Spanish
	// ones, anything else the English ones ("en").
	Language string
}

// englishWeekdays are the default short weekday names, Monday first.
var englishWeekdays = []string{"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"}

// resolved returns l trimmed, with every missing label set to its English
// default.
func (l PageLabels) resolved() PageLabels {
	or, list := labelOr, labelList
	months := make([]string, 12)
	for i := range months {
		months[i] = time.Month(i + 1).String()
	}
	return PageLabels{
		Months:       list(l.Months, months),
		Weekdays:     list(l.Weekdays, englishWeekdays),
		NewMoon:      or(l.NewMoon, "New"),
		FullMoon:     or(l.FullMoon, "Full"),
		MapTitle:     or(l.MapTitle, "Places I've been"),
		MapVisited:   or(l.MapVisited, "Countries visited"),
		HabitsTitle:  or(l.HabitsTitle, "Habits · {month}"),
		QuotesTitle:  or(l.QuotesTitle, "Words to keep"),
		QuotesCredit: or(l.QuotesCredit, "Quotes from Wikiquote (CC BY-SA 4.0)"),

		RecipeIngredients: or(l.RecipeIngredients, "Ingredients"),
		RecipeSteps:       or(l.RecipeSteps, "Steps"),
		RecipeServes:      or(l.RecipeServes, "Serves"),
		RecipeTime:        or(l.RecipeTime, "Time"),
		RecipeContinued:   or(l.RecipeContinued, "continued"),
		PlantLight:        or(l.PlantLight, "Light"),
		PlantWater:        or(l.PlantWater, "Water"),
		PlantSoil:         or(l.PlantSoil, "Soil"),
		PlantNotes:        or(l.PlantNotes, "Notes"),
		Conversions:       l.Conversions.resolved(),
		Snip:              or(l.Snip, cozySnipText),
		Trim:              or(l.Trim, cozyTrimText),
		TasksTitle:        or(l.TasksTitle, "Checklist"),
		Language:          nameLanguage(l.Language),
	}
}

// CatalogPageLabels returns the page labels of a UI language: each looked
// up by t under its "pdf.*" key in the app's message catalog (see
// internal/i18n), the month, weekday and ingredient lists split at commas,
// and language as the language of country names. The desktop app and the
// mobile reference data both build their labels here, so they print the
// same words.
func CatalogPageLabels(t func(key string) string, language string) PageLabels {
	return PageLabels{
		Months:       strings.Split(t("pdf.months"), ","),
		Weekdays:     strings.Split(t("pdf.weekdays"), ","),
		NewMoon:      t("pdf.moonNew"),
		FullMoon:     t("pdf.moonFull"),
		MapTitle:     t("pdf.mapTitle"),
		MapVisited:   t("pdf.mapVisited"),
		HabitsTitle:  t("pdf.habitsTitle"),
		QuotesTitle:  t("pdf.quotesTitle"),
		QuotesCredit: t("pdf.quotesCredit"),

		RecipeIngredients: t("pdf.recipeIngredients"),
		RecipeSteps:       t("pdf.recipeSteps"),
		RecipeServes:      t("pdf.recipeServes"),
		RecipeTime:        t("pdf.recipeTime"),
		RecipeContinued:   t("pdf.recipeContinued"),
		PlantLight:        t("pdf.plantLight"),
		PlantWater:        t("pdf.plantWater"),
		PlantSoil:         t("pdf.plantSoil"),
		PlantNotes:        t("pdf.plantNotes"),
		Conversions: ConversionLabels{
			Title:       t("pdf.conversionsTitle"),
			Volume:      t("pdf.conversionVolume"),
			Weight:      t("pdf.conversionWeight"),
			Oven:        t("pdf.conversionOven"),
			CupsToGrams: t("pdf.conversionCupsToGrams"),
			Cup:         t("pdf.conversionCup"),
			Tbsp:        t("pdf.conversionTbsp"),
			Tsp:         t("pdf.conversionTsp"),
			GasMark:     t("pdf.conversionGasMark"),
			FanOven:     t("pdf.conversionFanOven"),
			Ingredients: strings.Split(t("pdf.conversionIngredients"), ","),
		},
		Snip:       t("pdf.snip"),
		Trim:       t("pdf.trim"),
		TasksTitle: t("pdf.tasksTitle"),
		Language:   language,
	}
}

// labelOr is the label s trimmed, or def if that is empty.
func labelOr(s, def string) string {
	if s = strings.TrimSpace(s); s == "" {
		return def
	}
	return s
}

// labelList is the list of labels in, each resolved by labelOr against
// defaults, or defaults if in is not as long.
func labelList(in, defaults []string) []string {
	out := make([]string, len(defaults))
	for i, def := range defaults {
		out[i] = def
		if len(in) == len(defaults) {
			out[i] = labelOr(in[i], def)
		}
	}
	return out
}

// nameLanguage is "es" for Spanish (any case, spaces trimmed) and "en" for
// anything else.
func nameLanguage(s string) string {
	if strings.EqualFold(strings.TrimSpace(s), "es") {
		return "es"
	}
	return "en"
}

// PageKind is a kind of generated page.
type PageKind struct {
	ID      string
	Label   string
	FileTag string // short, file-name-safe name, e.g. for "dotgrid_A5.pdf"
	// UsesCut and UsesTitle are whether the shared cut mode and title
	// apply.
	UsesCut   bool
	UsesTitle bool
	// Defaults are the kind's options with their default values; they
	// marshal to the JSON the UI starts its form from.
	Defaults any
	// decode reads the kind's options from JSON over Defaults and
	// validates them.
	decode func(raw json.RawMessage) (pageDoc, error)
}

// pageDoc is a page kind's decoded, valid options: what it draws.
type pageDoc interface {
	// validate reports an option out of range.
	validate() error
	// pages is how many pages the document has.
	pages() int
	// draw adds the pages to pdf, a document of page-sized pages; title is
	// the shared title (or the kind's default title), "" if none or if the
	// kind does not use it, l the lettering of its title, whose font is
	// added when there is one, and labels the resolved fixed words.
	draw(pdf *pdfDoc, page Page, title string, l lettering, labels PageLabels) error
}

// paperPager is a pageDoc whose page count depends on the paper, such as
// a habit tracker whose rows run over pages; PageCount asks it rather than
// pages.
type paperPager interface {
	// pagesOn is how many pages the document has on page.
	pagesOn(page Page) (int, error)
}

// defaultTitler is a pageDoc that prints a title of its own when the
// shared title is empty, such as a moon calendar's month and year.
type defaultTitler interface {
	// defaultTitle is the title in the resolved labels.
	defaultTitle(labels PageLabels) string
}

// PageKinds lists the page kinds.
var PageKinds = []PageKind{
	{
		ID:        DotGridKind,
		Label:     "Dot grid",
		FileTag:   "dotgrid",
		UsesTitle: true,
		Defaults:  defaultDotGrid,
		decode:    decodeOptions(defaultDotGrid),
	},
	{
		ID:        MoonKind,
		Label:     "Moon calendar",
		FileTag:   "moon",
		UsesTitle: true,
		Defaults:  defaultMoon,
		decode:    decodeMoon,
	},
	{
		ID:        CalendarKind,
		Label:     "Month calendar",
		FileTag:   "calendar",
		UsesTitle: true,
		Defaults:  defaultCalendar,
		decode:    decodeCalendar,
	},
	{
		ID:        HabitsKind,
		Label:     "Habit tracker",
		FileTag:   "habits",
		UsesTitle: true,
		Defaults:  defaultHabits,
		decode:    decodeHabits,
	},
	{
		ID:        QuotesKind,
		Label:     "Quote cards",
		FileTag:   "quotes",
		UsesTitle: true,
		Defaults:  defaultQuotes,
		decode:    decodeQuotes,
	},
	{
		ID:        MapKind,
		Label:     "Visited map",
		FileTag:   "map",
		UsesTitle: true,
		Defaults:  defaultMap,
		decode:    decodeMap,
	},
	{
		ID:       RecipesKind,
		Label:    "Recipe cards",
		FileTag:  "recipes",
		Defaults: defaultRecipes,
		decode:   decodeRecipes,
	},
	{
		ID:        ConversionsKind,
		Label:     "Kitchen conversions",
		FileTag:   "conversions",
		UsesTitle: true,
		Defaults:  defaultConversions,
		decode:    decodeOptions(defaultConversions),
	},
	{
		ID:       PlantsKind,
		Label:    "Plant care cards",
		FileTag:  "plants",
		Defaults: defaultPlants,
		decode:   decodePlants,
	},
	{
		ID:        TasksKind,
		Label:     "Task list",
		FileTag:   "tasks",
		UsesTitle: true,
		Defaults:  defaultTasks,
		decode:    decodeTasks,
	},
}

// PageKindByID returns the page kind with the given ID.
func PageKindByID(id string) (PageKind, error) {
	for _, k := range PageKinds {
		if k.ID == id {
			return k, nil
		}
	}
	return PageKind{}, fmt.Errorf("unknown page kind %q", id)
}

// decodeOptions returns a decoder of options of type T from JSON objects
// over defaults: fields left out keep their default, and no options at all
// (empty or null) give the defaults. Unknown fields, wrong types, anything
// after the object and values that fail validation are errors.
func decodeOptions[T pageDoc](defaults T) func(raw json.RawMessage) (pageDoc, error) {
	return func(raw json.RawMessage) (pageDoc, error) {
		opts := defaults
		if len(bytes.TrimSpace(raw)) > 0 {
			dec := json.NewDecoder(bytes.NewReader(raw))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&opts); err != nil {
				return nil, fmt.Errorf("page options: %w", err)
			}
			if _, err := dec.Token(); !errors.Is(err, io.EOF) {
				return nil, errors.New("page options: unexpected data after the options")
			}
		}
		if err := opts.validate(); err != nil {
			return nil, err
		}
		return opts, nil
	}
}

// preparePage looks up kind and checks the shared settings and options,
// returning the paper and the decoded options.
func preparePage(kind string, s PageSettings, options json.RawMessage) (PageKind, Paper, pageDoc, error) {
	k, err := PageKindByID(kind)
	if err != nil {
		return PageKind{}, Paper{}, nil, err
	}
	paper, err := PaperByID(s.Paper)
	if err != nil {
		return PageKind{}, Paper{}, nil, err
	}
	// Like the print formats, every kind rejects an unknown cut mode, even
	// one it ignores.
	if _, err := CutModeByID(s.Cut); err != nil {
		return PageKind{}, Paper{}, nil, err
	}
	doc, err := k.decode(options)
	if err != nil {
		return PageKind{}, Paper{}, nil, err
	}
	return k, paper, doc, nil
}

// PageCount returns how many pages the page kind draws with the shared
// settings s and its options, a JSON object (empty for the defaults). It
// returns an error for an unknown kind, setting or option.
func PageCount(kind string, s PageSettings, options json.RawMessage) (int, error) {
	_, paper, doc, err := preparePage(kind, s, options)
	if err != nil {
		return 0, err
	}
	if p, ok := doc.(paperPager); ok {
		return p.pagesOn(paper.Page)
	}
	return doc.pages(), nil
}

// BuildPage writes a PDF of the page kind, with the shared settings s and
// its options, a JSON object (empty for the defaults), to w. If the kind,
// a setting or an option is invalid, it returns an error and writes
// nothing.
func BuildPage(w io.Writer, kind string, s PageSettings, options json.RawMessage) error {
	pdf, err := buildPage(kind, s, options)
	if err != nil {
		return err
	}
	// Render in memory first so a failure leaves w untouched.
	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return fmt.Errorf("write PDF: %w", err)
	}
	_, err = w.Write(buf.Bytes())
	return err
}

// buildPage draws the document BuildPage writes.
func buildPage(kind string, s PageSettings, options json.RawMessage) (*pdfDoc, error) {
	k, paper, doc, err := preparePage(kind, s, options)
	if err != nil {
		return nil, err
	}
	labels := s.Labels.resolved()
	title := ""
	if k.UsesTitle {
		// The header's own rules: trimmed, runs of spaces collapsed.
		title = Options{Header: s.Title}.header()
		if d, ok := doc.(defaultTitler); ok && title == "" {
			title = Options{Header: d.defaultTitle(labels)}.header()
		}
	}
	l := newLettering(s.Font, s.ColourIn)
	pdf := newPDF(paper.Page)
	pdf.style = normStyle(s.Style)
	pdf.snip, pdf.trim = labels.Snip, labels.Trim
	if title != "" {
		if err := l.add(pdf); err != nil {
			return nil, err
		}
	}
	if err := doc.draw(pdf, paper.Page, title, l, labels); err != nil {
		return nil, err
	}
	if err := pdf.Error(); err != nil {
		return nil, err
	}
	return pdf, nil
}

// Cozy make pages. Each kind Cozy restyles draws its content in its own
// cozy drawer and dresses the page with drawCozyPage: the dashed rounded
// page frame inside the margins, the snip hint on its bottom edge, the
// title with what its look sets behind and beside it, and the look's
// ornaments on the frame's edges. Everything sits in free space: the
// title band around the text, and the margins between the frame and the
// content, which keeps MinMargin clear.

// pageTitle is a page title as drawPageTitle lays it out: its band, its
// line, and the line box of the text, centred in the band.
type pageTitle struct {
	Band Box
	Line headerLine
	Text Box
}

// layoutPageTitle lays out title, which is not empty, on page in the
// lettering l, whose font must be added, as drawPageTitle draws it.
func layoutPageTitle(pdf *pdfDoc, page Page, title string, l lettering) pageTitle {
	band := dotGridTitleBand(page)
	line := fitHeader(pdf, l, title, band.W)
	l.setFont(pdf, line.Size)
	w := pdf.GetStringWidth(line.Text)
	h := lineHeight(line.Size)
	return pageTitle{
		Band: band,
		Line: line,
		Text: Box{X: band.X + (band.W-w)/2, Y: band.Y + (band.H-h)/2, W: w, H: h},
	}
}

// cozyTitleDeco is what a Cozy page sets behind and beside its title.
type cozyTitleDeco struct {
	Back   Box      // a pill or ribbon behind the text; none if W is 0
	Ribbon bool     // Back is a notched ribbon, not a pill
	Tone   cozyTone // Back's tone
	Orns   []cozyOrn
}

// cozyPageLook is how a Cozy page kind dresses its title and frame.
type cozyPageLook struct {
	// Title places the title's deco from its layout.
	Title func(t pageTitle) cozyTitleDeco
	// Edge places the ornaments on the edges of the page frame.
	Edge func(frame Box) []cozyOrn
}

// cozyLooks are the looks of the kinds Cozy restyles, by kind ID. Quote
// cards have no page frame (see drawCozyCardsPage), nor do recipe and
// plant cards except at page size.
var cozyLooks = map[string]cozyPageLook{
	CalendarKind:    {Title: calendarTitleDeco, Edge: calendarEdge},
	HabitsKind:      {Title: habitsTitleDeco, Edge: habitsEdge},
	MoonKind:        {Title: moonTitleDeco, Edge: moonEdge},
	DotGridKind:     {Title: dotGridTitleDeco, Edge: dotGridEdge},
	ConversionsKind: {Title: conversionsTitleDeco, Edge: conversionsEdge},
	QuotesKind:      {Title: quotesTitleDeco, Edge: noEdge},
	MapKind:         {Title: mapTitleDeco, Edge: mapEdge},
	RecipesKind:     {Title: noTitleDeco, Edge: recipesEdge},
	PlantsKind:      {Title: noTitleDeco, Edge: plantsEdge},
	// A task list is dressed as the month calendar.
	TasksKind: {Title: calendarTitleDeco, Edge: calendarEdge},
}

// noTitleDeco is the title deco of a kind with no title: none.
func noTitleDeco(pageTitle) cozyTitleDeco { return cozyTitleDeco{} }

// noEdge is the frame ornaments of a kind with no page frame: none.
func noEdge(Box) []cozyOrn { return nil }

// Cozy page settings, mm.
const (
	pageTapeW       = 16.0 // tape on the frame's edges
	pageTapeH       = 4.0
	pageFlowerSize  = 5.6 // a flower on the frame's side, in the margin
	titleTapeW      = 15.0
	titleTapeH      = 4.0
	titleDoodle     = 5.0 // doodles beside a title
	titleSmallSpark = 3.0
	titleBackPadY   = 1.2 // between the title text and its pill or ribbon
	titlePillPadX   = 4.0
	titleRibbonPadX = 7.0
	titleNotch      = 3.0 // depth of a ribbon's notches
)

// drawCozyPage draws what a Cozy page adds around its content: the page
// frame with the snip hint on its bottom edge, then, when there is a
// title, the look's back, the title as drawPageTitle draws it and the
// ornaments beside it, and last the ornaments on the frame's edges. In
// Colour-in the ornaments are outlines.
func drawCozyPage(pdf *pdfDoc, page Page, title string, l lettering, look cozyPageLook) error {
	frame := cozyPageFrame(page)
	cozyFrame(pdf, frame, cozyFrameR)
	hint, err := drawCozyFrameSnip(pdf, frame)
	if err != nil {
		return err
	}
	drawCozyTitle(pdf, page, title, l, look)
	drawOrns(pdf, edgesClearOf(look.Edge(frame), hint), l.colourIn)
	return pdf.Error()
}

// edgesClearOf returns the edge ornaments of edges that do not meet the
// hint box (none for no hint): a long hint, in another language, takes
// the place of a tape on the bottom edge.
func edgesClearOf(edges []cozyOrn, hint Box) []cozyOrn {
	var out []cozyOrn
	for _, o := range edges {
		if hint == (Box{}) || !boxesMeet(o.box(), hint) {
			out = append(out, o)
		}
	}
	return out
}

// drawCozyCardsPage draws what a Cozy page of cut-out cards adds around
// them: each card has its own cut frame, so there is no page frame; the
// snip hint sits centred in the bottom margin, and the title, when there
// is one, is dressed as drawCozyPage dresses it.
func drawCozyCardsPage(pdf *pdfDoc, page Page, title string, l lettering, look cozyPageLook) error {
	if err := cozySnip(pdf, page, pdf.snipHint()); err != nil {
		return err
	}
	drawCozyTitle(pdf, page, title, l, look)
	return pdf.Error()
}

// drawCozyTitle draws title, when it is not empty, as drawPageTitle draws
// it, over the back look sets behind it and with the ornaments look sets
// beside it.
func drawCozyTitle(pdf *pdfDoc, page Page, title string, l lettering, look cozyPageLook) {
	if title == "" {
		return
	}
	t := layoutPageTitle(pdf, page, title, l)
	d := look.Title(t)
	if d.Back.W > 0 {
		if d.Ribbon {
			cozyRibbon(pdf, d.Back, titleNotch, d.Tone, l.colourIn)
		} else {
			cozyPill(pdf, d.Back, d.Tone, l.colourIn)
		}
	}
	drawHeader(pdf, l, t.Band, t.Line)
	drawOrns(pdf, d.Orns, l.colourIn)
}

// cozyFrameSnip is the box of the snip hint, its text textW wide, centred
// on the bottom edge of the page frame, and whether it fits there: inside
// the bottom margin, clear of the content, and along the straight part of
// the edge.
func cozyFrameSnip(frame Box, textW float64) (Box, bool) {
	b := cozySnipBox(frame.X+frame.W/2, frame.Y+frame.H, textW)
	bottomMargin := Box{X: frame.X + cozyFrameR, Y: frame.Y + frame.H - (MinMargin - cozyPageInset), W: frame.W - 2*cozyFrameR}
	bottomMargin.H = frame.Y + frame.H + cozyPageInset - bottomMargin.Y
	return b, boxInside(b, bottomMargin)
}

// drawCozyFrameSnip draws the trim hint (see pdfDoc.trimHint) on the
// bottom edge of frame, when it fits there, and returns its box (zero
// when it does not fit).
func drawCozyFrameSnip(pdf *pdfDoc, frame Box) (Box, error) {
	text := pdf.trimHint()
	if err := addLetteringFont(pdf, LetteringFont(cozyHandFont)); err != nil {
		return Box{}, err
	}
	f := pdf.font
	pdf.SetFont(cozyHandFont, "", cozySnipPt)
	textW := pdf.GetStringWidth(text)
	if f.family != "" {
		pdf.SetFont(f.family, f.style, f.size)
	}
	b, ok := cozyFrameSnip(frame, textW)
	if !ok {
		return Box{}, nil
	}
	return b, cozySnipAt(pdf, b.X+b.W/2, b.Y+b.H/2, text, true)
}

// titleBack is the box behind text t, padX wider each side and
// titleBackPadY taller each way but no taller than the band, and whether
// it fits in the band.
func titleBack(t pageTitle, padX float64) (Box, bool) {
	padY := min(titleBackPadY, (t.Band.H-t.Text.H)/2)
	b := Box{X: t.Text.X - padX, Y: t.Text.Y - padY, W: t.Text.W + 2*padX, H: t.Text.H + 2*padY}
	return b, padY >= 0 && boxInside(b, t.Band)
}

// edgeTape is washi tape on the top (top) or bottom edge of frame,
// centred at x and turned deg.
func edgeTape(frame Box, x float64, top bool, deg float64, tone cozyTone) cozyOrn {
	y := frame.Y
	if !top {
		y += frame.H
	}
	return tapeOrn(cozyTape{X: x, Y: y, W: pageTapeW, H: pageTapeH, Deg: deg}, tone)
}

// edgeDoodle is doodle d on a white disc on the left (left) or right side
// of frame, centred at y.
func edgeDoodle(frame Box, d cozyDoodle, y float64, left bool, tone cozyTone) cozyOrn {
	x := frame.X + frame.W
	if left {
		x = frame.X
	}
	return doodleOrn(d, pageFlowerSize, tone, true).at(x, y)
}
