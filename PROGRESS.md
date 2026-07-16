# Virtual Game Boy progress

## Milestone status

| Milestone | Status | Verification |
| --- | --- | --- |
| 1 — Scaffold + Cartridge | Complete | 81 unit tests; typecheck; build; browser smoke |
| 2 — CPU | Not started | — |
| 3 — Timer + Interrupt timing | Not started | — |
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
