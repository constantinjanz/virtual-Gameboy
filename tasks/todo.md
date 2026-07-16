# Milestone 5 - Joypad + First Real Game

- [x] Start `codex/milestone-5` from verified Milestone 4 commit `4ad9753`.
- [x] Audit Pan Docs P1 matrix, interrupt edges, and DMG STOP wake behavior.
- [x] Implement pure `joypad.ts` with deterministic button/state setters.
- [x] Route FF00 through the MMU and request IF bit 4 on selected-line falling edges.
- [x] Wake STOP on the correct external joypad edge without changing HALT semantics.
- [x] Add focused matrix, selector, interrupt, multi-key, and STOP-wake unit tests.
- [x] Add configurable keyboard mapping in `src/web/input.ts`.
- [x] Integrate input with the browser shell, including repeat, blur, visibility, cancel, and default handling.
- [x] Add a browser smoke for all mappings, lifecycle, both ROM load paths, STOP wake, canvas output, and bounded cadence.
- [ ] Re-run the corrected smoke in a visible browser tab (the in-app browser blocked the final localhost rerun).
- [x] Re-run all unit/ROM gates, strict typechecks, and the production build.
- [x] Resolve staff-level review findings and record exact outputs in `PROGRESS.md`.
- [x] Commit the implementation and stop for the user-supplied Tetris playability check.

## Review

Three independent read-only reviews found and then cleared issues around ignored
autorepeats, file-chooser focus/cancel behavior, hidden-tab cadence claims, MMU
selector-edge coverage, and cadence upper bounds. The final staff and browser
re-reviews reported no remaining actionable production findings.

Automated core and build gates pass. Milestone acceptance remains open for a
visible-tab browser-smoke rerun and the required user-supplied Tetris play test.
