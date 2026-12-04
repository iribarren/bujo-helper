//go:build !windows && !darwin

package userdirs

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPictures(t *testing.T) {
	home := t.TempDir()
	tests := []struct {
		name string
		file string // user-dirs.dirs content; "" means no file
		want string
	}{
		{"no file", "", filepath.Join(home, "Pictures")},
		{"localised", "# comment\nXDG_MUSIC_DIR=\"$HOME/Música\"\nXDG_PICTURES_DIR=\"$HOME/Imágenes\"\n", filepath.Join(home, "Imágenes")},
		{"absolute", "XDG_PICTURES_DIR=\"/data/photos\"\n", "/data/photos"},
		{"spaces around", "  XDG_PICTURES_DIR = \"$HOME/My Pictures\"  \n", filepath.Join(home, "My Pictures")},
		{"escaped characters", `XDG_PICTURES_DIR="$HOME/a \"b\" \$c \\d"`, filepath.Join(home, `a "b" $c \d`)},
		{"home itself", "XDG_PICTURES_DIR=\"$HOME/\"\n", home},
		{"last entry wins", "XDG_PICTURES_DIR=\"$HOME/One\"\nXDG_PICTURES_DIR=\"$HOME/Two\"\n", filepath.Join(home, "Two")},
		{"commented out", "#XDG_PICTURES_DIR=\"$HOME/Imágenes\"\n", filepath.Join(home, "Pictures")},
		{"entry missing", "XDG_MUSIC_DIR=\"$HOME/Música\"\n", filepath.Join(home, "Pictures")},
		{"relative path", "XDG_PICTURES_DIR=\"Imágenes\"\n", filepath.Join(home, "Pictures")},
		{"other variable", "XDG_PICTURES_DIR=\"$HOMER/x\"\n", filepath.Join(home, "Pictures")},
		{"not quoted", "XDG_PICTURES_DIR=$HOME/Imágenes\n", filepath.Join(home, "Pictures")},
		{"empty", "XDG_PICTURES_DIR=\"\"\n", filepath.Join(home, "Pictures")},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			config := t.TempDir()
			t.Setenv("HOME", home)
			t.Setenv("XDG_CONFIG_HOME", config)
			if tt.file != "" {
				if err := os.WriteFile(filepath.Join(config, "user-dirs.dirs"), []byte(tt.file), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			got, err := Pictures()
			if err != nil || got != tt.want {
				t.Errorf("Pictures() = %q, %v; want %q", got, err, tt.want)
			}
		})
	}
}

func TestPicturesReadsDotConfigByDefault(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", "")
	if err := os.Mkdir(filepath.Join(home, ".config"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".config", "user-dirs.dirs"), []byte("XDG_PICTURES_DIR=\"$HOME/Bilder\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := Pictures(); err != nil || got != filepath.Join(home, "Bilder") {
		t.Errorf("Pictures() = %q, %v; want %q", got, err, filepath.Join(home, "Bilder"))
	}
}

func TestPicturesWithoutHome(t *testing.T) {
	t.Setenv("HOME", "")
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	if got, err := Pictures(); err == nil {
		t.Errorf("Pictures() = %q, want an error", got)
	}
}
