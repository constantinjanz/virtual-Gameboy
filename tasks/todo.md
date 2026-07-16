# Milestone 6 - MBC1 + MBC3 + Persistence

- [x] Start `codex/milestone-6` from reviewed Milestone 5 commit `23d9f0d`.
- [x] Audit Pan Docs MBC1/MBC3 banking, RTC latch, RAM enable, and header constraints.
- [x] Define a pure cartridge RAM/battery interface without DOM dependencies.
- [x] Complete MBC1 types `$01-$03`, including RAM banks, mode 0/1, masking, and forbidden-bank behavior.
- [x] Implement MBC3 types `$0F-$13`, including ROM/RAM banking and deterministic frozen RTC registers/latching.
- [x] Validate mapper-specific ROM/RAM sizes, truncated data, and source-data isolation.
- [x] Add comprehensive mapper, RTC, battery import/export, and mutation-isolation unit tests.
- [x] Add IndexedDB battery persistence keyed by exact parsed title plus stored global checksum.
- [x] Load saves before starting emulation and flush dirty battery RAM safely on replacement/lifecycle events.
- [x] Add browser persistence smoke coverage with generated non-commercial MBC3 ROM data.
- [x] Add pinned Mooneye `emulator-only/mbc1/*` fixtures, hashes, license attribution, and headless acceptance coverage.
- [x] Re-run all unit/ROM gates, strict typechecks, and the production build.
- [ ] Execute the visible browser persistence smoke; the in-app browser backend is unavailable in this environment.
- [ ] Verify a user-supplied battery-save game across a real page reload.
- [x] Resolve all P0-P2 implementation review findings and paste actual results into `PROGRESS.md`.
- [x] Prepare the implementation checkpoint commit and stop for review.

## Review

Automated implementation gates are green. Staff review found no remaining
P0-P2 implementation issue. The browser harness was typechecked and served with
HTTP 200 responses, but no browser backend was available to execute it; a real
page termination/reload with a user-supplied battery game therefore remains the
acceptance gate. Milestone 5's Tetris check also remains open and is not claimed.
