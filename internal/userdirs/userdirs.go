// Package userdirs finds the user's standard folders.
//
// Pictures returns the pictures folder as the platform defines it: the XDG
// user directory on Linux and other Unix systems (which the desktop names in
// the user's language, such as ~/Imágenes), the Pictures known folder on
// Windows (which OneDrive or the user may have moved), and ~/Pictures on
// macOS (which Finder only shows under a translated name). The folder may not
// exist.
package userdirs
