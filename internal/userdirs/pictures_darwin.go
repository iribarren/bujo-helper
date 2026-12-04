package userdirs

import (
	"os"
	"path/filepath"
)

// Pictures returns ~/Pictures, the folder's name on disk in every language.
func Pictures() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Pictures"), nil
}
