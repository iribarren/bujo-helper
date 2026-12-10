package sheet

import "time"

// Exported views of the moon maths for mobile/cmd/refdata, which writes the
// reference data a port of it is tested against. They have no logic of
// their own.

// The moon types under exported names. Their fields and String method are
// exported already.
type (
	// MoonEvent is a moon phase a calendar marks: none, new or full.
	MoonEvent = moonEvent
	// MoonEventTime is a new or full moon and its time, in UTC.
	MoonEventTime = moonEventTime
	// MoonDay is one calendar day of a moon calendar.
	MoonDay = moonDay
)

// The moon events under exported names.
const (
	NoMoonEvent   = noMoonEvent
	NewMoonEvent  = newMoonEvent
	FullMoonEvent = fullMoonEvent
)

// MoonPhaseJDE is moonPhaseJDE.
func MoonPhaseJDE(k float64) float64 { return moonPhaseJDE(k) }

// DeltaT is deltaT.
func DeltaT(y float64) float64 { return deltaT(y) }

// MoonPhaseTime is moonPhaseTime.
func MoonPhaseTime(k float64) time.Time { return moonPhaseTime(k) }

// MoonLunationAt is lunationAt.
func MoonLunationAt(t time.Time) float64 { return lunationAt(t) }

// MoonPhaseAt is moonPhaseAt.
func MoonPhaseAt(t time.Time) float64 { return moonPhaseAt(t) }

// MoonEvents is moonEvents.
func MoonEvents(from, to time.Time) []MoonEventTime { return moonEvents(from, to) }

// MoonMonth is moonMonth.
func MoonMonth(year int, month time.Month, loc *time.Location) []MoonDay {
	return moonMonth(year, month, loc)
}

// Exported views of the page layouts and the map for mobile/cmd/refdata, in
// the same way. A function that measures text takes the measure as a plain
// func, so the data can be made with a deterministic stand-in for the
// fonts, which the port is then tested with too.

// MeasureText is the width of text in mm, in the bold or regular face at pt
// points.
type MeasureText = func(text string, bold bool, pt float64) float64

// DotGrid is the dots of a dot grid page: Columns × Rows, Pitch apart, the
// first one's centre at (X, Y).
type DotGrid = dotGrid

// NewDotGrid is newDotGrid.
func NewDotGrid(page Page, pitch float64, title bool) DotGrid { return newDotGrid(page, pitch, title) }

// ConversionsSheet is what a kitchen conversions page draws below its
// title.
type ConversionsSheet = conversionsSheet

// ConversionsPageSheet is ConversionsOptions.sheet in the default
// lettering: headings are measured by lm and cells by tm.
func ConversionsPageSheet(page Page, labels PageLabels, lm, tm MeasureText) ConversionsSheet {
	return ConversionsOptions{}.sheet(page, newLettering("", false), lm, tm, labels)
}

// PlantFieldLines is plantFieldLines.
func PlantFieldLines(n int) [4]int { return plantFieldLines(n) }

// HabitsLayout is the geometry of a habit tracker page.
type HabitsLayout = habitsLayout

// GridSheet is the boxes, texts and lines of a calendar or tracker page.
type GridSheet = gridSheet

// HabitsPageLayout is HabitsOptions.layout, with o's habits as they print.
func HabitsPageLayout(o HabitsOptions, page Page, measure MeasureText) HabitsLayout {
	return o.layout(page, measure)
}

// HabitsPageSheets is HabitsOptions.sheets, with o's habits as they print.
func HabitsPageSheets(o HabitsOptions, page Page, measure MeasureText) []GridSheet {
	return o.sheets(page, measure)
}

// The map's types, projections and views under exported names.
type (
	// LonLat is a geographic point in degrees.
	LonLat = lonLat
	// MapCountry is one country of the embedded map.
	MapCountry = mapCountry
	// MapRegionView is a region's centre and lon/lat box.
	MapRegionView = mapRegionView
	// MapView is a region's projection and the rectangle it shows.
	MapView = mapView
)

// MapCountries is mapCountries.
func MapCountries() ([]*MapCountry, error) { return mapCountries() }

// NaturalEarth is naturalEarth.
func NaturalEarth(p LonLat) (x, y float64) { return naturalEarth(p) }

// Laea is laea.
func Laea(c, p LonLat) (x, y float64) { return laea(c, p) }

// WrapLon is wrapLon.
func WrapLon(lon float64) float64 { return wrapLon(lon) }

// AngularDistance is angularDistance.
func AngularDistance(a, b LonLat) float64 { return angularDistance(a, b) }

// MapRegionViews is mapRegionViews.
func MapRegionViews() map[string]MapRegionView { return mapRegionViews }

// NewMapView is newMapView.
func NewMapView(region string) MapView { return newMapView(region) }

// Project is project.
func (v mapView) Project(p LonLat) (x, y float64) { return v.project(p) }

// KeepRing is keepRing.
func (v mapView) KeepRing(ring []LonLat) bool { return v.keepRing(ring) }

// Boundary is boundary.
func (v mapView) Boundary() []LonLat { return v.boundary() }

// Outline is outline.
func (v mapView) Outline() []LonLat { return v.outline() }
