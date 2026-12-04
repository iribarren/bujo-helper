package userdirs

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/windows"
)

// Pictures returns the Pictures known folder, or Pictures in the user's
// profile when Windows does not report one.
func Pictures() (string, error) {
	// DONT_VERIFY returns the path even when the folder does not exist yet.
	if dir, err := windows.KnownFolderPath(windows.FOLDERID_Pictures, windows.KF_FLAG_DONT_VERIFY); err == nil && dir != "" {
		return dir, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Pictures"), nil
}
