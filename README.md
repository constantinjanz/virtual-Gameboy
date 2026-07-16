# Virtual Game Boy

A from-scratch Nintendo Game Boy DMG emulator written in strict TypeScript. It
runs entirely in the browser: choose or drop a `.gb` file, and the ROM stays on
your device. There is no backend, analytics, or runtime emulator dependency.

**[▶ Try it live](https://virtual-gameboy.vercel.app)** · No install required.
Bring your own legally obtained `.gb` ROM.

<!--
  Screenshot placeholder. Capture the app shell (no commercial ROM loaded) and
  save it to docs/screenshot.png, then uncomment the block below.

  <p align="center">
    <img src="docs/screenshot.png" alt="Virtual Game Boy running in a browser" width="640">
  </p>
-->

It passes the SM83 single-step suite, Blargg's CPU/timing/sound ROMs, the
Mooneye timer and MBC1 suites, and renders dmg-acid2 to the canonical
reference hash. Every claim is reproducible — see [Verification](#verification).

This is an accuracy-tested DMG emulator, not a universal Game Boy implementation.
See [Compatibility and known limits](#compatibility-and-known-limits) before
assuming a particular cartridge will work.

## Features

- Complete SM83 base and CB-prefixed instruction sets, interrupt dispatch,
  HALT/HALT bug, minimal STOP, and delayed EI behavior.
- M-cycle bus timing, DMG memory map, timer edge behavior, OAM DMA, and joypad
  matrix/interrupts.
- Dot-driven PPU modes with background, window, 8x8/8x16 sprites, DMG priority,
  palettes, and a 160x144 framebuffer.
- Four-channel DMG APU with an AudioWorklet bridge, stereo routing, resampling,
  and shared-ring/message-buffer transports.
- ROM-only, MBC1/MBC1M, and MBC3 cartridge mapping; battery RAM is saved in
  IndexedDB.
- Pause, reset, 1x/2x/4x speed, green/grayscale palettes, performance overlay,
  fullscreen, and an offline-capable installable app shell.

## Run locally

Node.js `^20.19.0` or `>=22.12.0` and npm are required by the pinned Vite 8
toolchain. No commercial ROM is included.

```sh
git clone https://github.com/constantinjanz/virtual-gameboy.git
cd virtual-gameboy
npm ci
npm run dev
```

Open the local URL printed by Vite, then choose or drop a legally obtained DMG
ROM. Production output can be checked with:

```sh
npm run build
npm run preview
```

PWA installation and service workers require a secure context such as HTTPS or
`localhost`. The development server deliberately does not register the offline
worker; `npm run build` generates it from the exact production asset set.
The SharedArrayBuffer audio path additionally needs the COOP/COEP headers in
`vite.config.ts`; other static hosts should configure equivalent headers or the
browser uses the message-buffer fallback.

## Controls

| Control | Input |
| --- | --- |
| D-pad | Arrow keys |
| B / A | Z / X |
| Start | Enter |
| Select | Shift |

The toolbar controls pause/resume, reset, speed, palette, overlay, and
fullscreen. Sound starts only after clicking **Enable sound**, as required by
browser autoplay policy. Sound is muted at 2x and 4x.

## Compatibility and known limits

| Area | Supported |
| --- | --- |
| Hardware | Original monochrome DMG behavior |
| Cartridge types | ROM-only `$00`; MBC1 `$01`-`$03`; MBC3 `$0F`-`$13` |
| MBC1 | ROM/RAM banking, mode register, forbidden-bank translation, MBC1M detection |
| MBC3 | ROM/RAM banking and RTC register/latch interface |
| Battery saves | External cartridge RAM for battery-backed mapper types |
| ROM capacity | Mapper-supported declarations through 2 MiB |
| RAM capacity | No RAM, 8 KiB, or 32 KiB as supported by the mapper |

Important limitations:

- CGB, SGB, link cable, boot ROM execution, and mappers other than those above
  are not implemented.
- The MBC3 RTC is a deterministic frozen clock stub. Latching and register
  writes work, but time does not advance and RTC state is not persisted.
- There are no save states. IndexedDB persistence covers battery RAM only.
- The PPU advances modes per dot but composes a scanline snapshot at the
  Mode-3-to-Mode-0 boundary; arbitrary mid-Mode-3 FIFO/raster effects and the
  LY=153 dot-4 quirk are outside the claimed accuracy scope.
- STOP implements the behavior required by current tests, not every documented
  pre-held-input edge case. Public CPU instructions remain atomic even though
  their component work is cycle-accounted internally.
- Some analog APU behavior is necessarily deterministic and approximate,
  including physical-unit-dependent DAC settling and boot-time hidden phase.
- Real-time cadence has been demonstrated on the development host. The
  `<50%`-of-one-core performance target is not yet a portable measured claim.

## Architecture

`src/core` is deterministic pure TypeScript with no DOM or browser APIs. The
browser shell in `src/web` owns file handling, Canvas, AudioWorklet, keyboard,
IndexedDB, scheduling, and service-worker registration.

```text
src/core/
  cpu.ts          SM83 execution and interrupts
  mmu.ts          bus, memory map, serial, and DMA wiring
  timer.ts        DIV/TIMA edge circuit
  ppu.ts          LCD timing and framebuffer composition
  apu.ts          four sound channels and mixer
  joypad.ts       P1 matrix and interrupt edge
  cartridge.ts    headers, ROM-only, MBC1, and MBC3
  gameboy.ts      deterministic component orchestration

src/web/
  main.ts         page lifecycle, Canvas, controls, and frame scheduler
  audio*.ts       AudioWorklet transports and resampling
  saves.ts        IndexedDB storage
  pwa.ts          production service-worker registration
```

The core communicates outward through a palette-index framebuffer, native
stereo sample callback, and joypad setter. It never reads wall-clock time or
uses randomness.

## Verification

The repository's automated gates are:

```sh
npm run test       # unit tests; no fixtures required
npm run typecheck
npm run build      # does not require the submodule or any ROM fixture
npm run test:roms  # requires the fixtures below
```

`npm run test:roms` is the only gate that needs external fixtures. It verifies
every fixture hash before running, so fetch them first:

```sh
git submodule update --init tests/fixtures/sm83
git clone https://github.com/retrio/gb-test-roms.git tests/roms/vendor/gb-test-roms
git -C tests/roms/vendor/gb-test-roms checkout c240dd7d700e5c0b00a7bbba52b53e4ee67b5f15
```

Accuracy results at the Milestone 8 checkpoint:

| Suite | What it covers | Result |
| --- | --- | --- |
| SingleStepTests/sm83 | Every defined base and CB opcode: registers, flags, memory, M-cycle bus order | 500 / 500 fixture files (500,000 vectors) |
| Blargg `cpu_instrs` | End-to-end CPU instruction behavior | Pass |
| Blargg `instr_timing` | Instruction cycle timing | Pass |
| Blargg `dmg_sound` | APU registers, length, trigger, sweep, wave | 12 / 12 groups + aggregate |
| Mooneye timer | DIV/TIMA edge circuit and reload quirks | 13 / 13 acceptance ROMs |
| Mooneye MBC1 | ROM/RAM banking, mode register, multicart | 13 / 13 `emulator-only/mbc1` ROMs |
| dmg-acid2 | PPU background, window, sprites, priority | Framebuffer matches canonical DMG reference hash |
| Unit tests | Core and web modules | 897 / 897 |
| Manual browser game | User-supplied MBC1 game | Loaded, played, audible sound at 1x |
| Type / build | Strict core/web/test configs and production build | Pass |

Exact commands, unedited output, fixture revisions/hashes, honest failed or
pending manual checks, and hardware notes are recorded in [PROGRESS.md](PROGRESS.md).
Open-source ROM fixtures and their licenses are documented in
[tests/roms/README.md](tests/roms/README.md).

## ROMs, privacy, and trademarks

**No game ROMs are included with, or downloaded by, this project.** Bring your
own legally obtained `.gb` ROM image — for example a dump of a cartridge you
own, or freely licensed homebrew. Do not ask for, and do not open issues
requesting, copyrighted ROM images.

Your ROM never leaves your device. There is no backend and no analytics: ROM
bytes are read locally in the browser, and battery RAM stays in this browser's
IndexedDB. Clearing site data removes those saves.

The only ROMs in this repository are freely distributable test ROMs, kept for
reproducible accuracy verification and credited with their licenses:

- **dmg-acid2** by Matt Currie — committed under `tests/roms/dmg-acid2/` with its
  `LICENSE`.
- **Mooneye Test Suite** by Joonas Javanainen — committed under
  `tests/roms/mooneye/` with its `LICENSE`.
- **Blargg's test ROMs** by Shay Green — *not* committed. They are fetched into
  an ignored vendor directory and pinned by hash, because the commonly mirrored
  bundle carries no explicit repository-wide license grant.
- **SingleStepTests/sm83** (MIT) — referenced as a Git submodule, not vendored.

Full provenance, revisions, and hashes are in
[tests/roms/README.md](tests/roms/README.md).

Game Boy and Nintendo are trademarks of Nintendo. This independent project is
not affiliated with or endorsed by Nintendo.
