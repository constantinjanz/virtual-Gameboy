import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const fixtures = [
  {
    path: "tests/roms/vendor/gb-test-roms/cpu_instrs/cpu_instrs.gb",
    md5: "662f04537286d13ee55a6df9de4dce24",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/instr_timing/instr_timing.gb",
    md5: "b417d5d06c3382ab5836b5d365184f36",
  },
];

for (const fixture of fixtures) {
  if (!existsSync(fixture.path)) {
    throw new Error(`Required test ROM is missing: ${fixture.path}. See tests/roms/README.md.`);
  }
  const actual = createHash("md5").update(readFileSync(fixture.path)).digest("hex");
  if (actual !== fixture.md5) {
    throw new Error(
      `Test ROM hash mismatch for ${fixture.path}: expected ${fixture.md5}, received ${actual}.`,
    );
  }
}

const sm83Directory = "tests/fixtures/sm83/v1";
if (!existsSync(sm83Directory)) {
  throw new Error(`SingleStepTests fixture is missing: ${sm83Directory}. Initialize the submodule.`);
}
const sm83FileCount = readdirSync(sm83Directory).filter((name) => name.endsWith(".json")).length;
if (sm83FileCount !== 500) {
  throw new Error(`Expected 500 SingleStepTests JSON files, found ${String(sm83FileCount)}.`);
}

console.log("Verified required ROM fixtures: 2 Blargg MD5 hashes and 500 SingleStepTests files.");
