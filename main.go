package main

import (
	"embed"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := NewApp()

	err := wails.Run(&options.App{
		Title:     "BuJo Helper",
		Width:     900,
		Height:    720,
		MinWidth:  640,
		MinHeight: 560,
		// Width/Height still apply when the user un-maximizes.
		WindowStartState: options.Maximised,
		AssetServer: &assetserver.Options{
			Assets: assets,
			// Serves /thumbs (print sheet thumbnails) and /preview (live
			// preview PDFs); used only for requests that match no embedded
			// asset.
			Handler: app.assetHandler(),
		},
		// A .csv file dropped on the list imports it (main.ts: OnFileDrop
		// with the list as the drop target). The webview's own drop stays
		// on: on Linux DisableWebViewDrop unsets the webview as a GTK drop
		// destination, so neither Wails' drop nor the page's dragover (the
		// drop overlay) would happen; and the Wails runtime cancels the
		// default of every file drag, so a dropped file never opens.
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop:     true,
			DisableWebViewDrop: false,
		},
		// Matches --bg in frontend/src/style.css (light theme).
		BackgroundColour: &options.RGBA{R: 251, G: 245, B: 236, A: 255},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind: []interface{}{
			app,
		},
	})
	if err != nil {
		println("Error:", err.Error())
	}
}
