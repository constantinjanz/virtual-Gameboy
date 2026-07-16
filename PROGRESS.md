# Virtual Game Boy progress

## Milestone status

| Milestone | Status | Verification |
| --- | --- | --- |
| 1 — Scaffold + Cartridge | Complete | 81 unit tests; typecheck; build; browser smoke |
| 2 — CPU | Complete | 500 SM83 opcode files; Blargg CPU/timing; 720 tests; typecheck; build |
| 3 — Timer + Interrupt timing | Complete | 13 Mooneye timer ROMs; 742 tests; typecheck; build |
| 4 — PPU | Complete | dmg-acid2 framebuffer hash; 768 tests; 59.5 fps browser gate; typecheck; build |
| 5 — Joypad | Implementation complete; acceptance pending | 791 tests; 517 ROM tests; real-game browser smoke passed; Tetris start-to-finish pending |
| 6 — MBC1 + MBC3 + persistence | Implementation complete; acceptance pending | 847 tests; 530 ROM checks; 13 Mooneye MBC1 ROMs; real MBC1 game loaded; save reload pending |
| 7 — APU | Implementation complete; acceptance pending | 887 tests; 543 ROM checks; all 12 `dmg_sound` groups + aggregate; audible 1x browser output passed; Tetris music pending |
| 8 — Polish | Implementation complete; manual acceptance pending | 897 tests; 543 ROM checks; control/responsive browser smoke; controlled offline reload; typecheck; build |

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

## Milestone 4 - PPU + Graphics

Completed on 2026-07-16.

### Delivered

- Pure TypeScript, dot-driven DMG PPU state machine with 456-dot scanlines,
  154-line / 70,224-dot frames, Modes 0-3, LY/LYC, shared-line STAT blocking,
  VBlank/STAT interrupts, LCD enable transitions, and CPU VRAM/OAM arbitration.
- Scanline compositor for the DMG background, window, and objects, including
  signed/unsigned tile addressing, SCX/SCY wrapping, the internal window line
  counter, DMG palettes, flips, 8x16 objects, the first-ten-object limit, and
  DMG X/OAM priority.
- OAM DMA at one byte per M-cycle for 160 M-cycles, with raw source reads and
  DMG CPU access restricted to HRAM for the complete transfer.
- `GameBoy.runFrame()` integration and a browser rAF accumulator targeting the
  DMG's 4,194,304 Hz / 70,224-dot cadence (approximately 59.7275 fps).
- A preallocated 160x144 `ImageData` path, four-shade green palette, and integer
  CSS scaling; no per-frame framebuffer or image allocation is performed.
- Canonical MIT-licensed dmg-acid2 v1.0 ROM, DMG reference image, upstream
  license, SHA-256 fixture verification, and deterministic framebuffer gate.
- A dev-only browser smoke page that drives both real ROM-loading event paths;
  verification confirmed it is absent from the production bundle.

### Accuracy and fixture notes

- The PPU advances per dot, but pixel composition is a scanline snapshot at the
  Mode 3 to Mode 0 boundary rather than a FIFO. dmg-acid2 explicitly performs
  its raster writes in Mode 2, so this is sufficient for its acceptance image;
  passing it does not claim arbitrary mid-Mode-3 raster/FIFO accuracy.
- Mode 3 includes SCX, window-start, and object-fetch penalties and remains in
  the documented 172-289-dot range. More obscure FIFO fetch interactions and
  the LY=153 dot-4 quirk remain outside this milestone's claimed coverage.
- The recorded DMG boot hand-off values LCDC=`$91`, STAT=`$85`, and LY=`$00`
  do not specify a hidden dot phase. The core preserves that visible snapshot
  and deterministically normalizes to line-0 Mode 2 on the first emulated dot.
- A DMG STAT write installs the transient all-enables value for exactly four
  dots before committing the requested bits, including shared-line transitions
  that occur within that M-cycle.
- Mode 2 examines one OAM entry every two dots, so DMA affects only entries
  scanned while it is active. Mode 3 snapshots tile/attribute data at each
  scheduled object fetch and substitutes the DMA unit's current 16-bit word
  during a conflict, matching the behavior described by Pan Docs within the
  documented scanline-renderer scope.
- A CPU instruction is still atomic at the public CPU boundary. PPU frames are
  exactly 70,224 dots, while `runFrame()` can finish the instruction containing
  the frame edge before returning.
- The final Node acceptance run produced ten-frame output in 144 ms versus
  approximately 167.4 ms of DMG time, and the browser sustained 59.5 fps. These
  prove real-time throughput on this host, not the separate `<50% of one core`
  utilization target; no portable utilization gate is claimed yet.
- dmg-acid2 v1.0 is pinned to source revision
  `dc2295408f881637ff69f784d8d93f3d2db30181`. Fixture and license hashes are
  recorded in `tests/roms/README.md` and checked before the ROM suite runs.

### dmg-acid2 acceptance

The core reached the ROM's ten-frame breakpoint (`PC=$02D7`, `B=$00`) and its
160x144 palette-index buffer matched SHA-256
`f844ea760a6f1fe137f7f992c7ab1c72d34c7fcd3a807b4174a78eb04a32a458`.

`npm.cmd exec vitest run tests/roms/dmg-acid2.test.ts -- --reporter=verbose`:

```text
 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy

 ✓ tests/roms/dmg-acid2.test.ts > dmg-acid2 > matches the canonical DMG framebuffer at the ten-frame breakpoint 144ms

 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  18:10:20
   Duration  1.05s (transform 237ms, setup 0ms, import 320ms, tests 148ms, environment 0ms)
```

The committed canonical DMG reference below is byte-for-byte equivalent to the
core output after converting its four grayscale values to palette indices:

![Canonical dmg-acid2 DMG output](tests/roms/dmg-acid2/reference-dmg.png)

### Browser smoke

The local dev-only smoke page loaded the pinned ROM through the actual file
input and drag/drop handlers, inspected the live canvas, and measured 60
emulated frame-counter increments against browser time:

```text
Passed: file input, drag/drop, live 160x144 canvas, integer scaling, multi-shade output, and 59.5 measured fps.
dmg-acid2-dropped.gb is running locally. Target cadence: 59.7 frames per second.
Console warnings/errors: []
Browser smoke harness absent from production bundle.
```

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  10 passed (10)
      Tests  768 passed (768)
   Start at  18:08:25
   Duration  36.51s (transform 25.37s, setup 0ms, import 14.25s, tests 68.57s, environment 5ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required fixtures: 2 Blargg MD5 hashes, 13 Mooneye timer ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  4 passed (4)
      Tests  517 passed (517)
   Start at  18:09:11
   Duration  36.69s (transform 22.66s, setup 0ms, import 5.23s, tests 68.19s, environment 2ms)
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
transforming...✓ 11 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  0.51 kB │ gzip:  0.32 kB
dist/assets/index-COi9nNrZ.css   2.49 kB │ gzip:  1.15 kB
dist/assets/index-CGAoQs_3.js   38.74 kB │ gzip: 12.63 kB

✓ built in 328ms
```

All required Milestone 4 implementation, canonical graphics acceptance,
regression, browser, typecheck, and production-build gates pass. No acceptance
failure is carried forward; the cross-device CPU-utilization target remains
explicitly unclaimed.

## Milestone 5 - Joypad + First Real Game

Implementation checkpoint on 2026-07-16. Milestone acceptance is still pending.

### Delivered

- Pure, DOM-free DMG P1 matrix with active-low action/direction selection, all
  eight buttons, both-group wiring, selector-write edges, and deterministic
  atomic button-state setters.
- MMU ownership of `$FF00`, joypad IF bit 4 requests, preserved CPU bus timing,
  and external input updates that remain live while OAM DMA blocks CPU access.
- Selected P10-P13 falling-edge wake from the existing minimal STOP model,
  independent of IE/IME, while HALT continues to use normal `IE & IF` rules.
- Configurable browser mapping: arrows = D-pad, Z/X = B/A, Enter = Start, and
  either Shift = Select.
- Physical-key tracking for aliases and multiple simultaneous inputs, ignored
  browser autorepeat, shortcut/text-control protection, file-chooser focus and
  cancel handling, blur/visibility release, listener disposal, and explicit
  animation-loop restart after STOP wake.
- A dev-only browser smoke that uses dmg-acid2 for the file-input path and a
  generated, non-commercial 32 KiB STOP/wake ROM for drag/drop. A visible run
  checks every mapping, lifecycle behavior, STOP wake, post-input canvas output,
  and a bounded 58-62 fps cadence.

### Accuracy and acceptance notes

- Pan Docs says STOP terminates when a selected P10-P13 line goes low. Fresh
  selected falling edges implement that behavior and request IF bit 4 in the
  same transition.
- The CPU still has the explicitly minimal STOP-entry model introduced in
  Milestone 2. The full Pan Docs flowchart for a wake line already held low when
  STOP executes can behave as HALT/NOP depending on pending interrupts and IME;
  that pre-held entry case is not claimed as hardware-accurate yet.
- The final corrected browser smoke was not rerun successfully: the in-app
  browser refused further localhost access under its URL policy. An earlier
  diagnostic run reached `joypad-stop-smoke.gb resumed after joypad input.` with
  no console warnings/errors, but the harness changed afterward, so that is not
  counted as a final pass. The corrected harness reports `inconclusive` rather
  than making a cadence claim when its tab is hidden.
- Tetris playability is unverified because no commercial ROM was supplied or
  added to the repository. This is the required Milestone 5 completion gate.

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  11 passed (11)
      Tests  791 passed (791)
   Start at  18:58:41
   Duration  37.60s (transform 27.88s, setup 0ms, import 14.31s, tests 68.60s, environment 6ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required fixtures: 2 Blargg MD5 hashes, 13 Mooneye timer ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  4 passed (4)
      Tests  517 passed (517)
   Start at  18:56:55
   Duration  36.72s (transform 22.83s, setup 0ms, import 5.59s, tests 68.14s, environment 2ms)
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
transforming...✓ 13 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  0.51 kB │ gzip:  0.32 kB
dist/assets/index-D24olAmg.css   2.56 kB │ gzip:  1.17 kB
dist/assets/index-BScXXjgE.js   41.97 kB │ gzip: 13.81 kB

✓ built in 443ms
```

Automated core, regression, typecheck, build, and review gates pass. The
visible-tab browser smoke and user-supplied Tetris playability checks remain
open, so Milestone 5 is not marked complete. Milestone 6 implementation then
proceeded at the user's direction without retroactively closing those gates.

## Milestone 6 - MBC1 + MBC3 + Persistence

Implementation checkpoint on 2026-07-16. Milestone acceptance is still pending.

### Delivered

- Pure-core MBC1 types `$01-$03` with literal register state, ROM/RAM banking
  modes, connected-address-line masking, RAM enable semantics, 8 KiB/32 KiB
  SRAM, batteries, and MBC1M multicart wiring/detection.
- MBC3 types `$0F-$13` with seven-bit ROM banking, RAM banks, shared RAM/RTC
  enable, deterministic frozen live/latched RTC registers, exact `$00->$01`
  latching, and documented invalid-value masks.
- Mapper-specific type/ROM/RAM validation through 2 MiB, immutable declared-ROM
  cloning, trailing-padding tolerance, and truncated-data rejection.
- A DOM-free battery-RAM contract with exact-size import/export copies, dirty
  revisions, and stale-async-write protection.
- IndexedDB SRAM storage keyed by exact parsed title plus the stored big-endian
  global checksum. Saves load before execution and flush periodically, on ROM
  replacement, `pagehide`, and hidden-document transitions.
- Serialized ROM inspections and per-key storage operations. A failed final
  save resumes the current game; a failed load blocks both startup and later
  writes so unread storage cannot be overwritten by fresh SRAM.
- A generated, non-commercial MBC3 browser smoke covering store clone isolation,
  immediate replacement flush, restore-driven execution, synthetic `pagehide`,
  and periodic flushing. The harness is development-only.
- The complete 13-ROM Mooneye `emulator-only/mbc1` set from the pinned official
  MIT-licensed bundle, with SHA-256 verification and the unchanged register
  fingerprint pass protocol.

### Accuracy and persistence notes

- Fresh cartridge SRAM is deterministically filled with `$FF`; physical SRAM
  power-up contents are unspecified.
- Pan Docs describes MBC1M detection as a heuristic. This implementation
  requires the bank `$10` Nintendo logo and a valid embedded header checksum,
  reducing false positives at the cost of not detecting damaged/nonstandard
  subheaders.
- MBC3 selectors `$04-$07` mirror the four physical RAM banks through connected
  address bits. Pan Docs documents the selectors and 32 KiB maximum but does
  not explicitly state absent-bank behavior; this remains a documented
  hardware inference.
- The MBC3 RTC is intentionally a frozen functional stub: live writes, masks,
  gating, and latch snapshots work, but it does not advance. RTC register state
  is session-only and is not included in the SRAM persistence record; timer-only
  type `$0F` therefore has no persisted payload in this milestone.
- Mooneye `bits_ramg` is exhaustive and upstream budgets 360 frames. Its larger
  harness limit reflects that expected workload; traces showed forward progress
  through the address/value probe, and all 13 MBC1 ROMs pass without result
  special-casing.
- The browser smoke page and both transformed modules were served successfully
  by Vite (`HTTP 200`), but the in-app browser backend was unavailable. Source
  inspection and HTTP serving are not counted as a browser pass. Its synthetic
  `pagehide` also does not prove persistence across actual termination/reload.
- No commercial ROM was added or downloaded. A user-supplied battery game
  across a real page reload remains the required manual acceptance gate.

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  13 passed (13)
      Tests  847 passed (847)
   Start at  19:57:05
   Duration  28.03s (transform 20.26s, setup 0ms, import 15.04s, tests 60.14s, environment 7ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required fixtures: 2 Blargg MD5 hashes, 13 Mooneye timer ROMs, 13 Mooneye MBC1 ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  4 passed (4)
      Tests  530 passed (530)
   Start at  19:57:41
   Duration  27.22s (transform 16.59s, setup 0ms, import 4.31s, tests 58.18s, environment 1ms)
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
transforming...✓ 15 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  0.51 kB │ gzip:  0.32 kB
dist/assets/index-D24olAmg.css   2.56 kB │ gzip:  1.17 kB
dist/assets/index-_jR7bq9D.js   50.16 kB │ gzip: 16.32 kB

✓ built in 143ms
```

Vite development-server reachability for the browser harness:

```text
PageStatus  : 200
MainStatus  : 200
SmokeStatus : 200
PageBytes   : 535
MainBytes   : 47651
SmokeBytes  : 25574
```

Automated mapper, persistence, regression, fixture-integrity, strict-type, and
production-build gates pass. Final staff review found no remaining P0-P2
implementation issue. The visible browser run and user-supplied real-reload
battery-save check remain open, so Milestone 6 is not marked fully accepted.

## Milestone 7 - APU + Browser Audio

Implementation checkpoint on 2026-07-16. Milestone acceptance is still pending.

### Delivered

- Pure, DOM-free DMG APU with both pulse channels, CH1 frequency sweep, wave
  channel, noise LFSR, all length/envelope clocks, NR10-NR52 power/register
  behavior, stereo routing, volume, DAC polarity, and deterministic high-pass
  filtering.
- T-cycle-interleaved DIV-APU edges and channel timers. The timer, APU, MMU, and
  GameBoy share one ordered four-T-cycle M-cycle path, including DIV-write
  falling edges and exact active-wave-RAM fetch windows.
- DMG CH3 startup latency, retained sample buffer, first sample position,
  active wave-RAM redirection, and retrigger corruption behavior exercised by
  Blargg groups 09, 10, and 12.
- A core-owned 1,048,576 Hz stereo sample stream. Callback attachment changes
  only outward delivery; mixer/filter state always advances deterministically.
- Exact-phase allocation-free browser resampling, a producer/consumer shared
  ring buffer, generation-safe transferable-buffer fallback, bounded underrun
  recovery, and a ±0.5% buffer-fill rate controller.
- AudioWorklet-only browser output with click-gesture startup, serialized
  suspend/resume transitions, processor-failure recovery, a five-second startup
  failure bound, and cross-origin isolation headers for SharedArrayBuffer.
- Unit coverage for register masks/power, DIV sequencing, pulse duty, length,
  envelope, sweep, wave access/corruption, noise periods/LFSR, mixing, filters,
  resampling, rate control, and ring-buffer ordering/reset behavior.
- Hash-pinned execution of Blargg's aggregate and all 12 individual
  `dmg_sound` ROMs. The binaries remain local and gitignored under the existing
  fixture policy; their exact audited MD5 values are checked before execution.

### Accuracy and acceptance notes

- Every available individual `dmg_sound` group and the aggregate pass. The
  audited gb-test-roms bundle contains no separate `dsound` ROM, so no `dsound`
  result is claimed and no unreviewed binary was downloaded to manufacture one.
- NR10 pace writes initially reloaded the private sweep timer and failed Blargg
  group 05, case 2. The fix preserves that timer and treats zero pace as 8 only
  when it expires; a focused unit regression now protects the rule.
- Visible post-boot audio register values are reproduced. The boot ROM's hidden
  CH1 oscillator phase/length handoff is not described by the visible Pan Docs
  power-up table, so it is deterministically normalized rather than claimed as
  unit-exact.
- Pan Docs describes a short, model-dependent analog fade when DACs disconnect.
  The pure core uses an immediate deterministic disconnect instead of inventing
  a physical-unit-specific transient.
- The AudioWorklet shared and message transports compile and their queue,
  reset-generation, resampler, and controller logic are unit-tested. The in-app
  Chromium browser loaded the application with no console warning/error, but
  its `AudioContext.resume()` remained pending after both automated and native
  visible clicks. The bridge now reports that condition after five seconds;
  live buffer consumption and audible output are not counted as browser passes.
- Tetris music has not been heard because no commercial ROM was supplied or
  added. This is the required manual Milestone 7 acceptance gate, alongside the
  still-open Milestone 5 Tetris playability check.
- The first full-suite run after T-cycle integration passed 886/887 tests but
  the exhaustive Mooneye `bits_ramg` case exceeded Vitest's five-second host
  timeout (6.68 seconds under concurrent load). It passed alone unchanged. The
  final harness caps CPU-bound file workers and gives only the MBC1 group a
  15-second host allowance; its eight-million-instruction ceiling and register
  fingerprint remain unchanged. The final full run is 887/887 green.

### Blargg sound acceptance

`npm.cmd exec vitest run tests/roms/blargg-sound.test.ts -- --reporter=verbose`:

```text
 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy

 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 01-registers.gb passes 561ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 02-len ctr.gb passes 3983ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 03-trigger.gb passes 8246ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 04-sweep.gb passes 549ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 05-sweep details.gb passes 560ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 06-overflow on trigger.gb passes 441ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 07-len sweep period sync.gb passes 284ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 08-len ctr during power.gb passes 606ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 09-wave read while on.gb passes 297ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 10-wave trigger while on.gb passes 1905ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 11-regs after power.gb passes 323ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > 12-wave write while on.gb passes 1851ms
 ✓ tests/roms/blargg-sound.test.ts > Blargg DMG sound ROMs > aggregate dmg_sound passes all groups 17512ms

 Test Files  1 passed (1)
      Tests  13 passed (13)
   Start at  22:37:05
   Duration  37.96s (transform 228ms, setup 0ms, import 303ms, tests 37.12s, environment 0ms)
```

### Browser attempt

The real page loaded from Vite with the expected Milestone 7 controls and no
console warning/error. Both Playwright and native visible-browser clicks reached
the bounded environment failure:

```text
Sound could not start: The browser did not resume its AudioContext after the sound gesture.
Console warnings/errors: []
```

This is recorded as an attempted but failed browser-audio gate, not as audible
acceptance.

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  16 passed (16)
      Tests  887 passed (887)
   Start at  22:41:28
   Duration  68.54s (transform 25.91s, setup 0ms, import 5.97s, tests 187.03s, environment 6ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required fixtures: 15 Blargg MD5 hashes (CPU/timing plus aggregate and 12 individual DMG sound ROMs), 13 Mooneye timer ROMs, 13 Mooneye MBC1 ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  5 passed (5)
      Tests  543 passed (543)
   Start at  22:42:45
   Duration  63.44s (transform 23.20s, setup 0ms, import 4.86s, tests 169.02s, environment 2ms)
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
transforming...✓ 21 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                         0.51 kB │ gzip:  0.32 kB
dist/assets/audio-worklet-BWbKiVDx.js   4.26 kB
dist/assets/index-CVV284Hm.css          2.96 kB │ gzip:  1.26 kB
dist/assets/index-B2NRG8nq.js          70.69 kB │ gzip: 22.14 kB

✓ built in 348ms
```

Automated APU, sound-ROM, regression, fixture-integrity, strict-type, and
production-build gates pass. Audible browser output and user-supplied Tetris
music remain open, so Milestone 7 is not marked fully accepted.

## Milestone 8 - Polish + Offline PWA

Implementation checkpoint on 2026-07-16. The automated Milestone 8 gates pass;
manual checks that require a user-supplied commercial game or unrestricted
browser audio/fullscreen remain explicitly open.

### Delivered

- Explicit host pause/resume and power-on reset controls. Reset constructs a
  fresh deterministic machine while resetting mapper registers and preserving
  battery RAM plus the frozen MBC3 RTC state.
- 1x/2x/4x scheduler speeds with bounded catch-up debt, telemetry resets at
  lifecycle boundaries, and complete audio detachment/muting above 1x.
- Allocation-free classic-green/grayscale framebuffer conversion, fullscreen
  control, and a toggleable 500 ms FPS/emulation-speed overlay.
- A responsive one-page dark interface with visible focus/disabled states,
  integer display scaling, local-only privacy messaging, and resilient control
  labels/status reporting.
- Install manifest, 192/512/maskable PNG icons, SVG favicon, theme metadata,
  and production-only service-worker registration.
- A dependency-free post-build generator that hashes the exact production
  asset set, validates icon dimensions, and emits a versioned offline cache.
  The worker does not use `skipWaiting`; activation claims only the coherent
  current client. Exact allowlisted cache reads ignore `Vary` because Vite's
  module requests can otherwise miss an identical precached same-origin URL.
- A development-only control smoke covering load, pause/resume, reset,
  speed/audio policy, palette repaint, and overlay accessibility. It is absent
  from the production bundle.
- A project README with setup, controls, architecture, test coverage,
  compatibility, legal/privacy notes, and deliberately conservative accuracy
  limitations.

### Acceptance and accuracy notes

- The frame scheduler, display palette, and telemetry are browser-shell logic;
  they do not introduce wall-clock reads into the deterministic core.
- Mapper reset behavior has focused MBC1/MBC3 tests. Cartridge RAM revisions
  and contents survive reset, while bank/enable/mode/latch-edge registers return
  to their power-on state.
- The first offline probe exposed two real lifecycle problems: readiness was
  reported before a controller existed, and cached Vite assets could miss on
  `Vary: Origin`. Both root causes were fixed. The final production page was
  controlled before reporting ready and reloaded fully after the preview server
  was terminated.
- The in-app Chromium surface refused its fullscreen request. The control's
  failure path produced `The browser refused fullscreen mode.` with no console
  error; successful native fullscreen still needs a normal browser manual pass.
- Chrome removed the Lighthouse PWA category in Lighthouse 12, so a modern
  "Lighthouse PWA pass" no longer exists and no obsolete score is claimed.
  Chrome's replacement guidance is documented in
  <https://developer.chrome.com/blog/update-install-criteria>. Manifest fields,
  icon dimensions, responsive width, controller readiness, cache contents, and
  a real server-off reload were checked directly instead.
- The still-open user acceptance gates are unchanged: Tetris playability,
  audible Tetris music, and a real battery-backed game reload require
  user-supplied ROMs. No commercial ROM was downloaded or added.

### Browser and PWA verification

Development-only control smoke, using a generated non-commercial 32 KiB ROM:

```text
Passed: load, pause/resume, reset, 1x/2x/4x policy, palette repaint, and overlay toggle.
Console warnings/errors: []
```

Responsive and fullscreen checks:

```text
Mobile viewport: viewportWidth=375, scrollWidth=375, shellWidth=359.2, toolbarWidth=340
Fullscreen attempt: The browser refused fullscreen mode.
Fullscreen failure console warnings/errors: []
```

Production service-worker gate:

```text
Online production status: Offline app shell ready. ROMs and saves remain only on this device.
Preview server: terminated
Offline reload: Virtual Game Boy heading and complete application shell visible
Offline console warnings/errors: []
```

Production asset inspection:

```text
Name             : Virtual Game Boy
Display          : standalone
IconPurposes     : any, any, maskable
FileCount        : 10
HasServiceWorker : True
HasBrowserSmoke  : False

assets/audio-worklet-BWbKiVDx.js
assets/index-CSFt1HNO.js
assets/index-s2Uxstjj.css
icons/icon.svg
icons/icon-192.png
icons/icon-512.png
icons/icon-maskable-512.png
index.html
manifest.webmanifest
service-worker.js
```

### Verification

`npm.cmd run test`:

```text
> virtual-gameboy@0.1.0 test
> vitest run


 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  17 passed (17)
      Tests  897 passed (897)
   Start at  23:25:46
   Duration  83.77s (transform 35.72s, setup 0ms, import 11.72s, tests 230.57s, environment 8ms)
```

`npm.cmd run test:roms`:

```text
> virtual-gameboy@0.1.0 test:roms
> node scripts/verify-rom-fixtures.mjs && vitest run tests/roms

Verified required fixtures: 15 Blargg MD5 hashes (CPU/timing plus aggregate and 12 individual DMG sound ROMs), 13 Mooneye timer ROMs, 13 Mooneye MBC1 ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.

 RUN  v4.1.10 C:/Users/saeja/OneDrive/Desktop/virtual Gameboy


 Test Files  5 passed (5)
      Tests  543 passed (543)
   Start at  23:25:46
   Duration  81.95s (transform 35.10s, setup 0ms, import 8.96s, tests 220.21s, environment 2ms)
```

`npm.cmd run typecheck`:

```text
> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json
```

`npm.cmd run build`:

```text
> virtual-gameboy@0.1.0 build
> npm run typecheck && vite build && node scripts/generate-service-worker.mjs


> virtual-gameboy@0.1.0 typecheck
> tsc --noEmit -p tsconfig.core.json && tsc --noEmit -p tsconfig.web.json && tsc --noEmit -p tsconfig.test.json

vite v8.1.5 building client environment for production...
transforming...✓ 24 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                         0.75 kB │ gzip:  0.40 kB
dist/assets/audio-worklet-BWbKiVDx.js   4.26 kB
dist/assets/index-s2Uxstjj.css          5.69 kB │ gzip:  2.15 kB
dist/assets/index-CSFt1HNO.js          78.64 kB │ gzip: 24.30 kB

✓ built in 450ms
Generated service-worker.js with 10 precached resources (cache c6d0340951ac1bb6).
```

Automated control, responsive, manifest/icon, controlled-offline, exhaustive
regression, ROM-fixture, strict-type, and production-build gates pass. Native
fullscreen, audible browser sound, battery reload with a real game, and Tetris
playability/music remain manual user acceptance items, so the project status
does not overstate those results.

### Manual acceptance update - 2026-07-17

The user loaded a personally supplied DMG game through the production page,
enabled sound, exercised gameplay, and reported `WORKS`. A read-only inspection
of that same live page captured the following state:

```text
Header checksum: valid
Cartridge type: MBC1+RAM+BATTERY ($03)
Declared ROM/RAM: 256 KiB / 8 KiB
Host state: paused cleanly after testing, speed 1x, classic palette
Frame counter: 6342
Audio transport: shared AudioWorklet ring buffer
Audio context: running
Audio underruns: 0
Audio processor failed: false
```

This is a manual pass for production ROM loading, real-game execution, gameplay
input, and audible 1x browser output. It is not a start-to-finish compatibility
claim, and it does not close the separate native-fullscreen or battery-save
reload gates. The supplied ROM remains untracked and is not part of the project;
root-level `.gb` files are now ignored to prevent accidental commits while
open-source fixtures remain scoped to `tests/roms/`.
