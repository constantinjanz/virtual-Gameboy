import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const fixtures = [
  {
    path: "tests/roms/vendor/gb-test-roms/cpu_instrs/cpu_instrs.gb",
    algorithm: "md5",
    hash: "662f04537286d13ee55a6df9de4dce24",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/instr_timing/instr_timing.gb",
    algorithm: "md5",
    hash: "b417d5d06c3382ab5836b5d365184f36",
  },
  {
    path: "tests/roms/mooneye/LICENSE",
    algorithm: "sha256",
    hash: "8a9a9fe1603b7566d56978c89a6442ae1db2dd96042fb94c20b9647c47afae88",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/div_write.gb",
    algorithm: "sha256",
    hash: "2be1e4da6fa24b9123d2a8bae47dd0d6f5e97e1855186c0c0f49e6d213eebfff",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/rapid_toggle.gb",
    algorithm: "sha256",
    hash: "59fe311058895c39475f74bcffb7d4f29272edb74e75d2cfe860c1a9d033b68a",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim00.gb",
    algorithm: "sha256",
    hash: "2193036c1628efd9ba86e5729292ef716d6ff3178cfa2abb9797709cd40252e8",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim00_div_trigger.gb",
    algorithm: "sha256",
    hash: "5cafdf474dfa7507b0db596118ad7bc65a6d5d652ee4232263dd028e7f2462b7",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim01.gb",
    algorithm: "sha256",
    hash: "b6f5043eae7fd2b2c3dc098ff16f664c8eb5699523616d84274669cf90c17fe7",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim01_div_trigger.gb",
    algorithm: "sha256",
    hash: "73c1e2677a2a122a285aa052e232153b133873c68cbcbf1cf41aa3d0a1b80a96",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim10.gb",
    algorithm: "sha256",
    hash: "fe3b0b292341d5ff26c9db3f6c9f3ba8a3d6e8b63977c61767a457962bd1faed",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim10_div_trigger.gb",
    algorithm: "sha256",
    hash: "d83c7acf20a0315486ed77db4f873db40fff6099564f8e250df66274a304b1b9",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim11.gb",
    algorithm: "sha256",
    hash: "624fd3ad3ede2790095162cfa212e488825072a0ecc287ff0e88da6c5d7040f1",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tim11_div_trigger.gb",
    algorithm: "sha256",
    hash: "3f60bc3d2ba63bd9209706332dd6d0ef59ad09ada8dede0caa9e2e5132ed102e",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tima_reload.gb",
    algorithm: "sha256",
    hash: "1ca70c725bd1e027b07d3058839bd140eccddd9f4ca41305c4f8ab3acaff8a98",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tima_write_reloading.gb",
    algorithm: "sha256",
    hash: "7d9a6d5ada792596621f8bfdf257112887b2dd01d98e0f91a253afd6e05d0540",
  },
  {
    path: "tests/roms/mooneye/acceptance/timer/tma_write_reloading.gb",
    algorithm: "sha256",
    hash: "e48ff98d4f363b92e92bdabe86253fcf63f648964e3a61e73d52aedcba3e5ab2",
  },
  {
    path: "tests/roms/dmg-acid2/dmg-acid2.gb",
    algorithm: "sha256",
    hash: "464e14b7d42e7feea0b7ede42be7071dc88913f75b9ffa444299424b63d1dff1",
  },
  {
    path: "tests/roms/dmg-acid2/reference-dmg.png",
    algorithm: "sha256",
    hash: "ca966d50895c7efef05838590d148c2cbfd7fba57dab986f25b35b4da71abb57",
  },
  {
    path: "tests/roms/dmg-acid2/LICENSE",
    algorithm: "sha256",
    hash: "2b5ed6f8abbded3913a08ebe8f4eedb340735efc3b024570244d6efa73418044",
  },
];

for (const fixture of fixtures) {
  if (!existsSync(fixture.path)) {
    throw new Error(`Required test ROM is missing: ${fixture.path}. See tests/roms/README.md.`);
  }
  const actual = createHash(fixture.algorithm).update(readFileSync(fixture.path)).digest("hex");
  if (actual !== fixture.hash) {
    throw new Error(
      `Test fixture hash mismatch for ${fixture.path}: expected ${fixture.hash}, received ${actual}.`,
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

console.log(
  "Verified required fixtures: 2 Blargg MD5 hashes, 13 Mooneye timer ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.",
);
