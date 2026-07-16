# Milestone 3 - Timer + Interrupt Timing

- [x] Start `codex/milestone-3` from verified Milestone 2 commit `758a68b`.
- [x] Audit Pan Docs timer edge/reload behavior and pin attributable Mooneye fixtures.
- [x] Review the existing timer/MMU bus phase model against all required write collisions.
- [x] Correct DIV, TIMA, TMA, and TAC timing without weakening prior tests.
- [x] Add focused unit tests for falling edges, overflow delay, and reload-cycle writes.
- [x] Add the Mooneye register-fingerprint headless harness.
- [x] Run the complete pinned Mooneye timer acceptance directory.
- [x] Re-run SingleStepTests, Blargg CPU/timing, strict typechecks, and production build.
- [x] Resolve staff-level review findings and record exact outputs in `PROGRESS.md`.
- [x] Commit the completed milestone and stop for review.

## Review

The existing timer circuit already had the required divider-bit selection,
falling-edge increments, four-T-cycle overflow delay, and reload collisions. This
milestone added MMU-level collision coverage, fixed STOP so it resets and freezes
the system counter, and corrected interrupt sampling when IF becomes visible
during an opcode fetch. The latter was exposed by Mooneye `rapid_toggle`; the
fetched opcode is now suppressed while the complete dispatch remains five
M-cycles.

All 13 ROMs in the pinned Mooneye timer directory are committed deliberately,
SHA-256 checked, MIT-attributed, and executed by the fingerprint harness. The
staff re-review's fixture-coverage and DOM-global findings are resolved. Final
tests, ROM gates, strict typechecks, and production build are green.
