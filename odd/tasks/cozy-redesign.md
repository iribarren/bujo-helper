# Feature: cozy-redesign ("washi & ink" look + UX features)

## Objective
Make the app look and behave as close as possible to the design canvas https://claude.ai/artifact/3EErc3iVJF261CeU6jQsAa (artboards Download, Print covers, Make pages, Style tile): colours, fonts, washi strips, icons, stickers, tooltips, and the Settings dialog in the same look. Implement the features the canvas proposed.

## Problem / Why
Bullet journallers like cutesy stationery aesthetics; the current UI is a neutral system look with native `title` hints only. The user approved the canvas and asked for a faithful implementation plus the proposed features (2026-11-30).

## Design reference
- Canvas source (exact markup, colours, sizes): scratchpad copy `/tmp/claude-1001/-home-aritz-projects-bujo-helper/02a33b3e-0fd5-4ca6-9e3e-2824f7846dbf/scratchpad/design/project/{Main,Print,Pages,StyleTile}.dc.html`. Rebuild with `style.css` tokens and classes, never inline styles.
- Palette light ("Paper"): bg #FBF5EC (dot grid #E6D8C6, 22 px), surface #FFFDF9, line #E9DCCB/#EADCCB, ink #3D3445, muted #6E6375, rose #C25E63 (hover/border #A94C52, shadow #8E3E43, soft #F7DEDB, text-on-soft #7E3439), butter #FBEBC0/#F6D88A, sage #DCE8DA/#9DBFA3/text #2F5A3D, lavender #CDBFE6, plum accent text #8A5A7A. Dark ("Night journal"): bg #24202B, surface #2E2936, ink #F1E9DF, rose #E9969A (text #2A1E24 on it), sage #9DC4A6.
- Type: Fredoka 500/600 headings, Nunito 400–800 body, Caveat 500/700 asides only (never labels, errors, numbers). Bundled offline (no CDN).

## Scope / constraints
- Keep every element id that tests and modules use, keep behaviour of existing flows; update tests whose selectors legitimately change.
- New strings EN + ES (es.ts typed as Messages).
- Colours only via CSS variables; both themes; `--bg` in sync with `BackgroundColour` in main.go; ≤700 px columns stack; reduced-motion disables lifts/tilts/animations.
- Exported PDFs unchanged (restyle is UI only).
- Go changes allowed only for: per-item retry, CSV drop import, thumbnails in Download results, sample items + nothing else without asking.

## Features (approved)
- Tooltips everywhere: custom bubble replacing native `title` (hover + keyboard focus, ~300 ms), shortcut chips; `?` info dots beside labels with hints.
- "Try an example": fills the list with the media type's catalog samples (samples sent from Go, replacing the hardcoded `EXAMPLES` map). The sample-CSV save stays reachable.
- Esc stops a running download; Ctrl/Cmd+P saves the PDF on Print covers / Make pages.
- Per-item "Try again" on failed rows.
- Drop a .csv file on the Download tab to import it.
- Thumbnails of saved covers in the results list.
- "Done" toast after a download finishes and after a PDF is saved (with Open folder / Open PDF).
- Quick tour from the header `?` button (and once on first launch).

## Acceptance criteria
- Visual match with the canvas for the three tabs and Settings, light + dark.
- Each feature works and has tests; `go test` and frontend tests pass; `wails build` builds.
- PDF output byte-identical to `main` for the same options.

## Checks
- `cd frontend && npm test` (tsc + vitest)
- `go test -tags webkit2_41 ./...`
- `wails build -tags webkit2_41` (reset binding file modes to 644 after)
- PDF page-stream hashes vs `main` (scratch `go test -overlay` as in ui-restyle T4) — only if Go sheet code is touched; otherwise `git diff main --stat -- internal/sheet` empty.

## Delivery
- Branch `feat/cozy-redesign` from `89f53c5`. Forecast ~3500 authored lines (UI markup/CSS heavy, ~30 % tests). Strategy `single-pr` as earlier features: local `--no-ff` merge after the user's GUI check. Work-unit commit per task.
- RDD on (global). First reviewed boundary: `89f53c5`.

## Tasks
- [x] T1 Foundation: bundled fonts, tokens (light + night), dot-grid page, header (notebook logo + Caveat subtitle + quick-tour and Settings icon buttons), notebook tabs with icons, panel card, buttons, chips, segmented, fields, washi-strip and sticker classes, `icons.ts` SVG set. Route: delegated writer (writer trigger: style.css, index.html, main.ts, new icons.ts, tests).
- [x] T2 Tooltips: `tooltip.ts` bubble for every `title`/`data-tooltip`, shortcut chips, info dots. Route: delegated writer.
- [ ] T3 Download tab look: numbered steps, icon chips, sources line, lined list, count pill, folder/country fields, "Your haul" card with washi + striped progress, result cards with stickers and thumbnails (Go: thumb URL in ItemEvent, additive allow list). Route: delegated writer.
- [ ] T4 Download features: Try an example (Go samples), Esc stop, Try again (Go RetryItem), CSV drop (Go ImportCSVPath + DragAndDrop), done toast. Route: delegated writer.
- [ ] T5 Print covers look: format tiles with sketches, size segmented with cm · per page, cover cards with tick stickers + tilt, lettering card, Ctrl+P, export toast. Route: delegated writer.
- [ ] T6 Make pages look: kinds rail with glyphs + descriptions, kind heading, taped preview paper, Ctrl+P, toast. Route: delegated writer.
- [ ] T7 Settings dialog look + quick tour. Route: delegated writer.
- [ ] T8 Docs (README, ROADMAP), full checks, `wails build`. Route: inline state checks + delegated verification.

## Progress
- Feature doc created; branch `feat/cozy-redesign` from `89f53c5`.

- T1 done (delegated writer). Fonts: `@fontsource/{nunito,fredoka,caveat}` 5.3.0 (exact); `@font-face` rules in `style.css` (Latin + Latin Extended WOFF2 only, with unicode-range; Vite resolves the `@fontsource/...` urls and bundles ~324 KB) instead of importing the packages' CSS from `main.ts`: their per-subset CSS has no unicode-range (latin + latin-ext would shadow each other) and their per-weight CSS bundles every subset plus WOFF (~1.26 MB). About credits the UI fonts (`about.uiFonts`, EN + ES). Tokens: Paper (light) and Night journal (dark, both dark blocks identical) with butter/sage/lavender/plum, washi, dot, `--accent-ink` (rose text, #A94C52 light), `--paper-tint`/`--raised` (segmented), `--radius` 14 px, `--radius-card` 22 px; `BackgroundColour` 251,245,236. Page: dot-grid body; header with CSS notebook logo, Fredoka title, Caveat tagline (`app.tagline`), `#tour-open` (hidden, `app.tour`) and `#settings-open` as 44 px icon buttons; `#tabs.notebook-tabs` rose/butter/sage index tabs with icons, the selected one joined to the panel card; `.panel` card. Components: default/`primary`/`soft`/`dashed`/`ghost` buttons (lift on hover), `.icon-button`, `.chip`, fields 1.5 px/14 px/44 px, `.segmented` track + raised pill, `.info-dot`, `.step-badge(.butter|.sage)`, `.washi(-rose|-butter|-sage|-lavender, .tilt-right)`, `.sticker(-ok|-busy|-failed|-stopped|-wait)`, `.busy-dots`; reduced motion drops lifts/tilts/blink. `icons.ts`: 29 icons, `icon(name, size=20)`, `isIconName`, `ICON_NAMES`; `main.ts` draws every `[data-icon]`. Banner and key tip move above the tabs (flex `order`) so the tabs join the panel.
  - RED: `icons.test.ts` (module missing) and `main.test.ts` › header: names its icon-only buttons, keeps the quick tour hidden, translates the button names and the subtitle, draws an icon on every section tab, credits the interface fonts in About. GREEN: `npm test` 21 files / 625 tests (586 before + 39); `go test -tags webkit2_41 ./...` ok. Pure CSS look: no RED; checked with headless Chrome at 1280×900, light and dark (Download tab).
  - Deviations: rose #C25E63 with white text (primary button) is 4.1:1, as in the canvas (below 4.5:1 for 14 px bold); kept for visual match. ~1060 authored lines (143 of them generated `@font-face` rules): over the 400-line heuristic because tokens, fonts and every shared component land together.
- T1 commit: `a511115`. Parent spot check: vitest 625/625. Review `89f53c5..a511115` (medium, 13 files, 1273 lines, `slice_budget_reached`): consent granted; reliability lens approved; acknowledged (authority burned). Next reviewed boundary: `a511115`.
- Advisory follow-ups from the T1 review (non-blocking, folded into later tasks):
  - R3-global-control-height: controls grew 32 → 44 px app-wide; T5/T6/T7 must visually check Print covers, Make pages and Settings at 1280×900 light + dark.
  - R3-icon-button-restyle: `.icon-button` is now a 44 px bordered square except in banner/recipes/plants/quotes-picked; T2 audits every other `.icon-button` use.
  - R3-settings-title-unasserted: T2 tests that the Settings icon button gets a translated tooltip.
  - Contrast: white on #C25E63 is 4.1:1; T2 darkens the primary button fill to #B04E55 (≈5.2:1), keeping #C25E63 for decoration.

- T2 done (delegated writer). New `tooltip.ts`: `initTooltips(root, {mac?, delay?})` draws one `role="tooltip"` bubble (unique id) with delegated listeners for every `[title]`, `[data-tooltip]` or `[data-shortcut]`: 300 ms hover, at once on keyboard focus (keyboard-modality flag: keydown sets it, pointerdown clears it), hides on pointer leave, focusout, Escape (not prevented, so a dialog still closes), click/pointerdown, scroll (a keyboard-focused element that scrolls into view is repositioned instead) and window blur. While shown the title moves into `data-tooltip` (+ `data-tooltip-moved`) and `aria-describedby` gains the bubble id (skipped when the element's name equals the tip); both are restored on hide, the title only once the pointer has left (else the native tooltip would pop up after a click); a title set meanwhile wins. Tips that only repeat the visible text (radio labels) and empty titles show nothing. Disabled controls: CSS `pointer-events: none` on `button/input/select:disabled`, so the parent gets the events and `disabledChildAt` picks the disabled child under the pointer. Position: above, centred, flips below when < 8 px room, clamped 8 px inside the viewport, arrow at the element's centre (`--tooltip-arrow`, 14 px from the corners); the bubble moves into an open `<dialog>` for elements in it. `data-shortcut` renders `<kbd>` chips (⌘ for Ctrl on a Mac: `isMacPlatform` via userAgentData/platform, injectable `mac`). Bubble style: `--tooltip-bg: var(--text)`, `--tooltip-text: var(--surface)` (flips to a light bubble at night: 11.6:1 / 11.8:1), 13 px Nunito 600, 12 px radius, soft shadow, max 240 px, `pre-line`; 150 ms fade/slide, none with reduced motion. Info dots: `infoDot(tipKey, labelKey)` (aria-label `app.infoAbout` "About {label}", tip via `data-i18n-title`, "?" drawn by CSS so caption text stays clean), `addInfoDot(caption, tipKey)` wraps the caption in `.field-caption` and, inside a `<label>`, sets `htmlFor` to the control and `aria-labelledby` to the caption (so neither click nor name goes to the dot), `addInfoDots(root)` for markup captions with `data-info`; `initTooltips` relabels dots on language change. Dots on: Country, Format, Cover size, Crop to, Cards for (markup `data-info`), Paper and Cut (fieldsets.ts), every `segmentedField` (dot spacing, moon layout, hemisphere, week start, quotes style/per page, map colour, recipe/plant size) and map Region (pageForms.ts). `main.ts` calls `addInfoDots(document)` + `initTooltips(document)`. `#start`: `download.startTitle` + `data-shortcut="Ctrl+Enter"`. Header tooltips `app.settingsTip`/`app.tourTip` (canvas wording), banner × `app.dismiss`. Primary button: new `--primary*` tokens, light #B04E55 / border #96414A / shadow #7A343B (white 5.2:1); dark #E9969A with #2A1E24 (7.1:1); `--accent` #C25E63 stays decorative.
  - `.icon-button` audit (R3-icon-button-restyle): 44 px with tooltip — `#tour-open` (`app.tourTip`), `#settings-open` (`app.settingsTip`); compact × with tooltip — `#banner-close` (`.banner`), quotes picked remove (`.quotes-picked`, title = aria-label), recipes/plants card remove (`.recipes-item`/`.plants-item`, title = aria-label). Pager ‹ › (`.pager-button`, Print + Make pages) already titled `preview.prev/next`. API key Show toggles are text buttons (no tooltip needed). No other `.icon-button` in markup or TS.
  - RED: `tooltip.test.ts` (module missing); `main.test.ts` › header › gives the header buttons translated tooltips; › tooltips › draw one custom bubble for the page / give every icon-only button of the page a tooltip / give Download covers a hint and its Ctrl+Enter shortcut / put an info dot beside each hinted label of the markup; `pageForms.test.ts` › hint info dots › sit beside the captions… / follow the language; `print.test.ts` › hint info dots › sit beside the Paper and Cut captions. GREEN: `npm test` 22 files / 665 tests (625 before + 32 tooltip + 8 module). No existing test changed. Headless Chrome 1280×900, light + dark: info-dot tooltip on Country and the `#start` bubble with Ctrl/Enter chips render as the canvas.
  - Deviations: the dot's "?" is CSS generated content (`.info-dot:empty::before`), not a text node, so label/caption `textContent` assertions stay valid. Year (monthYearField.ts, outside the edit surface) keeps its title tooltip without a dot. ~1060 authored lines (tooltip.ts 358, its tests 411): over the 400-line heuristic because the bubble, its tests and the dots land together.

## Next step
T2 commit and review, then T3.
