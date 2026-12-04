//go:build !windows && !darwin

package userdirs

import (
	"os"
	"path/filepath"
	"strings"
)

// Pictures returns XDG_PICTURES_DIR from the user-dirs.dirs file, or
// ~/Pictures when the file is missing or has no valid entry.
func Pictures() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if config, err := os.UserConfigDir(); err == nil {
		if data, err := os.ReadFile(filepath.Join(config, "user-dirs.dirs")); err == nil {
			if dir := lookup(string(data), "XDG_PICTURES_DIR", home); dir != "" {
				return dir, nil
			}
		}
	}
	return filepath.Join(home, "Pictures"), nil
}

// lookup returns the folder of the last valid key entry in data, the content
// of a user-dirs.dirs file, or "". An entry is KEY="$HOME/folder" or
// KEY="/folder", where a backslash escapes the next character.
func lookup(data, key, home string) string {
	dir := ""
	for line := range strings.Lines(data) {
		name, value, _ := strings.Cut(line, "=")
		if strings.TrimSpace(name) != key {
			continue
		}
		value, ok := strings.CutPrefix(strings.TrimSpace(value), `"`)
		if !ok {
			continue
		}
		base := ""
		if rest, ok := strings.CutPrefix(value, "$HOME"); ok {
			base, value = home, rest
		}
		path, ok := unquote(value)
		if !ok || !strings.HasPrefix(path, "/") && (base == "" || path != "") {
			continue
		}
		dir = filepath.Join(base, path)
	}
	return dir
}

// unquote returns s up to its closing double quote, with the backslash escapes
// resolved. It reports false when there is no closing quote.
func unquote(s string) (string, bool) {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '"':
			return b.String(), true
		case '\\':
			i++
			if i == len(s) {
				return "", false
			}
		}
		b.WriteByte(s[i])
	}
	return "", false
}
