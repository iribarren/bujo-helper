package gallery

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// pngHeader returns a PNG that holds only a header claiming w x h pixels:
// enough for image.DecodeConfig, no pixel data.
func pngHeader(w, h uint32) []byte {
	var b bytes.Buffer
	b.WriteString("\x89PNG\r\n\x1a\n")
	chunk := func(typ string, data []byte) {
		binary.Write(&b, binary.BigEndian, uint32(len(data)))
		body := append([]byte(typ), data...)
		b.Write(body)
		binary.Write(&b, binary.BigEndian, crc32.ChecksumIEEE(body))
	}
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 6 // 8-bit RGBA
	chunk("IHDR", ihdr)
	chunk("IEND", nil)
	return b.Bytes()
}

// Images over the handler's pixel limit get no thumbnail, like unreadable
// files; those at the limit still do.
func TestThumbsRefuseOversizedImages(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeImage(t, dir, "at-limit.png", 100, 100)
	writeImage(t, dir, "wide.jpg", 101, 100)
	writeImage(t, dir, "tall.png", 50, 201)
	covers, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	th := NewThumbs()
	th.maxPixels = 100 * 100
	th.Allow(covers)
	want := map[string]int{"at-limit.png": http.StatusOK, "wide.jpg": http.StatusNotFound, "tall.png": http.StatusNotFound}
	for _, c := range covers {
		if rec := get(th, c.Path); rec.Code != want[c.Name] {
			t.Errorf("%s (%d x %d): status %d, want %d", c.Name, c.Width, c.Height, rec.Code, want[c.Name])
		}
	}
}

// A file whose header claims a huge image is refused from the header
// alone, with the real limit. The full decode would fail too (there is no
// pixel data), so the test checks makeThumb's error, not just the 404.
func TestThumbsRefuseHugeHeaders(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "huge.png")
	if err := os.WriteFile(path, pngHeader(100_000, 100_000), 0o644); err != nil {
		t.Fatal(err)
	}
	covers, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(covers) != 1 {
		t.Fatalf("listed %d covers, want the huge one", len(covers))
	}
	th := NewThumbs()
	th.Allow(covers)
	if th.maxPixels != defaultMaxThumbPixels {
		t.Errorf("default limit %d, want %d", th.maxPixels, defaultMaxThumbPixels)
	}
	if rec := get(th, path); rec.Code != http.StatusNotFound {
		t.Errorf("status %d, want 404", rec.Code)
	}
	_, err = makeThumb(path, th.maxPixels)
	want := "100000 x 100000 image is over 50000000 pixels"
	if err == nil || err.Error() != want {
		t.Errorf("makeThumb error %v, want %q", err, want)
	}
}

// Downloaded covers are allowed one path at a time, on top of the Print
// gallery's listings: neither drops the other's paths, and a file in the
// same folder that nobody allowed stays refused.
func TestThumbsAllowPathsKeepsTheGalleryPaths(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	listed := writeImage(t, dir, "listed.png", 20, 30)
	covers, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	downloaded := writeImage(t, dir, "downloaded.jpg", 20, 30)
	other := writeImage(t, dir, "other.jpg", 20, 30)

	th := NewThumbs()
	th.Allow(covers)
	th.AllowPaths(downloaded)
	th.Allow(nil)
	for path, want := range map[string]int{listed: http.StatusOK, downloaded: http.StatusOK, other: http.StatusNotFound} {
		if rec := get(th, path); rec.Code != want {
			t.Errorf("%s: status %d, want %d", filepath.Base(path), rec.Code, want)
		}
	}
	th.AllowPaths("")
	if rec := get(th, ""); rec.Code != http.StatusNotFound {
		t.Errorf("empty path: status %d, want 404", rec.Code)
	}
}

// AllowPaths keeps only the most recent paths: the oldest leave the set
// (and the cache) once the bound is reached, and allowing a path again makes
// it the newest. Gallery paths do not count towards the bound.
func TestThumbsAllowPathsIsBounded(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	listed := writeImage(t, dir, "listed.png", 20, 30)
	covers, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, name := range []string{"a.jpg", "b.jpg", "c.jpg", "d.jpg"} {
		paths = append(paths, writeImage(t, dir, name, 20, 30))
	}

	th := NewThumbs()
	if th.maxRecent != defaultMaxRecent || defaultMaxRecent != 500 {
		t.Errorf("default bound %d (%d), want 500", th.maxRecent, defaultMaxRecent)
	}
	th.maxRecent = 3
	th.Allow(covers)
	th.AllowPaths(paths[0], paths[1], paths[2])
	if rec := get(th, paths[0]); rec.Code != http.StatusOK {
		t.Fatalf("a.jpg before the bound: status %d", rec.Code)
	}
	th.AllowPaths(paths[0]) // a is the newest again; b is now the oldest
	th.AllowPaths(paths[3]) // b leaves
	want := map[string]int{listed: http.StatusOK, paths[0]: http.StatusOK, paths[1]: http.StatusNotFound, paths[2]: http.StatusOK, paths[3]: http.StatusOK}
	for path, code := range want {
		if rec := get(th, path); rec.Code != code {
			t.Errorf("%s: status %d, want %d", filepath.Base(path), rec.Code, code)
		}
	}
	th.AllowPaths(paths[1]) // c leaves
	th.AllowPaths(paths[2]) // and a, whose thumbnail is dropped
	th.mu.Lock()
	_, cached := th.cache[paths[0]]
	n := len(th.recent)
	th.mu.Unlock()
	if cached {
		t.Error("a.jpg is still cached after leaving the set")
	}
	if n != 3 {
		t.Errorf("%d recent paths, want 3", n)
	}
	if rec := get(th, listed); rec.Code != http.StatusOK {
		t.Errorf("listed.png: status %d, want 200 (gallery paths stay)", rec.Code)
	}
}

// A path both in a gallery listing and among the recent downloads stays
// served, with its cached thumbnail kept, when it leaves the recent paths:
// the gallery still lists it.
func TestThumbsAllowPathsKeepsAListedPathEvictedFromTheRecent(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	both := writeImage(t, dir, "both.png", 20, 30)
	covers, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	newer := writeImage(t, dir, "newer.jpg", 20, 30)

	th := NewThumbs()
	th.maxRecent = 1
	th.Allow(covers)
	th.AllowPaths(both)
	if rec := get(th, both); rec.Code != http.StatusOK {
		t.Fatalf("both.png before eviction: status %d", rec.Code)
	}
	th.AllowPaths(newer) // both.png leaves the recent paths
	th.mu.Lock()
	recent := slices.Clone(th.recent)
	_, cached := th.cache[both]
	th.mu.Unlock()
	if slices.Contains(recent, both) {
		t.Fatalf("recent paths %v still hold both.png", recent)
	}
	if !cached {
		t.Error("both.png lost its cached thumbnail, though the gallery lists it")
	}
	if rec := get(th, both); rec.Code != http.StatusOK {
		t.Errorf("both.png after eviction: status %d, want 200", rec.Code)
	}
}
