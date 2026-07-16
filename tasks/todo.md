# Milestone 2 — SM83 CPU + MMU

- [x] Start `codex/milestone-2` from the verified Milestone 1 commit.
- [x] Audit Pan Docs, the SM83 opcode table, SingleStepTests schema, and test-ROM licenses.
- [x] Define CPU/MMU public state and M-cycle bus contracts without DOM dependencies.
- [x] Implement the full DMG memory map, echo RAM, unusable OAM behavior, IE, and IF.
- [x] Implement post-boot DMG register and I/O initialization.
- [x] Implement fetch/decode/execute for every base and CB-prefixed opcode.
- [x] Implement exact flags, conditional timing, stack behavior, DAA, STOP, HALT bug, and EI delay.
- [x] Implement interrupt priority, IME behavior, and five-M-cycle dispatch.
- [x] Add focused unit tests for CPU state, timing, interrupts, and MMU boundaries.
- [x] Add the SingleStepTests harness and run every supported opcode case.
- [x] Add attributed Blargg `cpu_instrs` and `instr_timing` ROMs plus serial harness.
- [x] Run tests, strict typechecks, production build, and headless ROM verification.
- [x] Record exact results and unresolved accuracy notes in `PROGRESS.md`.
- [x] Review and commit the completed milestone, then stop.

## Review

The CPU uses the SM83 x/y/z decode structure instead of a hand-maintained opcode
switch and charges every fetch, read, write, and internal wait through the MMU's
M-cycle bus. The core remains DOM-free. Type `$01` MBC1 ROM banking and the timer
edge circuit were pulled forward only because the required aggregate and timing
ROMs depend on them; RAM banking/persistence and the timer acceptance milestone
remain in their original milestones.

The pinned SingleStepTests corpus has two documented model disagreements: its
`10.json` and `76.json` append two idle cycles but expose no STOP/HALT state, and
its STOP PC is one byte. All 1,000 vectors in each file are still executed; the
harness validates the exact upstream shape plus the hardware-correct PC, cycle,
and low-power state. No broad expected-failure marker or CPU/ROM special case is
used. Unmapped CGB-only I/O reads `$FF` on the DMG, so Blargg's CGB-flagged
aggregate does not enter its KEY1 speed-switch path.

Final verification is green, the staff-level review findings are resolved, and
the milestone is ready for its single descriptive commit.
