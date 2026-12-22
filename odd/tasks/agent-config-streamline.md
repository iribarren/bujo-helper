# Agent configuration streamlining

Status: done on branch `chore/agent-config-streamline` (2026-12-22). Not pushed.

## Objective

Give the repository an instruction file. Until now the rules were spread over `ROADMAP.md`
("Shared conventions") and the README, so each session found them again.

## Decisions

- Tier: free with donations. Any revenue, donations included, needs a terms check of each
  source first; roadmap item 49 already says how.
- `AGENTS.md` is the source of the rules, because the user works with more than one agent.
  `CLAUDE.md` holds `@AGENTS.md` and Claude-only notes.
- `AGENTS.md` summarises the shared conventions and points to `ROADMAP.md` for the full
  text. The roadmap keeps them, because roadmap sessions read them there.
- No project settings file: the global setup already blocks secrets, force pushes, tag
  pushes and publish commands.

## Tasks

- [x] T1 `AGENTS.md` (86 lines) and `CLAUDE.md`.
- [x] T2 `.github/workflows/ci.yml`: frontend tests, `go vet` and Go tests on pushes to
  `main` and on pull requests. Until now tests ran only on a release tag, and the Go tests
  never ran in CI.
- [x] T3 `.gitignore`: `.codegraph/` (it was ignored only in this clone's `info/exclude`).

## Checks (2026-12-22, local, Linux)

- `go vet -tags webkit2_41 ./...`: exit 0.
- `go test -tags webkit2_41 ./internal/... ./cmd/... .`: all packages ok.
- `npm test` in `frontend/`: 25 files, 860 tests passed.
- The new workflow has not run on GitHub yet: it runs on the first push of this branch
  as a pull request.

## Follow-ups found by the audit (not done here)

1. `wails.json` holds the author's personal e-mail, in a public repository.
2. Release archives ship without `LICENSE` and without the third-party notices.
3. `ROADMAP.md` (1,015 lines) is about 96% backlog and history, and the README has 1,328
   lines. Consider moving done items to a history file.
4. The branch `spike/gomobile-pages` (worktree `../bujo-helper-worktrees/spike-gomobile`)
   has 9 commits that exist on one machine only.
5. Engram holds this project's memory under the old name `cover-downloader`.
