# Virtual Game Boy progress

## Milestone status

| Milestone | Status | Verification |
| --- | --- | --- |
| 1 — Scaffold + Cartridge | Complete | 81 unit tests; typecheck; build; browser smoke |
| 2 — CPU | Complete | 500 SM83 opcode files; Blargg CPU/timing; 720 tests; typecheck; build |
| 3 — Timer + Interrupt timing | Complete | 13 Mooneye timer ROMs; 742 tests; typecheck; build |
| 4 — PPU | Not started | — |
| 5 — Joypad | Not started | — |
| 6 — MBC1 + MBC3 + persistence | Not started | — |
| 7 — APU | Not started | — |
| 8 — Polish | Not started | — |

## Milestone 1 — Scaffold + Cartridge

Completed on 2026-07-16.

### Delivered

- Strict Vite 8.1.5, TypeScript 7.0.2, and Vitest 4.1.10 scaffold with no runtime dependencies.
- Pure TypeScript cartridge-header parser with mapper, size, title, and checksum metadata.
- ROM-only type `$00` cartridge mapping with immutable 32 KiB ROM data.
- Framework-free `.gb` file input and drag/drop cartridge inspector.
- Test-only browser harness that generates fake ROM data in memory; no ROM binaries are committed.

### Accuracy notes

- ROM size codes `$52`–`$54` are exposed as unofficial/uncertain because Pan Docs says their source and accuracy are uncertain.
- Newer title/manufacturer overlap is ambiguous; Milestone 1 intentionally follows the approved 15-byte CGB / 16-byte legacy policy.
- Type `$00` external-RAM reads deterministically return `$FF`; Pan Docs does not guarantee the open-bus value.

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy

 Test Files  1 passed (1)
      Tests  81 passed (81)
   Start at  14:58:52
   Duration  603ms (transform 95ms, setup 0ms, import 141ms, tests 38ms, environment 0ms)
```

`npm.cmd run typecheck`:

```text
> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json
```

`npm.cmd run build`:

```text
> virtual-gameboy@0.1.0 build
> npm run typecheck && vite build

> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json

vite v8.1.5 building client environment for production...
transforming...✓ 6 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                 0.51 kB │ gzip: 0.32 kB
dist/assets/index-BxP4-JjN.css  2.20 kB │ gzip: 1.07 kB
dist/assets/index-UPaxcHFt.js   9.22 kB │ gzip: 3.53 kB

✓ built in 217ms
```

Browser smoke checks using an in-memory, non-commercial 32 KiB fake ROM:

```text
File input: file-input-smoke.gb → SMOKE TEST → checksum 0x08/0x08 valid → mapping ready
Drag/drop:  drop-smoke.gb       → SMOKE TEST → checksum 0x08/0x08 valid → mapping ready
Console warnings/errors: 0
```

All required Milestone 1 checks passed. No failures are carried forward.

## Milestone 2 — SM83 CPU + MMU

Completed on 2026-07-16.

### Delivered

- Pure TypeScript SM83 core with the full base and CB-prefixed instruction sets,
  exact flags, conditional timings, stack ordering, DAA, invalid-opcode lock-up,
  HALT/HALT bug, minimal STOP with external wake, and delayed EI semantics.
- Five-source interrupt controller behavior with IE/IF masking, priority, RETI,
  and five-M-cycle dispatch.
- M-cycle bus contract and DMG memory map: cartridge, VRAM, WRAM, echo RAM, OAM,
  unusable range, mapped/open-bus I/O, HRAM, and IE.
- Deterministic post-boot DMG CPU and I/O state without a boot ROM.
- Falling-edge DIV/TIMA timer circuit, delayed TMA reload, DIV/TAC write glitches,
  and timer interrupt wiring. This was pulled forward because `instr_timing.gb`
  requires it; Mooneye timer acceptance remains Milestone 3's gate.
- Type `$01` MBC1 ROM banking without external RAM, pulled forward for Blargg's
  aggregate ROM. RAM banking and persistence remain Milestone 6 work.
- Cycle-timed internal serial completion (1024 M-cycles) plus an observational
  serial-byte hook for headless test output.

### Accuracy and fixture notes

- SingleStepTests revision `f9c30210245dd691661db39f5ace022c465ecc2f`
  contains 500 files / 500,000 randomized vectors. All are executed. Its HALT
  and STOP files append two non-instruction idle cycles, omit low-power state,
  and model STOP as one byte; the harness validates that exact upstream shape
  while separately asserting the Pan Docs/opcode-table hardware state for every
  vector. The run is 500/500 green without expected-failure masking.
- Blargg inputs are local and gitignored because the audited mirror has no
  explicit repository-wide license grant. `npm run test:roms` fails when either
  binary is absent or its audited MD5 differs.
- Unspecified RAM power-up contents are deterministically zeroed. Real hardware
  does not guarantee those values.
- This milestone does not claim PPU/APU/joypad behavior. Their mapped registers
  are only storage/open-bus scaffolding until their owning milestones.

Exact serial output asserted by the Blargg harness:

```text
cpu_instrs

01:ok  02:ok  03:ok  04:ok  05:ok  06:ok  07:ok  08:ok  09:ok  10:ok  11:ok

Passed all tests
```

```text
instr_timing


Passed
```

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  7 passed (7)
      Tests  720 passed (720)
   Start at  16:17:15
   Duration  21.27s (transform 16.20s, setup 0ms, import 5.33s, tests 32.55s, environment 2ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required ROM fixtures: 2 Blargg MD5 hashes and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy

 Test Files  2 passed (2)
      Tests  503 passed (503)
   Start at  16:15:39
   Duration  20.79s (transform 13.21s, setup 0ms, import 1.58s, tests 31.78s, environment 0ms)
```

`npm.cmd run typecheck`:

```text
> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json
```

`npm.cmd run build`:

```text
> virtual-gameboy@0.1.0 build
> npm run typecheck && vite build


> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json

vite v8.1.5 building client environment for production...
transforming...✓ 6 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  0.51 kB │ gzip: 0.32 kB
dist/assets/index-BxP4-JjN.css   2.20 kB │ gzip: 1.07 kB
dist/assets/index-cSx6rOgJ.js   10.03 kB │ gzip: 3.79 kB

✓ built in 115ms
```

All Milestone 2 implementation and required ROM gates pass. No ordinary base or
CB opcode, Blargg CPU group, or instruction-timing failure is carried forward.

## Milestone 3 - Timer + Interrupt timing

Completed on 2026-07-16.

### Delivered

- DIV/TIMA/TMA/TAC falling-edge behavior with all four frequencies, DIV/TAC
  write glitches, one-M-cycle overflow delay, TMA reload, and timer IF.
- Bus-level tests for TIMA writes in overflow cycle A and reload cycle B, TMA
  writes in B, and DIV/TAC writes while reload is pending.
- STOP now resets the complete system counter without adding a bus cycle, freezes
  it while stopped, and resumes it only after an explicit wake.
- Interrupts raised during opcode fetch suppress that opcode and use the fetch as
  the first wait state, preserving the five-M-cycle dispatch duration.
- A headless Mooneye register-fingerprint harness plus all 13 timer acceptance
  ROMs from the pinned, MIT-licensed official prebuilt bundle.
- SHA-256 verification for every committed Mooneye ROM and its license notice.

### Accuracy and fixture notes

- Mooneye `rapid_toggle` initially failed with `BC=$FFD8` instead of the
  hardware-verified `$FFD9`. An instruction trace showed TIMA overflowed on the
  correct TAC falling edge, but IF became visible during the following opcode
  fetch. Suppressing that fetched opcode fixed the root cause; the ROM now passes.
- Pan Docs currently conflicts on a TMA write during reload cycle B: the summary
  register page says the old TMA value transfers, while the detailed timer-circuit
  page says the new value transfers. The core follows the detailed circuit, and
  Mooneye `tma_write_reloading.gb` passes.
- The hidden lower divider byte at boot-ROM hand-off remains the deterministic
  `$CC` phase assumption introduced in Milestone 2. It is not directly readable,
  but its phase is hardware-observable; the committed tests reset DIV before
  making their timing assertions.
- Mooneye bundle `mts-20240926-1737-443f6e1` maps to source revision
  `443f6e1f2a8d83ad9da051cbb960311c5aaaea66`. Full attribution, archive hash,
  individual ROM hashes, and the upstream MIT license are under `tests/roms`.

### Acceptance detail

`npm.cmd exec vitest run tests/roms/blargg.test.ts tests/roms/mooneye.test.ts -- --reporter=verbose`:

```text
 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy

 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > div_write.gb reaches the pass fingerprint 183ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > rapid_toggle.gb reaches the pass fingerprint 7ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim00.gb reaches the pass fingerprint 4ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim00_div_trigger.gb reaches the pass fingerprint 3ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim01.gb reaches the pass fingerprint 6ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim01_div_trigger.gb reaches the pass fingerprint 3ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim10.gb reaches the pass fingerprint 2ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim10_div_trigger.gb reaches the pass fingerprint 2ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim11.gb reaches the pass fingerprint 2ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tim11_div_trigger.gb reaches the pass fingerprint 3ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tima_reload.gb reaches the pass fingerprint 3ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tima_write_reloading.gb reaches the pass fingerprint 2ms
 ✓ tests/roms/mooneye.test.ts > Mooneye timer acceptance ROMs > tma_write_reloading.gb reaches the pass fingerprint 2ms
 ✓ tests/roms/blargg.test.ts > Blargg CPU ROMs > cpu_instrs reports every group and passes 15832ms
 ✓ tests/roms/blargg.test.ts > Blargg CPU ROMs > instr_timing passes 165ms
 ✓ tests/roms/blargg.test.ts > Blargg CPU ROMs > individual SP/HL group passes 644ms

 Test Files  2 passed (2)
      Tests  16 passed (16)
   Start at  16:55:51
   Duration  17.36s (transform 317ms, setup 0ms, import 444ms, tests 16.87s, environment 1ms)
```

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  8 passed (8)
      Tests  742 passed (742)
   Start at  16:56:26
   Duration  26.44s (transform 18.97s, setup 0ms, import 8.71s, tests 44.39s, environment 4ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required fixtures: 2 Blargg MD5 hashes, 13 Mooneye ROM SHA-256 hashes, the Mooneye license, and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  3 passed (3)
      Tests  516 passed (516)
   Start at  16:57:03
   Duration  30.66s (transform 19.75s, setup 0ms, import 3.85s, tests 53.74s, environment 1ms)
```

`npm.cmd run typecheck`:

```text
> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json
```

`npm.cmd run build`:

```text
> virtual-gameboy@0.1.0 build
> npm run typecheck && vite build


> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json

vite v8.1.5 building client environment for production...
transforming...✓ 6 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  0.51 kB │ gzip: 0.32 kB
dist/assets/index-BxP4-JjN.css   2.20 kB │ gzip: 1.07 kB
dist/assets/index-cSx6rOgJ.js   10.03 kB │ gzip: 3.79 kB

✓ built in 182ms
```

All Milestone 3 implementation and required acceptance gates pass. No timer,
interrupt-timing, CPU, or build failure is carried forward.
