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
