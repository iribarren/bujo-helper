package main

import (
	"fmt"
	"strings"
	"time"
	_ "time/tzdata" // the zones below come from the program, not from the machine

	"bujo-helper/internal/sheet"
)

// The moon reference data: every new and full moon of these years, and the
// day-by-day phase of the months of these.
const (
	moonEventsFirstYear = 1900
	moonEventsLastYear  = 2100
	moonDaysFirstYear   = 2024
	moonDaysLastYear    = 2030
)

// moonZones are the zones the daily phases are written for: UTC, and one
// east of the date line with daylight saving, +12 in winter and +13 in
// summer, where a local date is often the next one in UTC.
var moonZones = []string{"UTC", "Pacific/Auckland"}

// moonEventsTSV lists the true new and full moons from 1 January of
// moonEventsFirstYear to the end of moonEventsLastYear: the lunation k (an
// integer for a new moon, and a half more for the full moon after it), the
// event ("new" or "full"), the Julian Ephemeris Day with 9 decimals, and the
// time as Unix seconds (moonPhaseTime rounds to whole seconds).
func moonEventsTSV() (string, error) {
	var b strings.Builder
	b.WriteString("k\tevent\tjde\tunix\n")
	from := time.Date(moonEventsFirstYear, 1, 1, 0, 0, 0, 0, time.UTC)
	to := time.Date(moonEventsLastYear+1, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, e := range sheet.MoonEvents(from, to) {
		k := sheet.MoonLunationAt(e.Time)
		if e.Event == sheet.FullMoonEvent {
			k += 0.5
		}
		if !sheet.MoonPhaseTime(k).Equal(e.Time) {
			return "", fmt.Errorf("%v of %s is not the moon of lunation %v", e.Event, e.Time.Format(time.DateTime), k)
		}
		fmt.Fprintf(&b, "%.1f\t%s\t%.9f\t%d\n", k, e.Event, sheet.MoonPhaseJDE(k), e.Time.Unix())
	}
	return b.String(), nil
}

// moonDaysTSV lists every day of every month from moonDaysFirstYear to
// moonDaysLastYear in each of moonZones: the zone, year, month, day, the
// phase at local noon with 12 decimals, and the event on that local date
// ("none", "new" or "full").
func moonDaysTSV() (string, error) {
	var b strings.Builder
	b.WriteString("zone\tyear\tmonth\tday\tphase\tevent\n")
	for _, zone := range moonZones {
		loc, err := time.LoadLocation(zone)
		if err != nil {
			return "", err
		}
		for year := moonDaysFirstYear; year <= moonDaysLastYear; year++ {
			for month := time.January; month <= time.December; month++ {
				for _, d := range sheet.MoonMonth(year, month, loc) {
					fmt.Fprintf(&b, "%s\t%d\t%d\t%d\t%.12f\t%s\n", zone, year, int(month), d.Day, d.Phase, d.Event)
				}
			}
		}
	}
	return b.String(), nil
}
