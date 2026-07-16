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
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/dmg_sound.gb",
    algorithm: "md5",
    hash: "cf1a393540f001fb3a7f2da1bc7fbc3f",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/01-registers.gb",
    algorithm: "md5",
    hash: "c89dcc0761693f0a42baf6c6a560222f",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/02-len ctr.gb",
    algorithm: "md5",
    hash: "6473a525d5ac88166abf834d83a87aef",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/03-trigger.gb",
    algorithm: "md5",
    hash: "8c0fc255250a20767cbc69e38e2fd945",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/04-sweep.gb",
    algorithm: "md5",
    hash: "62cc099e5ae87ad498a756a68113e79a",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/05-sweep details.gb",
    algorithm: "md5",
    hash: "999232ac83f639a55743432a21149551",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/06-overflow on trigger.gb",
    algorithm: "md5",
    hash: "6840a38816ae9aabe5c573b1d68e77d2",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/07-len sweep period sync.gb",
    algorithm: "md5",
    hash: "ca858a1ff9850e3e5c0e67a23913f47e",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/08-len ctr during power.gb",
    algorithm: "md5",
    hash: "554736cb56fa3eecfdbcc3dfe33ea158",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/09-wave read while on.gb",
    algorithm: "md5",
    hash: "f5dcc6b28f1795cc7cd14c16262f158c",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/10-wave trigger while on.gb",
    algorithm: "md5",
    hash: "f2a6e1c4a34bfe501b26f4e1e02e4d85",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/11-regs after power.gb",
    algorithm: "md5",
    hash: "489878d2529014556d852df9f043fd07",
  },
  {
    path: "tests/roms/vendor/gb-test-roms/dmg_sound/rom_singles/12-wave write while on.gb",
    algorithm: "md5",
    hash: "bf7c0da1e5ad89a5809d607a3c3d0888",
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
    path: "tests/roms/mooneye/emulator-only/mbc1/bits_bank1.gb",
    algorithm: "sha256",
    hash: "77c698cb537d22ab00bef3907499853b415d6f03f2572c1e8f199dee9936f74b",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/bits_bank2.gb",
    algorithm: "sha256",
    hash: "52cde75b4ec3c597ad112af1e24bc686e8354c9ed63f3df2cb571afa49f7ff38",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/bits_mode.gb",
    algorithm: "sha256",
    hash: "68417ce068e9b94ab14b2dfbd3953d57c3110bc9c9e50dac69f3bdda665b68be",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/bits_ramg.gb",
    algorithm: "sha256",
    hash: "14815d18d1ddb23c6a1e46c70ab3bbf273bf1c3aec580036362e576de0783675",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/multicart_rom_8Mb.gb",
    algorithm: "sha256",
    hash: "71147f75818877994cca6a0c4c3f9fedacdd50466e1134b743e9d79844995192",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/ram_64kb.gb",
    algorithm: "sha256",
    hash: "df747907b4639a91cf4b61a3d342f0c7728b6e618e66ea569c6311d312f86e36",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/ram_256kb.gb",
    algorithm: "sha256",
    hash: "c6fdd46418adb4b23356740a8e2bc849c65e4a19605d290f07c49e73048a8037",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/rom_512kb.gb",
    algorithm: "sha256",
    hash: "9848621544e7acfade18694bbf430b713a552ce95dd1d59d04c0c49852b78d4b",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/rom_1Mb.gb",
    algorithm: "sha256",
    hash: "22e19e9222b7c531480ab0b569c0a3d9c478cd4128d5a4dc579d39a7cc2d7384",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/rom_2Mb.gb",
    algorithm: "sha256",
    hash: "1bebe8536ed6179854230239d0b1f67c7d8e5d7aa59877487465bc0154ced5c6",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/rom_4Mb.gb",
    algorithm: "sha256",
    hash: "6ba3f62b876becde96dfd130ba050962d7ac5b526d0beb3add738693d1c3526b",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/rom_8Mb.gb",
    algorithm: "sha256",
    hash: "318a9849f2c1a135fa6dbfd8916dda671c58d65fc305d101a5a15e3227fe61cf",
  },
  {
    path: "tests/roms/mooneye/emulator-only/mbc1/rom_16Mb.gb",
    algorithm: "sha256",
    hash: "1e6caad540828cf79a9928ed49b8709a56ba4d7436f7fded6fcf005dbfd71a2a",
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
  "Verified required fixtures: 15 Blargg MD5 hashes (CPU/timing plus aggregate and 12 individual DMG sound ROMs), 13 Mooneye timer ROMs, 13 Mooneye MBC1 ROMs, dmg-acid2 ROM/reference images with licenses, and 500 SingleStepTests files.",
);
