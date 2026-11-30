# Feature: cozy-printables

## Objective
Add an app-wide **Printable style** setting: **Classic** (default, today's output) or **Cozy** (the "washi & ink" ornament kit from the design canvas). Cozy decorates every Print format and Make pages kind with a dashed rounded cut frame, washi tape, small doodles, pastel label pills, dotted write-on lines and a scissors hint, matching the app's cozy redesign.

## Problem / Why
The printables look too formal and square next to the cozy app redesign. Some users still want the plain look, so the style is a choice, not a replacement.

## Design reference
- Canvas: https://claude.ai/artifact/7RHutjVNM7xVzjqJW5h91R. Artboards cover the ornament kit, stubs, review cards, polaroids, quote cards, recipes, plants, calendar, habits, moon, dot grid and conversions.
- Palette tokens: ink #3D3445, muted #6E6375, rose #C25E63 / soft #F7DEDB, butter #FBEBC0 / #F6D88A, sage #DCE8DA / #9DBFA3, lavender #CDBFE6, plum #8A5A7A. Cut line: dashed #A396A6, rounded corners.
- Doodles: sparkle, heart, star, five-petal flower, leaf, crescent moon, scissors. All are flat fpdf paths.
- Colour-in (the existing per-tab option): ornaments are drawn as outlines only, with white fills and hatched washi.

## Decisions (user, 2026-11-30)
1. There is one app-wide setting in the app's options (Settings, General panel), shared by Print and Make pages.
2. Classic is the default. An unset or unknown value means Classic.
3. Quote cards keep their own style option. Cozy decorates whichever quote style is chosen.

## Scope / constraints
- **Classic is byte-identical** to today for every format and kind. A test enforces this, on the model of `TestDefaultLetteringIsByteIdentical`.
- **Same layout**: Cozy does not move boxes or change the page count, slot count or text fitting. It adds ornaments inside the existing boxes and restyles strokes and fills: the cut line, weekday headers and label backgrounds. Body text keeps the Go font and the titles keep the chosen lettering.
- **Handwritten asides** such as the scissors hint use bundled Patrick Hand. Caveat is not bundled, and adding a font would change the credits page.
- **Plumbing**:
  - `settings.Settings.PrintStyle` (`json:"printStyle,omitempty"`, normalised in `Trimmed()`, unknown values become "").
  - `sheet.Options.Style` and `sheet.PageSettings.Style` are `json:"-"`. The app injects them in `withLabels` and `withPageLabels`, like Labels.
  - The style rides on `pdfDoc`, so draw signatures do not change. The CLI keeps Classic.
- **Frontend**: a radio group in the Settings General panel (Classic / Cozy) with en and es labels. The style is added to the Print and Make pages preview cache keys, so previews refresh when it changes. Wails models are regenerated.
- The credits pages stay Classic.
- Not mocked on the canvas (covers, spines, full page, checklist, visited map) get the kit's frame, title and cut rules only.

## Delivery
- Branch `feat/cozy-printables` from `d63b26c`.
- Forecast is about 2500 authored lines: drawing helpers, about 30 draw sites, tests. Strategy is `single-pr`, as in earlier features: local `--no-ff` merge after the user's GUI check, one work-unit commit per task. Push and merge are the user's decision.
- RDD is on (global).

## Acceptance criteria
- Settings shows "Printable style" with Classic selected by default. The choice persists in settings.json and applies to Print and Make pages previews and exports at once.
- Classic PDFs are byte-identical to the base for every format and kind (test).
- In Cozy, every format and kind draws the dashed rounded frame and its ornaments inside the page margins, and never over text or images. Colour-in turns the ornaments into outlines. Page and slot counts are unchanged (tests).

## Checks
- `go test -tags webkit2_41 ./...`, `go vet -tags webkit2_41 ./...`, `gofmt -l .`
- Frontend: `npx tsc --noEmit`, `npx vitest run` in `frontend/`. Run `wails build -tags webkit2_41` at the end.
- Visual check: render Cozy A4 samples with `pdftoppm` (scratch).

## Tasks
- [x] T1 Plumbing: `Settings.PrintStyle` + `Trimmed`; `sheet.Options.Style` / `PageSettings.Style` → `pdfDoc`; app injection in `withLabels` and `withPageLabels`; a Classic byte-identical test over all Formats and PageKinds, and a Cozy-reaches-pdfDoc test. Route: delegated writer (writer trigger: settings, sheet and app files).
- [ ] T2 Ornament kit in `internal/sheet/cozy.go`: palette, dashed rounded frame, washi strip, doodles, pill, dotted line, scissors hint, with colour-in variants; stream-level unit tests. Route: delegated writer.
- [ ] T3 Cozy Print formats: stubs, review cards, polaroids, covers/crops, spines, full page, checklist. Route: delegated writer.
- [ ] T4 Cozy Make pages part 1: shared page frame and title hooks (`buildPage`, `drawPageTitle`), then calendar, habits, moon, dot grid, conversions. Route: delegated writer.
- [ ] T5 Cozy Make pages part 2: quotes, recipes, plants (`drawCutLines` frames), visited map. Route: delegated writer.
- [ ] T6 Frontend + docs: the Settings radio group, i18n, preview cache keys, regenerated bindings, tests; README section. Route: delegated writer.
- [ ] T7 Close: full checks, `wails build`, visual samples, review of the branch, record results.

## Progress
- Feature doc created. Explorer mapped the plumbing; there is no shared draw context, and `pdfDoc` reaches every draw.

- T1 done in commit `feat(settings): add printable style setting plumbing` (hash recorded by the parent). Route: delegated writer. Files: `internal/settings/settings.go` (+`PrintStyle`, `Trimmed` keeps only "cozy"), `internal/sheet/style.go` (new: `StyleClassic`, `StyleCozy`, `normStyle`), `layout.go` / `pages.go` (`Style` `json:"-"`), `pdf.go` (`pdfDoc.style` + `cozy()`), `app.go` (`printStyle()` read under `settingsMu`, set in `withLabels` / `withPageLabels`), plus tests in `settings_test.go`, `style_test.go`, `app_test.go`. Code: 9 files, +221/−5. `SaveSettings` already keeps `PrintStyle` from the incoming settings, so the T6 Settings dialog must send it.
  - RED: `go test -tags webkit2_41 ./internal/settings/ ./internal/sheet/ .` failed to compile (undefined `PrintStyle`, `StyleClassic`, `StyleCozy`, `normStyle`, `Options.Style`, `PageSettings.Style`).
  - GREEN: `TestTrimmedNormalizesThePrintStyle`, `TestSaveThenLoadThePrintStyle`, `TestNormStyle`, `TestClassicStyleIsByteIdentical` (every Format and PageKind; Style "", "classic", " Classic ", unknown give the zero-Style bytes), `TestStyleReachesTheDoc` (`cozy()` on every Format and PageKind) and `TestPDFStyleFollowsThePrintStyleSetting` pass. `go test -tags webkit2_41 ./...` passes (3804 tests), `go vet` is clean, `gofmt -l .` is empty.
  - Note for T3: the Print format builders call `newPDF` themselves, so `build` sets `pdf.style` after they return. T3 must set the style before drawing, either by passing it to each builder or by having `build` make the document. `buildPage` already sets it before `draw`.
  - Note: `TestClassicStyleIsByteIdentical` compares within the branch, against the zero Style. It cannot catch a Classic change that also changes the zero-Style output. The T7 check should compare Classic renders with `main`.

## Next step
T2.
