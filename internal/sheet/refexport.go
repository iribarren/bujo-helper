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
