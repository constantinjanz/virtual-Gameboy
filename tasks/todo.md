# Milestone 4 - PPU + Graphics

- [x] Start `codex/milestone-4` from verified Milestone 3 commit `290a9b2`.
- [x] Audit Pan Docs LCD timing, STAT behavior, pixel priority, and OAM DMA.
- [x] Pin and attribute a distributable `dmg-acid2` fixture plus reference output.
- [x] Implement the pure PPU state machine for modes 2, 3, 0, and 1.
- [x] Implement LY/LYC, STAT blocking, VBlank/STAT interrupts, and LCD enable transitions.
- [x] Render BG, window, and DMG sprites into a 160x144 palette-index framebuffer.
- [x] Implement the 10-sprite scanline limit, OAM/X ordering, palettes, and priority rules.
- [x] Implement OAM DMA timing and CPU bus restrictions through the MMU.
- [x] Add `GameBoy.runFrame()` around the exact 70,224-dot PPU frame boundary.
- [x] Add browser canvas rendering with a four-shade green palette and integer scaling.
- [x] Add focused unit tests and a deterministic `dmg-acid2` framebuffer hash gate.
- [x] Browser-smoke both ROM load paths, canvas output, cadence, and console errors.
- [x] Re-run all unit/ROM gates, strict typechecks, and the production build.
- [x] Resolve staff-level review findings and record exact outputs in `PROGRESS.md`.
- [x] Commit the completed milestone and stop for review.

## Review

Implemented a dot-timed PPU, scanline compositor, phase-aware OAM DMA/PPU
interaction, four-dot STAT-write transient, browser renderer, and canonical
dmg-acid2 gate. Staff review found OBJ-disabled timing, phase-insensitive DMA,
STAT duration, acceptance-frame, performance-evidence, and stale-comment issues;
all were fixed with focused regression tests. Final results: 768/768 tests,
517/517 ROM cases, exact dmg-acid2 framebuffer hash, 59.5 measured browser fps
over 60 frames, zero browser console warnings/errors, clean strict typechecks,
clean production build, and clean `git diff --check`.
