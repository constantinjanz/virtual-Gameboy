# Milestone 7 - APU + Browser Audio

- [x] Start `codex/milestone-7` from Milestone 6 checkpoint `c73aa06`.
- [x] Audit Pan Docs APU registers, DIV-APU sequencing, channel quirks, mixer, and DMG high-pass behavior.
- [x] Define a pure deterministic stereo-sample callback contract with no DOM dependencies or per-cycle allocations.
- [x] Implement NR10-NR52 register mapping, read masks, master power, wave RAM, and post-boot state.
- [x] Implement both pulse channels, duty timers, length, envelopes, CH1 shadow-frequency sweep, and overflow behavior.
- [x] Implement wave playback, volume shifts, active DMG wave-RAM access, and documented retrigger corruption.
- [x] Implement noise periods, 15/7-bit LFSR operation, length, envelopes, and lock-up behavior.
- [x] Implement NR50/NR51 stereo mixing, DAC conversion, and DMG high-pass filters.
- [x] Wire APU stepping to the timer/MMU/GameBoy cycle path and expose deterministic audio samples.
- [x] Implement an AudioWorklet bridge with SharedArrayBuffer ring buffer and message fallback.
- [x] Add bounded ±0.5% buffer-fill rate control and safe browser audio gesture/lifecycle handling.
- [x] Add focused APU, timer-edge, mixer, resampler, ring-buffer, and browser audio tests.
- [x] Add only clearly redistributable Blargg sound fixtures; otherwise document local hash-pinned execution honestly.
- [x] Run all unit/ROM/type/build gates plus every available browser/audio verification.
- [x] Resolve staff review findings and record exact outputs/known sound-test failures in `PROGRESS.md`.
- [x] Commit the implementation checkpoint and stop for review.

## Review

Implemented all four channels, DIV-APU timing, mixing/filtering, and both
AudioWorklet transports. Final gates: 887/887 tests, 543/543 ROM checks, all 12
individual `dmg_sound` groups plus aggregate, strict typecheck, and production
build. The in-app browser loaded cleanly but could not resume Web Audio; the
bridge now fails that condition cleanly after five seconds. Audible output and
user-supplied Tetris music remain open, as do Milestone 5's Tetris check and
Milestone 6's real browser reload/battery-game check.
