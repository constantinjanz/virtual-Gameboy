# Test fixtures and ROM policy

Commercial game ROMs must never be downloaded, copied, or committed to this
repository. Test fixtures are pinned so verification remains reproducible.

## SingleStepTests SM83

The primary CPU verification corpus is the `tests/fixtures/sm83` Git submodule:

- Upstream: <https://github.com/SingleStepTests/sm83>
- Revision: `f9c30210245dd691661db39f5ace022c465ecc2f`
- License: MIT, copyright 2024 SingleStepTests (see the submodule's `LICENSE`)
- Purpose: randomized register, memory, flag, M-cycle, and bus-order checks for
  every defined base and CB-prefixed SM83 opcode.

Initialize it with `git submodule update --init tests/fixtures/sm83`.

## Blargg Game Boy test ROMs

Blargg's `cpu_instrs.gb` and `instr_timing.gb` are used locally for secondary,
end-to-end CPU verification. The commonly mirrored bundle does not contain an
explicit repository-wide license grant, so its binaries are intentionally not
committed. Fetch the audited mirror into the ignored vendor directory and pin it:

```text
git clone https://github.com/retrio/gb-test-roms.git tests/roms/vendor/gb-test-roms
git -C tests/roms/vendor/gb-test-roms checkout c240dd7d700e5c0b00a7bbba52b53e4ee67b5f15
```

Audited inputs:

- `cpu_instrs/cpu_instrs.gb` — MD5 `662f04537286d13ee55a6df9de4dce24`
- `instr_timing/instr_timing.gb` — MD5 `b417d5d06c3382ab5836b5d365184f36`

Attribution: Shay Green (Blargg), Game Boy emulator test ROM suite. Mirror revision
and hashes above are recorded for provenance, not as a claim that the mirror's
contents are covered by the repository's own license.

Run the mandatory, hash-checked CPU ROM gate with `npm run test:roms`. Unlike the
normal unit-test command's optional local-ROM discovery, this command fails if the
Blargg files are missing, altered, or replaced, or if the SingleStepTests submodule
is not initialized with all 500 JSON files.

## Mooneye timer acceptance ROMs

The 13 Milestone 3 timer ROMs are committed under `tests/roms/mooneye` because
Mooneye is explicitly MIT-licensed. The complete upstream license notice is kept
at `tests/roms/mooneye/LICENSE`.

- Upstream: <https://github.com/Gekkio/mooneye-test-suite>
- Official prebuilt bundle: `mts-20240926-1737-443f6e1`
- Source revision: `443f6e1f2a8d83ad9da051cbb960311c5aaaea66`
- Archive: <https://gekkio.fi/files/mooneye-test-suite/mts-20240926-1737-443f6e1/mts-20240926-1737-443f6e1.zip>
- Archive SHA-256: `5cf50314cd3d42ec8f423b0a71b9ab6dbfad2386d8d88f03687af1b5b5baba71`
- Attribution: copyright 2014-2022 Joonas Javanainen and contributors.

Committed ROM SHA-256 values:

```text
div_write.gb   2be1e4da6fa24b9123d2a8bae47dd0d6f5e97e1855186c0c0f49e6d213eebfff
rapid_toggle.gb 59fe311058895c39475f74bcffb7d4f29272edb74e75d2cfe860c1a9d033b68a
tim00.gb       2193036c1628efd9ba86e5729292ef716d6ff3178cfa2abb9797709cd40252e8
tim00_div_trigger.gb 5cafdf474dfa7507b0db596118ad7bc65a6d5d652ee4232263dd028e7f2462b7
tim01.gb       b6f5043eae7fd2b2c3dc098ff16f664c8eb5699523616d84274669cf90c17fe7
tim01_div_trigger.gb 73c1e2677a2a122a285aa052e232153b133873c68cbcbf1cf41aa3d0a1b80a96
tim10.gb       fe3b0b292341d5ff26c9db3f6c9f3ba8a3d6e8b63977c61767a457962bd1faed
tim10_div_trigger.gb d83c7acf20a0315486ed77db4f873db40fff6099564f8e250df66274a304b1b9
tim11.gb       624fd3ad3ede2790095162cfa212e488825072a0ecc287ff0e88da6c5d7040f1
tim11_div_trigger.gb 3f60bc3d2ba63bd9209706332dd6d0ef59ad09ada8dede0caa9e2e5132ed102e
tima_reload.gb 1ca70c725bd1e027b07d3058839bd140eccddd9f4ca41305c4f8ab3acaff8a98
tima_write_reloading.gb 7d9a6d5ada792596621f8bfdf257112887b2dd01d98e0f91a253afd6e05d0540
tma_write_reloading.gb e48ff98d4f363b92e92bdabe86253fcf63f648964e3a61e73d52aedcba3e5ab2
```

The harness recognizes Mooneye's documented `LD B,B` breakpoint and asserts the
pass register fingerprint `B/C/D/E/H/L = 3/5/8/13/21/34`. It initializes SC to
`$FF`, as allowed when no external serial runner is attached; PPU/LY timing uses
the production core.

## dmg-acid2

Milestone 4 commits the canonical MIT-licensed dmg-acid2 v1.0 ROM and DMG
reference image under `tests/roms/dmg-acid2`. The upstream license is preserved
in the same directory.

- Upstream: <https://github.com/mattcurrie/dmg-acid2>
- Release tag: `v1.0`, source revision `dc2295408f881637ff69f784d8d93f3d2db30181`
- ROM release asset: <https://github.com/mattcurrie/dmg-acid2/releases/download/v1.0/dmg-acid2.gb>
- Attribution: copyright 2020 Matt Currie.

Pinned SHA-256 values:

```text
dmg-acid2.gb     464e14b7d42e7feea0b7ede42be7071dc88913f75b9ffa444299424b63d1dff1
reference-dmg.png ca966d50895c7efef05838590d148c2cbfd7fba57dab986f25b35b4da71abb57
LICENSE           2b5ed6f8abbded3913a08ebe8f4eedb340735efc3b024570244d6efa73418044
```

The ROM reaches its documented screenshot breakpoint at `PC=$02D7`, `B=$00`
after ten frames. Converting the reference image's four grayscale values to core
shade indices `0..3` yields the expected raw framebuffer SHA-256:
`f844ea760a6f1fe137f7f992c7ab1c72d34c7fcd3a807b4174a78eb04a32a458`.
