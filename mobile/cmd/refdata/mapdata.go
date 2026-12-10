package main

import (
	"errors"
	"fmt"
	"strings"

	"bujo-helper/internal/sheet"
)

// The visited map's reference data: what the embedded country file holds,
// each region's view and where the projections put points.

// mapKey is the key the tablet stores a visited country under: its ISO 3166
// alpha-3 code, or its English name where Natural Earth has no code.
func mapKey(c *sheet.MapCountry) string {
	if c.ISO3 != "" {
		return c.ISO3
	}
	return c.NameEN
}

// mapCountriesTSV lists the countries in file order with their key, codes,
// continent, English and Spanish names, every name joined by "|", ring and
// point count (rings are closed, so a ring counts its first point twice),
// and bounds in degrees.
func mapCountriesTSV() (string, error) {
	countries, err := sheet.MapCountries()
	if err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("key\tiso2\tiso3\tcontinent\tnameEN\tnameES\tnames\trings\tpoints\tminLon\tminLat\tmaxLon\tmaxLat\n")
	keys := map[string]bool{}
	for _, c := range countries {
		key := mapKey(c)
		if keys[key] {
			return "", fmt.Errorf("two countries have the key %q", key)
		}
		keys[key] = true
		fields := append([]string{key, c.ISO2, c.ISO3, c.Continent, c.NameEN, c.NameES}, c.Names...)
		for _, f := range fields {
			if strings.ContainsAny(f, "\t\n|") {
				return "", fmt.Errorf("%s: %q holds a tab, a new line or a bar", c.NameEN, f)
			}
		}
		points := 0
		for _, ring := range c.Rings {
			points += len(ring)
		}
		fmt.Fprintf(&b, "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%d\t%d\t%s\t%s\t%s\t%s\n", key, c.ISO2, c.ISO3, c.Continent, c.NameEN, c.NameES,
			strings.Join(c.Names, "|"), len(c.Rings), points, num(c.Min.Lon), num(c.Min.Lat), num(c.Max.Lon), num(c.Max.Lat))
	}
	return b.String(), nil
}

// mapViewsTSV lists each region's centre and lon/lat box, the bounds of
// its view in projected units, the number of points on its boundary and on
// its outline, and the boundary's point a third of the way along.
func mapViewsTSV() string {
	var b strings.Builder
	b.WriteString("region\tcentreLon\tcentreLat\tminLon\tmaxLon\tminLat\tmaxLat\tminX\tminY\tmaxX\tmaxY\tboundary\toutline\tthirdLon\tthirdLat\n")
	for _, region := range sheet.MapRegions {
		r := sheet.MapRegionViews()[region]
		v := sheet.NewMapView(region)
		boundary := v.Boundary()
		third := boundary[len(boundary)/3]
		fmt.Fprintf(&b, "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%.10f\t%.10f\t%.10f\t%.10f\t%d\t%d\t%s\t%s\n", region,
			num(r.Centre.Lon), num(r.Centre.Lat), num(r.MinLon), num(r.MaxLon), num(r.MinLat), num(r.MaxLat),
			v.MinX, v.MinY, v.MaxX, v.MaxY, len(boundary), len(v.Outline()), num(third.Lon), num(third.Lat))
	}
	return b.String()
}

// mapGridStep is the step of the lon/lat grid the projections are written
// for, in degrees: every point from 180° W to 180° E and from 75° S to
// 75° N.
const mapGridStep = 15

// mapGridTSV projects the grid in each region's view, with the great-circle
// distance from the region's centre (the origin for the world) and the
// longitude moved 190° east and 190° west and wrapped into [-180, 180).
func mapGridTSV() string {
	var b strings.Builder
	b.WriteString("region\tlon\tlat\tx\ty\tdistance\twrapEast\twrapWest\n")
	for _, region := range sheet.MapRegions {
		v := sheet.NewMapView(region)
		centre := sheet.MapRegionViews()[region].Centre
		for lat := -75.0; lat <= 75; lat += mapGridStep {
			for lon := -180.0; lon <= 180; lon += mapGridStep {
				p := sheet.LonLat{Lon: lon, Lat: lat}
				x, y := v.Project(p)
				fmt.Fprintf(&b, "%s\t%s\t%s\t%.10f\t%.10f\t%.10f\t%s\t%s\n", region, num(lon), num(lat), x, y,
					sheet.AngularDistance(centre, p), num(sheet.WrapLon(lon+190)), num(sheet.WrapLon(lon-190)))
			}
		}
	}
	return b.String()
}

// mapRingsTSV lists, for each region and each country, how many of its
// rings the view keeps and where the view projects three points of its
// first ring: the first, a third of the way along and two thirds.
func mapRingsTSV() (string, error) {
	countries, err := sheet.MapCountries()
	if err != nil {
		return "", err
	}
	var b strings.Builder
	b.WriteString("region\tkey\trings\tkept\tx0\ty0\tx1\ty1\tx2\ty2\n")
	for _, region := range sheet.MapRegions {
		v := sheet.NewMapView(region)
		for _, c := range countries {
			if len(c.Rings) == 0 {
				return "", errors.New(c.NameEN + " has no rings")
			}
			kept := 0
			for _, ring := range c.Rings {
				if v.KeepRing(ring) {
					kept++
				}
			}
			ring := c.Rings[0]
			fmt.Fprintf(&b, "%s\t%s\t%d\t%d", region, mapKey(c), len(c.Rings), kept)
			for _, i := range []int{0, len(ring) / 3, 2 * len(ring) / 3} {
				x, y := v.Project(ring[i])
				fmt.Fprintf(&b, "\t%.10f\t%.10f", x, y)
			}
			b.WriteString("\n")
		}
	}
	return b.String(), nil
}
