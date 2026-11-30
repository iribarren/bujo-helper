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
- [x] T2 Ornament kit in `internal/sheet/cozy.go`: palette, dashed rounded frame, washi strip, doodles, pill, dotted line, scissors hint, with colour-in variants; stream-level unit tests. Route: delegated writer.
- [x] T3 Cozy Print formats: stubs, review cards, polaroids, covers/crops, spines, full page, checklist. Route: delegated writer.
- [x] T4 Cozy Make pages part 1: shared page frame and title hooks (`buildPage`, `drawPageTitle`), then calendar, habits, moon, dot grid, conversions. Route: delegated writer.
- [x] T5 Cozy Make pages part 2: quotes, recipes, plants (`drawCutLines` frames), visited map. Route: delegated writer.
- [x] T6 Frontend + docs: the Settings radio group, i18n, preview cache keys, regenerated bindings, tests; README section. Route: delegated writer. Commits `bbee86c`, `a8c4a2c`, `9b95cf7`, `f0f8554`, `296577a`.
- [ ] T7 Close: full checks, `wails build`, visual samples, review of the branch, record results.

## Progress
- Feature doc created. Explorer mapped the plumbing; there is no shared draw context, and `pdfDoc` reaches every draw.

- T1 done in commit `fa119d4` `feat(settings): add printable style setting plumbing`. RDD assess: medium, 236 lines, `review_due` false (`under_budget`). Route: delegated writer. Files: `internal/settings/settings.go` (+`PrintStyle`, `Trimmed` keeps only "cozy"), `internal/sheet/style.go` (new: `StyleClassic`, `StyleCozy`, `normStyle`), `layout.go` / `pages.go` (`Style` `json:"-"`), `pdf.go` (`pdfDoc.style` + `cozy()`), `app.go` (`printStyle()` read under `settingsMu`, set in `withLabels` / `withPageLabels`), plus tests in `settings_test.go`, `style_test.go`, `app_test.go`. Code: 9 files, +221/−5. `SaveSettings` already keeps `PrintStyle` from the incoming settings, so the T6 Settings dialog must send it.
  - RED: `go test -tags webkit2_41 ./internal/settings/ ./internal/sheet/ .` failed to compile (undefined `PrintStyle`, `StyleClassic`, `StyleCozy`, `normStyle`, `Options.Style`, `PageSettings.Style`).
  - GREEN: `TestTrimmedNormalizesThePrintStyle`, `TestSaveThenLoadThePrintStyle`, `TestNormStyle`, `TestClassicStyleIsByteIdentical` (every Format and PageKind; Style "", "classic", " Classic ", unknown give the zero-Style bytes), `TestStyleReachesTheDoc` (`cozy()` on every Format and PageKind) and `TestPDFStyleFollowsThePrintStyleSetting` pass. `go test -tags webkit2_41 ./...` passes (3804 tests), `go vet` is clean, `gofmt -l .` is empty.
  - Note for T3: the Print format builders call `newPDF` themselves, so `build` sets `pdf.style` after they return. T3 must set the style before drawing, either by passing it to each builder or by having `build` make the document. `buildPage` already sets it before `draw`.
  - Note: `TestClassicStyleIsByteIdentical` compares within the branch, against the zero Style. It cannot catch a Classic change that also changes the zero-Style output. The T7 check should compare Classic renders with `main`.

- T2 done in commit `bbd6adf` `feat(sheet): add cozy ornament drawing kit`. Route: delegated writer (one new code file plus its tests). Files: `internal/sheet/cozy.go` (new, +475) and `internal/sheet/cozy_test.go` (new, +446). Nothing calls the kit yet, so Classic output is unchanged.
  - RED: `go test -tags webkit2_41 ./internal/sheet/ -run Cozy` failed to compile (undefined `rgb`, `cozyDoodle`, `cozyTone`, `cozySparkle`, `toneButter`, and the other helpers).
  - GREEN: `go test -tags webkit2_41 ./internal/sheet/` passes (2652 tests, `TestClassicStyleIsByteIdentical` included). `go vet -tags webkit2_41 ./...` is clean and `gofmt -l .` is empty. The tests check that every ornament, in both variants, draws inside its box. They also check that it leaves no `q` open and leaves the caller's colours and width with no dash, butt caps and mitre joins. Other checks: colour-in fills white only, each tone fills in its colours, the frame dash is set and then reset, the write line uses round zero-length dashes, and the snip sits centred in the bottom margin with Patrick Hand embedded.
  - Visual check: a scratch A4 with every doodle in all four tones, the washi tape, the pills, the write lines, the frame and the snip, in colour and in colour-in. Rendered with `pdftoppm -r 120`. Every shape is recognisable: zigzag tape ends, colour-in hatching, a dashed rounded frame.
  - Finding: fpdf v0.9.0 `RoundedRect` writes a `q` that it never closes, so the kit draws its own `roundedRect` path. T3–T5 should use it, not `pdf.RoundedRect`.
  - Deviation: the washi stripes run across the strip, following the design CSS (`90deg` bands). Only the colour-in hatching is diagonal (`135deg`).
  - Kit API for T3–T5 (all in mm, all leave state as described above):
    - `cozyFrame(pdf, b Box, r)` draws the dashed cut frame; `cozyFrameR` is 4 mm.
    - `cozyWashi(pdf, cx, cy, w, h, deg, tone, colourIn)`: `deg` turns the tape clockwise.
    - The doodles are `cozyDoodle` funcs `(pdf, cx, cy, size, tone, colourIn)`: `cozySparkle`, `cozyHeart`, `cozyStar`, `cozyFlower`, `cozyLeaf`, `cozyMoon`, `cozyScissors`. The scissors are always muted and never filled.
    - `cozyPill(pdf, b Box, tone, colourIn)` draws the background only.
    - `cozyWriteLine(pdf, x1, x2, y)`.
    - `cozySnip(pdf, page Page, text) error` registers Patrick Hand (`cozyHandFont`) and leaves it selected, because fpdf cannot report the font. It restores the text colour.
    - Tones are `toneRose`, `toneButter`, `toneSage` and `toneLavender`. `cozyTones[t]` gives `Tape`, `TapeLight`, `Fill`, `Stroke` and `Label`. The palette vars are `ink`, `muted`, `rose`, `roseSoft`, `butter`, `butterDeep`, `sage`, `sageDeep`, `lavender`, `lavSoft`, `plum`, `cutLine`, `ruleLine` and `hatchLine`, plus `roundedRect(pdf, b, r, style)`.
  - Open for T3+: the snip adds Patrick Hand to Cozy PDFs. Check whether the font credits list (`credits.go`, `fonts.Fonts`) must then name it.

- Review of T1+T2 (range `d63b26c..bbd6adf`): RDD assess medium, 1229 lines, consent granted; reliability lens approved; acknowledged, authority burned. Advisories: R3-style-set-after-format-draw (WARNING) fixed in T3 step 0; R3-snip-font-side-effects handled in T3; R3-printstyle-dropped-by-existing-settings-save goes to T6; R3-classic-identity-test-vacuous goes to T7 (compare with the base).

- T3 done in commit `9a423d3` `feat(sheet): draw print formats in the cozy style`. Route: delegated writer (writer trigger: about ten sheet files). Code +730/−178 in 12 files, plus the new `cozyformats_test.go` (+511).
  - Step 0: `build` now makes the document with `newPDF`, sets `pdf.style`, and passes the document to every format builder (`buildCards`, `buildSpines`, `buildStubs`, `buildFullPage`, `buildChecklist`, `buildPolaroids`, `buildCrops`, `buildCovers`, `drawCovers`). The builders now return only an error. `TestStyleReachesTheDoc` now checks that every Cozy format draws the cozy dash (`[4.25 2.83] 0.00 d`) and that no Classic format does, as well as `cozy()`.
  - Drawing: each format has a `drawCozyX` next to its classic drawer, chosen once per item at the call site. The classic and cozy drawers share the content drawer (`drawCardContent`, `drawStubContent`, `drawPolaroidContent`). Two small helpers restyle the shared parts: `writeLines` draws dotted lines in Cozy and `ratingStars` draws rose stars. Ornament placement is in pure functions (`cozyCardOrnaments`, `cozyStubOrnaments`, `cozyPolaroidOrnaments`, `cozyHeaderOrnaments`) so tests can check it against the layout boxes.
    - Stubs: a dashed notched outline with 3.2 mm rounded corners (`stubOutline(pdf, s, r)`, which draws the classic path when r is 0), a butter stub end clipped to the outline, a dotted cut-colour perforation, tape across the poster's top-left corner, and a sparkle above and a heart below "ADMIT ONE" when both fit.
    - Cards: `cozyFrame`, tape centred on the cover's top edge (clamped to the cover area), and a flower at the right end of the star row. The design's top-right corner is under the title.
    - Polaroids: a dashed frame (r = min(2.6, border)), tape tilted −6°/+5° at the top centre, a heart right of the caption's last line (left out when it does not fit), and a sparkle in the right border beside the band.
    - Covers in Border mode, square and wallet crops, and spines: a dashed square cut line (`cozyCutRect`). Bleed and None are unchanged.
    - Instax and strips: `cozyFrame` with r = 3 mm.
    - Full page and checklist: a page frame 5 mm in from the edges (inside the 8 mm margins), and tape plus a sparkle beside the header when the band has room. Checklists also get rounded sage checkboxes and dotted rules. These two formats have no snip, because the page frame takes the bottom margin.
    - Every other format draws the snip once per page. `pdfDoc.SetFont` now records the font, and `cozySnip` restores it and the text colour.
  - Credits: `Options.cozySnips()` (in style.go) tells whether a sheet draws the snip. `creditFonts` then adds Patrick Hand, once, after the lettering font. Classic credits are unchanged.
  - RED: `TestCozyRestylesEveryFormat` (15 cases: cozy equalled classic), `TestCozyCreditsNamePatrickHand` (not embedded or listed) and the rewritten `TestStyleReachesTheDoc` (no cozy dash in any format) failed. That is 19 failing subtests before any drawing code.
  - GREEN: `go test -tags webkit2_41 ./...` passes (3943 tests). `go vet` is clean and `gofmt -l .` is empty. New tests cover:
    - layout kept: images and text positions per page, for A4, Letter and A5, over 2 pages;
    - every point on the page;
    - Colour-in fills only white;
    - Patrick Hand credits and `CreditPages` consistency;
    - placement tests for cards, stubs, polaroids and headers against the text boxes;
    - the page frame and snip clear of every cell on every paper;
    - the snip restores the font.
  - Extra Classic check: scratch dumps of the Classic page streams (credits included) give the same hashes at `bbd6adf` and in T3. The dumps cover every format × A4/Letter/A5 × cut and crop modes × Colour-in, 168 combinations.
  - Visual check: Cozy A4 samples (covers, cards, cards Colour-in, spines, stubs, full page, full page Colour-in, checklist, polaroids, instax, strip3, square) at `pdftoppm -r 80` show no overlaps. A 300 dpi zoom of a stub shows the rounded corners and notches.
  - Deviations:
    - The snip text is an English constant (`cozySnipText`, "snip along the dashes"), because `Labels` lives in layout.go, outside T3's surface. T6 should add `Labels.Snip` and its i18n.
    - Full page and checklist have no snip (see above).
    - The card flower sits by the stars, not in the design's top-right corner.
  - Finding (pre-existing, not fixed): fpdf v0.9.0 `SetCatalogSort` sorts images by width only. Images of equal width come out in map order, so the PDF bytes are not deterministic when two images share a width (for example square crops). Page streams are stable. The new tests compare page streams where this matters.

- Review of T3 (range `bbd6adf..9a423d3`): RDD assess medium, 1455 lines, consent granted; reliability lens approved; acknowledged, authority burned. Advisories R3-001 (card tape clamp when the cover area is narrower than the tape; `c.Stars[0]` unguarded) and R3-002 (`pdfDoc.SetFont` recorded the font before fpdf validated it) were fixed in T4 part A.

- T4 done. Route: delegated writer (writer trigger: seven sheet files). Two commits.
  - Part A, commit `02a1e17` `fix(sheet): guard cozy card ornaments and font tracking` (+99/−15 in `cards.go`, `pdf.go`, `cozyformats_test.go`):
    - `cozyCardOrnaments` shortens the tape to the cover area's width when it is narrower, leaves it out below `cardTapeMinW` (8 mm), and leaves the flower out when the card has no stars (`HasTape`, `HasFlower`).
    - `pdfDoc.SetFont` remembers the font only when fpdf selected it (`Ok()` after the call); an empty family or zero size keeps the current one, as in fpdf.
    - RED: the new `TestCozyCardOrnamentsFitANarrowCoverAndNoStars` did not compile (no `HasTape`/`HasFlower`); `TestSetFontRemembersOnlyASelectedFont` failed (font became `no-such-font`). GREEN after the fix; `go test -tags webkit2_41 ./...` passed (3945 tests).
  - Part B, commit `70d1194` `feat(sheet): draw calendar, habits, moon, dot grid and conversions in the cozy style`. Code +1006/−43 in 7 files (`pages.go` +158, `cozy.go` +190/−10, `calendarpage.go` +126/−12, `habitspage.go` +145/−8, `moonpage.go` +257/−13, `dotgrid.go` +46, `conversionspage.go` +84), plus the new `cozypages_test.go` (+410).
    - Shared hooks (in `pages.go`, reusable by T5): `drawCozyPage(pdf, page, title, l, look)` draws the page frame (`cozyPageFrame`, 5 mm in), the snip hint centred on the frame's bottom edge on a white band that hides the dashes (`cozyFrameSnip` checks it fits in the bottom margin, clear of the content; `cozySnipAt` / `cozySnipBox` in `cozy.go`, `cozySnip` now calls them), then the title: the look's pill or notched ribbon behind it, the title as `drawPageTitle` draws it, the ornaments beside it (`cozyBeside`, which keeps only those that fit in the band), and last the look's ornaments on the frame's edges (on a white disc for doodles). A kind's look is an entry in `cozyLooks` (`cozyPageLook{Title, Edge}`); T5 adds its kinds there. The hooks are applied to the T4 kinds only; Classic draws exactly as before (no hook runs).
    - Kit additions (`cozy.go`): make-page colours from the mockups (`cellLine`, `blankLine`, `weekendTint`, `checkDot`, `softDot`, `moonUnlit`, `moonLine`, `eventFill`), `toneColours.Ink` (dark label text per tone), `cozyOrn` (a placed tape or doodle), `cozyRibbon`, `cozyCell` (rounded, optionally dashed or filled cell), `cozyTopFill`, `boxesMeet`.
    - Month calendar: weekday pills cycling rose/butter/sage/lavender with the tone's dark ink; rounded light day cells 0.6 mm inside the grid; weekends tinted butter (no fill in Colour-in); blank cells dashed; rose/sage tape flanking the title with a star and a sparkle; a rose flower on the frame's left edge. `calendarGrid` now holds the grid geometry that `sheet` and the cozy drawer share (same arithmetic).
    - Habit tracker: the title on a rose notched ribbon (pill when the band is too narrow, nothing when neither fits) with lavender sparkles; weekend columns tinted; a coloured bullet per row in the left margin; check circles in place of the boxes; dotted rules under the header and each row (a blank row's only under its days, beside its dotted writing line); a butter flower on the right edge. `pageRows` holds the pagination that `sheets` and the cozy drawer share.
    - Moon calendar: discs lavender with a muted outline and the lit part butter (white with ink outlines in Colour-in); grid cells rounded, blank grid cells dashed; new/full moon cells lavender-bordered on a light fill (ink border in Colour-in) with a butter sparkle at the top right of a grid cell or the right end of a row, only where it clears the texts and moon; marks in plum; dotted rules in the row and year layouts. `moonSheet` gains `Cells` (each day's cell, moon box, event, number and mark) and `Blanks`; Classic ignores them. Title: crescent, lavender tape, two sparkles; butter tape on the frame's top edge.
    - Dot grid: dots in the soft muted colour; title on a sage pill with sparkles; rose tape on the frame's top edge near the right corner, lavender tape on its bottom edge near the left corner, a rose flower on the right edge.
    - Kitchen conversions: each table a card with a rounded light border, its header row in its tone's light colour with rounded top corners (no fill in Colour-in, as Classic), headings on pastel pills (lavender/sage/rose/butter) in the tone's ink, dotted row rules; a rose heart and butter sparkle beside the title with sage and butter tape beyond; a sage leaf on the left edge.
    - RED: `go test -tags webkit2_41 ./internal/sheet/ -run Cozy` failed to compile (undefined `softDot`, `pageTitle`, `layoutPageTitle`, `cozyLooks`, `cozyFrameSnip`, `cozyHabitBullets`, `moonSheet.Cells`, `cozyMoonSparkle`).
    - GREEN: `go test -tags webkit2_41 ./...` passes (4020 tests), `go vet` clean, `gofmt -l .` empty. New tests: Classic pages never stroke in the cozy cut colour (every kind, titled, Colour-in or not); Cozy restyles each T4 case (13: layouts, titles, lettering, blank and two-page habits) with the frame's colour, width and dash, then a reset; same page count and the same text positions as Classic on A4/Letter/A5; every point on the page on every paper; Colour-in fills only white (plus Classic's fills, the snip text and the dot colour); title backs and ornaments stay in the band, clear of the title text, for short to band-filling titles on every paper and in two letterings; the frame holds the content, and the snip and edge ornaments stay in the margins, clear of the content and each other; habit bullets between the frame and the rows; moon sparkles clear of the number, mark and moon; moon highlights hold their texts and moon and stay inside the frame.
    - Extra Classic check: sha256 of 448 Classic page renders (every kind × options × 4 papers × Colour-in × title × lettering) match `02a1e17` exactly (scratch harness via `go test -overlay`, nothing committed).
    - Visual check: Cozy samples (calendar A4 and A5 Pacifico, habits with 8 habits and blank on Letter, moon grid/row/year, dot grid titled and untitled, conversions, and Colour-in calendar, habits, moon and conversions) at `pdftoppm -r 80`. Fixed during the check: the row-layout moon highlight met the row label (now 1.5 mm past the row, into the margin and column gap), the year-layout highlight filled the whole row (now around the moon and its initial), blank habit rows had two dotted lines in the name column, and the moon's edge star could meet a row highlight (now tape on the top edge).
    - Deviations:
      - The snip text stays the T3 constant `cozySnipText` ("snip along the dashes"), not the mockups' "trim to your journal along the dashes"; T6 localises it.
      - The snip sits on the frame's bottom edge (white band behind it), not below the frame: the content keeps the 8 mm margin, so there is no room below a frame that clears it.
      - Habit bullets sit in the left margin: the name column is sized to the longest name, with no room beside it.
      - The moon calendar has no legend, so there are no legend pills. Year-layout highlights have no sparkle (cells about 5 mm wide).
      - Frame-edge doodles and tape replace the mockups' corner pieces that overlap the content.

- Review of T4 (range `9a423d3..70d1194`): RDD assess medium, 1605 lines, consent granted; reliability lens approved; acknowledged, authority burned. Advisory R3-conversions-header-fill-match (WARNING: the Cozy conversions header fill was matched to its table by float equality of X/Y) was fixed in T5 part A.

- T5 done. Route: delegated writer (writer trigger: six sheet files plus tests). Two commits.
  - Part A, commit `08f9e44` `fix(sheet): tie cozy conversions headers to their tables` (+72/−9 in `conversionspage.go`, `cozypages_test.go`): `conversionsSheet.Fills` is now `[]conversionsFill{Table, Box}`, set by the layout, and the Cozy drawer tints each header in `conversionsTones[f.Table]`. Classic draws the same rects. RED: the new `TestCozyConversionsTintEveryHeader` did not compile (`Fills[i].Box`/`.Table` undefined). GREEN: it passes on every paper, with header boxes shifted 0.01 mm off their table's corner too.
  - Part B, commit `e714ef9` `feat(sheet): draw quotes, recipes, plants and map in the cozy style`. Code +736/−26 in 6 files (`cozy.go` +115, `pages.go` +46/−14, `quotespage.go` +162, `recipepage.go` +217/−2, `plantpage.go` +158/−8, `mappage.go` +38/−2), tests `cozypages_test.go` +374/−14.
    - Shared (`pages.go`): `drawCozyTitle` (the title part of `drawCozyPage`), `drawCozyCardsPage` (pages whose cards are the cut unit: no page frame, the snip centred in the bottom margin, the title dressed), `noTitleDeco`, `noEdge`; `cozyLooks` gains quotes, map, recipes and plants. `drawCutLines` draws `cozyFrame` (r 4 mm) per card in Cozy, so recipes and plants never get a double cut line. Recipes and plants at page size (no card cut line) get the page frame, snip and edge ornaments (`drawCozyCardSizePage`).
    - Kit (`cozy.go`): `cozyQuoteMark` (round badge with an opening quote mark), `cozyLeafFlipped`, `cozyBack` (pill or notched ribbon behind a label), `cozyDress` (backs, checkboxes, ornaments of a card), `cozyFree` (keeps the ornaments inside a box and clear of given boxes and each other), `cozyLabelBack`, `cozyCardRoom`.
    - Quote cards (`cozyQuoteDress`, the look tied to the quote style, tones cycling per card): Classic gets a quote mark badge top left, a rose heart right of the author (plum) and a sparkle bottom right; Framed gets its frame rounded in sage, a flower and a sage leaf on white discs on the frame's corners and the author on a sage pill; Bold gets butter tape at the top, lavender sparkles top left, a butter one bottom right and the author on a rose ribbon. Title: rose heart and lavender tape left, butter and lavender sparkles right. Quote text in ink.
    - Recipe cards (`cozyRecipeDress`): meta line on a lavender pill, Ingredients on sage and Steps on rose pills, step numbers on rose pills (within the number column), bullets drawn as sage rounded checkboxes (ink in Colour-in), tape on the photo's top-left corner and its top-right one (bottom-right when the meta line is in the way), a butter sparkle right of the title, a rose heart between dotted lines at the foot when free, dotted writing lines.
    - Plant cards (`cozyPlantDress`): tape across the top of the drawn plate (`drawPlate` now returns the box it drew), sage leaves flanking the name, field labels on pills in the badge tones (butter, lavender, sage, rose) that stop short of the writing line, dotted writing lines.
    - Visited map: page frame, snip and edges via `drawCozyPage`; the title on a lavender pill with a leaf, star and tape; butter tape on the bottom edge and a lavender star on the left side. The map keeps its colours.
    - RED: with the T5 code stashed, `go test -tags webkit2_41 ./internal/sheet/ -run Cozy` failed to compile (undefined `cozyDress`, `cozyCardRoom`, `cozyQuoteDress`, `quoteTextBoxes`, `cozyRecipeDress`, `recipeTextBoxes`, `cozyPlantDress`, `plantTextBoxes`). The tests were written after a first draft of the drawing code; RED was observed by stashing it.
    - GREEN: `go test -tags webkit2_41 ./...` passes (4156 tests), `go vet` clean, `gofmt -l .` empty. The T4 page tests now run on the T5 kinds too (quotes in every style and count, blank and lettered; recipes and plants in every size with and without photos/plates, blank; maps): cozy differs from Classic with the frame op sequence; same pages, texts (recipe bullets aside) and images as Classic on A4/Letter/A5; every added point on the page (Classic's clipped map points excepted); Colour-in fills only white. New: quote, recipe and plant dresses stay in the card clear of texts, writing lines, photos (tape excepted), backs and each other on every paper; backs hold their labels; plant pills stop short of the writing lines; one checkbox per bullet; the card snip clears every card and the quote credit; every card gets exactly one cut frame and no Classic cut line.
    - Visual check: Cozy A4 samples (quotes classic, bold, framed in Pacifico, framed 8 in Colour-in; recipes A6 with and without photo, 4×6 blank, page size, A6 Colour-in; plants A6 with a tall plate and without, 4×6 with a wide plate, page size; map world and Europe Colour-in) at `pdftoppm -r 80`, plus a 200 dpi zoom of a recipe. Fixed during the check: the photo tapes left the card or met the meta pill (now 9 × 3 mm, 2 mm in, with the bottom-right fallback), and the checkboxes looked round (now rounded squares, r = side/3).
    - Extra Classic check: sha256 of 1120 Classic page renders (every kind × options × 4 papers × Colour-in × title × lettering) match `70d1194` exactly (scratch harness via `go test -overlay`, nothing committed).
    - Deviations:
      - The quote look follows the quote style (classic → mark, framed → flower and leaf, bold → washi and sparkles), not a per-card cycle; tones cycle per card.
      - No sun, drop or pot icons on the plant fields: the label column is only as wide as the widest label and the 4 mm padding leaves no room, so the badge tones go on pills behind the labels.
      - Quote cards have no page frame (the cards are the cut unit); their snip sits in the bottom margin.
      - Ornaments that do not fit are left out (for example the quote mark badge when a long quote fills the top-left corner, the heart divider on full recipe cards).

- Review of T5 (range `70d1194..e714ef9`): RDD assess medium, 1258 lines, consent granted; reliability lens approved; acknowledged, authority burned. Advisory R3-recipe-number-back-colour-match (WARNING: a step number's pill is 0.9× the text height, so the "text inside back" pairing failed, step numbers drew in plain ink and the pairing stalled) was fixed in T6 part A.

- T6 done. Route: delegated writer (writer trigger: sheet, app, i18n and frontend files). Commits `bbee86c`, `a8c4a2c`, `9b95cf7`, `f0f8554` (feature doc), `296577a`. Code and tests: +655/−87 across the four code commits.
  - Part A, commit `bbee86c` `fix(sheet): colour recipe pill labels by their pill` (+144/−13 in `recipepage.go`, `cozypages_test.go`): `cozyRecipeDress` now also returns `backOf` (per text, the index of its back or −1), set from the layout as the backs are made; `drawCozySheet` colours each text by its own back. RED: the new `TestCozyRecipeLabelsTakeTheirPillsInk` (draws every size on every paper, with and without recipes, and reads each label's colour from the stream, fill colour included when fpdf leaves it out) failed with 528 step numbers in plain ink. GREEN after the fix; `TestCozyRecipeDressAvoidsTheContent` now also checks that each back belongs to exactly one text and holds its centre.
  - Part B (sheet side), commit `a8c4a2c` `feat(sheet): take the cozy snip and trim hints from the labels` (+199/−61 in 11 files): `Labels.Snip` ("snip along the dashes") and `PageLabels.Snip`/`Trim` ("trim to your journal along the dashes"), English defaults; `pdfDoc.snip`/`trim` set in `build`/`buildPage` beside the style, read through `snipHint()`/`trimHint()`. Print formats and card pages (quotes; recipes and plants below page size) print the snip hint; framed make pages (calendar, habits, moon, dot grid, conversions, map, page-size recipes and plants) the trim hint. `drawCozyPage` leaves out edge ornaments that meet the hint (`edgesClearOf`): the Spanish trim hint meets the bottom-edge tape of the dot grid and the map on A5. Classic draws no hint, so it is unchanged. RED: with the code stashed, the tests failed to compile (no `Labels.Snip`, `PageLabels.Snip/Trim`, `cozyTrimText`). GREEN: `TestCozyHintsFollowTheLabels` (cards format and calendar/quotes pages on every paper: Classic prints no hint, Cozy prints the English default or the given Spanish one), `TestCozyPageFrameOrnamentsStayInTheMargins` with both the English and Spanish trim hints (English keeps every edge ornament), `TestCozyCardSnipClearsTheCards` with the longer Spanish snip, `TestLabelsDefaultToEnglish`.
    - App wiring, commit `296577a` `feat(i18n): translate the cozy cut hints` (+22/−5 in `internal/i18n/catalog.go`, `app.go`, `app_test.go`). The coordinator approved `internal/i18n/catalog.go`, which the first surface had missed. It adds the `pdf.snip` and `pdf.trim` keys in en and es, and `withLabels`/`withPageLabels` fill `Labels.Snip` and `PageLabels.Snip`/`Trim` from them. RED: `TestPDFLabelsFollowTheUILanguage` and `TestPageLabelsFollowTheUILanguage`, extended with the hints, failed (empty Snip/Trim). GREEN after the change. The existing `TestCatalogsMatchTheEnglishKeysAndVerbs` covers the en/es key parity of the new keys. Verification: `go test -tags webkit2_41 ./...` passed 4159 tests (two existing tests were extended, none added); `go vet` was clean; `gofmt -l .` was empty; `go build -tags webkit2_41 ./...` succeeded.
  - Part C, commit `9b95cf7` `feat(ui): choose the printable style in settings` (+290/−8 in 13 files): a Classic | Cozy segmented radio group (`#print-style`, `.field` with a `.hint`) after Theme in Settings → General, labelled in en/es (`settings.printStyle*`); `fill()` shows the saved style (Classic when unset), `save()` always sends `printStyle`; `SettingsDialog.printStyle()`. `main.ts` keeps `savedPrintStyle` (startup settings, then each settings load/save) and passes `printStyle` getters to `initPrint`/`initPages`; their preview keys hold it, and the settings `onChange` calls the new `refreshPreview()` on both (no new render for the same style; Print renders only while its preview shows). Models regenerated (`settings.Settings.printStyle`, `Labels.Snip`, `PageLabels.Snip/Trim`); wailsjs file modes put back to 0644. README: a "Printable style" section before Lettering, and the Settings section names it. Go: `TestSaveSettingsRoundTripsThePrintStyle`.
    - RED: 8 vitest failures before the code (5 Printable style tests, the Sections-order test, the Print and Make pages refresh tests). GREEN after. The Go round-trip test passed at once: the behaviour exists since T1 (no meaningful RED).
  - Verification (after part C): `go test -tags webkit2_41 ./...` 4159 passed; `go vet -tags webkit2_41 ./...` clean; `gofmt -l .` empty; `npx tsc --noEmit` no errors; `npx vitest run` 25 files, 860 tests passed; `wails build -tags webkit2_41` built; `git diff --summary` shows no mode changes.
  - Deviations: card pages (quotes, recipes and plants at card size) keep the snip wording, framed pages use the trim wording; edge ornaments give way to a long hint. The page-size recipes and plants count as framed pages. Found and fixed before the Part C commit: the first `a8c4a2c` used the test-only `overlap` in `edgesClearOf`, which broke non-test builds (caught by `wails generate module`); amended to use `boxesMeet`.

- Review of T6 (range `e714ef9..e840ec6`): RDD assess medium, 759 lines, consent granted; reliability lens approved; acknowledged, authority burned. Advisory R3-spanish-snip-print-formats-coverage (SUGGESTION: no test pinned the longer Spanish snip hint on every Print format) went to T7 part A.

- T7 in progress. Route: delegated writer/verifier (one test file plus scratch harnesses).
  - Part A, commit `ce231f3` `test(sheet): pin the localised snip hint on every print format` (+125 in `cozyformats_test.go`): `TestCozySnipHintFitsEveryPrintFormat` covers every Print format, every cover size the format or crop takes, every non-default crop, covers in every cut mode, and both header cases of full page and checklist, on A4, Letter and A5, with the English and Spanish snip hints. That is 144 subtests. A sheet with a cut line draws exactly one hint on each of its two pages, in the given words and in muted ink, at the position of the centred snip box. The box sits inside the 8 mm bottom margin and the side margins, clear of every cell of a full page. A sheet without a cut line (full page, checklist, bleed and uncut covers) draws no hint. No overlap was found. There was no meaningful RED because the behaviour already existed. Mutation checks were run through a scratch `-overlay`: shifting the snip 1 mm off centre failed 218 assertions, and a 4× wider box failed "wider than the page less its margins" on A5.
  - Closing checks (after part A):
    - `go test -tags webkit2_41 ./...`: 4304 passed in 21 packages.
    - `go vet -tags webkit2_41 ./...`: clean.
    - `gofmt -l .`: empty.
    - `go build -tags webkit2_41 ./...`: success.
    - `npx tsc --noEmit`: no errors.
    - `npx vitest run`: 25 files, 860 tests passed.
    - `wails build -tags webkit2_41`: built `build/bin/bujo-helper`. The three `frontend/wailsjs` files came back as 0755 and were put back to 0644. `git status` is clean.
  - Classic vs `main` (`d63b26c`): a scratch harness ran through `go test -overlay` in the HEAD tree and in a `git archive d63b26c` tree. Its labels come from each tree's own `withLabels`/`withPageLabels` with the en/es catalogs, so HEAD sets the app's `Snip`/`Trim`. It hashed every page content stream, credits pages included and ToUnicode maps left out:
    - Print: 912 renders covering every Format × cut × crop × size (where used) × header and lettering (default, Pacifico, Patrick Hand, where used) × A4/Letter/A5 × Colour-in × en/es, with credits on.
    - Make pages: 2520 renders covering every PageKind (9) × 1–10 option sets (layouts, quote styles and counts, recipe and plant sizes with and without photos or plates, blank) × A4/Letter/A5 × Colour-in × title on/off × lettering (default, Pacifico, Patrick Hand) × en/es.
    - Result: 3432 renders and 5224 pages, with 2004 distinct hashes. The base and HEAD dumps are identical, with no differences.
  - Visual samples:
    - Contact sheet: `/tmp/claude-1001/-home-aritz-projects-bujo-helper/ba1c66ea-502a-4bec-9a88-ecfe105dd7e5/scratchpad/t7/cozy-overview.png`.
    - PDFs and the 60 dpi PNGs: `/tmp/claude-1001/-home-aritz-projects-bujo-helper/ba1c66ea-502a-4bec-9a88-ecfe105dd7e5/scratchpad/t7/samples/`. They cover stubs, review cards, polaroids, bold quotes, recipes with and without a photo, plants, the month calendar, habits, moon, dot grid, conversions, the visited map, the Spanish calendar, the Colour-in calendar and Classic stubs.
    - The covers and photos are generated striped or gradient PNGs.
    - Checked at 60 dpi and in 150–200 dpi zooms: the Spanish trim hint, the stubs, and the colour and Colour-in calendar titles. Nothing overlaps.
  - Whole-branch review main..feb305b (45 files, 6142 lines): consent granted; START refused with `lens_context_budget_exceeded`, and no authority was created. That stop is terminal and asks for smaller candidates, which this branch already has: every code slice was reviewed and acknowledged (d63b26c..bbd6adf, bbd6adf..9a423d3, 9a423d3..70d1194, 70d1194..e714ef9, e714ef9..e840ec6). The last slice, e840ec6..feb305b (a test and docs, 150 lines), was assessed medium, `under_budget`, not due.
  - The user's GUI check is pending.

## Next step
The user's GUI check, then a local `--no-ff` merge on the user's word.
