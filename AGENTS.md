# BuJo Helper: contributor and agent guide

The short operating manual for anyone, human or AI, who changes this repository. Read it
before editing code.

## What it is

A desktop app (Go, Wails v2, vanilla TypeScript and Vite) and a command-line tool for bullet
journal users. It downloads cover images from public sources and makes printable PDF pages:
cover sheets, cards, trackers, calendars, a visited map and lettering.

## Tier: free with donations

- The app is free and public (MIT). A donation link is planned, in `ROADMAP.md` Part 6.
- Donations can count as commercial use for a source. So **no donation link, button or
  mention goes live before roadmap item 49's conditions are met**: the written answers of
  the sources, recorded in the README with their date.
- **Check the terms before the code.** For a new source, dependency, font, image or data
  set, read its official terms first and record the finding in the README. If the terms
  forbid the use, stop and tell the user.
- A release ships the licence of everything it embeds. Fonts keep their licence file in
  `internal/sheet/fonts/<id>/`; the README table "Third-party software" lists the rest.
- Tokens and keys are never committed. A release build gets the BoardGameGeek token from a
  repository secret, through the linker.

## Commands

```sh
# Linux needs the webkit2_41 tag for every wails command and for the root package.
wails dev -tags webkit2_41                 # run with hot reload
wails build -tags webkit2_41               # build/bin/bujo-helper

cd frontend && npm ci && npm test          # TypeScript check and vitest
cd frontend && npm run build               # the root package embeds frontend/dist
go vet -tags webkit2_41 ./...
go test -tags webkit2_41 ./internal/... ./cmd/... .
```

On Windows and macOS leave out `-tags webkit2_41`. Setup is in the README, "Prerequisites".

## Rules

1. **Defaults keep today's output.** With default settings the A4 cover sheet keeps its
   layout: 50 mm covers, a 5 × 5 grid, a grey cut border.
2. **Extend, don't replace.** If something is already configurable, add to it.
3. **Replace what you remove.** Taking out a function that depends on a third party
   includes looking for an alternative and recording what was found.
4. **Credit is stored with the download** (a `.credit.txt` file next to it) when the
   source requires attribution.
5. **A new tab or selector joins `SECTIONS`** in `frontend/src/view.ts`, so users can hide
   it. A test fails otherwise.
6. **Tests never touch the real user settings.** `TestMain` points the config and home
   folders at a temporary directory; keep it that way in new packages that load settings.
7. **Docs and tests ship with the code.** Update the README section of the feature, and
   add table-driven Go tests next to the layout code.
8. `frontend/wailsjs/` is generated and committed. Regenerate it when a bound Go method
   changes (`wails generate module -tags webkit2_41`); do not edit it by hand.
9. `legacy/` is the original Python script, kept for reference. Do not change it.

The full text of rules 1 to 5 and 7, with the UI conventions for printables, is in
`ROADMAP.md`, "Shared conventions".

## Map

- `main.go`, `app.go`: the Wails entry point and the methods bound to the UI.
- `frontend/src/`: the UI. `cmd/covers/`: the command-line tool.
- `internal/media`, `internal/catalog`, `internal/providers`: media types and sources.
- `internal/sheet`: layouts, generated pages and PDF export.
- `internal/web`: the shared HTTP client, throttle and headers. Every request goes through it.
- README "Project layout" has the full list; "Adding a new media type" has the steps.
- `ROADMAP.md`: one self-contained item per session. Read only the item at hand and
  "Shared conventions"; the rest is backlog and history.
- `odd/tasks/`: task documents. Closed ones are history.

## Git

- Work on a branch, with Conventional Commits. Do not commit on `main`.
- Pushing, opening a pull request, merging, tagging and releasing are the user's decisions.
  A `v*` tag starts the release workflow.
- When a roadmap item is done, mark it `[x]` with the merge commit hash.

## Before you finish

- The frontend tests, `go vet` and the Go tests above pass. CI runs the same commands.
- The README section of the feature is up to date.
- Nothing generated is staged: `build/bin`, `frontend/dist`, covers, images in the root.
