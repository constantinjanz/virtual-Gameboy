# Virtual Game Boy

A from-scratch Nintendo Game Boy DMG emulator written in strict TypeScript. It
runs entirely in the browser: choose or drop a `.gb` file, and the ROM stays on
your device. There is no backend, analytics, or runtime emulator dependency.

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
npm run test
npm run test:roms
npm run typecheck
npm run build
```

| Suite | Coverage at the Milestone 8 checkpoint |
| --- | --- |
| SingleStepTests/sm83 | 500 opcode fixture files / 500,000 vectors |
| Blargg CPU | `cpu_instrs` and `instr_timing` pass |
| Mooneye timer | 13 acceptance ROMs pass |
| Mooneye MBC1 | All 13 `emulator-only/mbc1` ROMs pass |
| dmg-acid2 | Framebuffer matches the canonical DMG reference hash |
| Blargg sound | All 12 individual `dmg_sound` groups and aggregate pass |
| Manual browser game | User-supplied MBC1 game loaded, played, and produced audible sound at 1x |
| Type/build | Strict core/web/test configs and production build pass |

Exact commands, unedited output, fixture revisions/hashes, honest failed or
pending manual checks, and hardware notes are recorded in [PROGRESS.md](PROGRESS.md).
Open-source ROM fixtures and their licenses are documented in
[tests/roms/README.md](tests/roms/README.md).

## ROMs, privacy, and trademarks

No commercial ROMs are provided or downloaded by this project. Use only ROM
images you are legally entitled to use. ROM bytes are processed locally and are
not uploaded; battery RAM remains in this browser's IndexedDB. Clearing site
data removes those saves.

Game Boy and Nintendo are trademarks of Nintendo. This independent project is
not affiliated with or endorsed by Nintendo.
