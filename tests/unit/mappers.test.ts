import { describe, expect, it } from "vitest";

import { CartridgeError, createCartridge } from "../../src/core/cartridge";
import { GameBoy } from "../../src/core/gameboy";

const ROM_BANK_SIZE = 16 * 1024;
const RAM_BANK_SIZE = 8 * 1024;
const ROM_SIZES: Readonly<Record<number, number>> = {
  0x00: 32 * 1024,
  0x01: 64 * 1024,
  0x02: 128 * 1024,
  0x03: 256 * 1024,
  0x04: 512 * 1024,
  0x05: 1024 * 1024,
  0x06: 2 * 1024 * 1024,
};

const NINTENDO_LOGO = new Uint8Array([
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83,
  0x00, 0x0c, 0x00, 0x0d, 0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e,
  0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99, 0xbb, 0xbb, 0x67, 0x63,
  0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
]);

interface MapperRomOptions {
  readonly cartridgeType: number;
  readonly romSize?: number;
  readonly ramSize?: number;
  readonly padding?: number;
}

function makeMapperRom(options: MapperRomOptions): Uint8Array {
  const romSizeCode = options.romSize ?? 0x01;
  const declaredSize = ROM_SIZES[romSizeCode];
  if (declaredSize === undefined) {
    throw new Error(`Unsupported fake ROM size code ${String(romSizeCode)}.`);
  }
  const rom = new Uint8Array(declaredSize + (options.padding ?? 0));
  for (let bank = 0; bank < declaredSize / ROM_BANK_SIZE; bank += 1) {
    rom[bank * ROM_BANK_SIZE] = bank & 0xff;
  }
  rom.set(Array.from("MAPPER TEST", (character) => character.charCodeAt(0)), 0x134);
  rom[0x147] = options.cartridgeType;
  rom[0x148] = romSizeCode;
  rom[0x149] = options.ramSize ?? 0x00;
  writeHeaderChecksum(rom, 0);
  return rom;
}

function writeHeaderChecksum(rom: Uint8Array, base: number): void {
  let checksum = 0;
  for (let address = 0x134; address <= 0x14c; address += 1) {
    checksum = (checksum - (rom[base + address] ?? 0) - 1) & 0xff;
  }
  rom[base + 0x14d] = checksum;
}

function installMbc1MulticartHeader(rom: Uint8Array): void {
  const base = 0x10 * ROM_BANK_SIZE;
  rom.set(NINTENDO_LOGO, base + 0x104);
  rom.set(Array.from("SUBGAME", (character) => character.charCodeAt(0)), base + 0x134);
  rom[base + 0x147] = 0x01;
  rom[base + 0x148] = 0x03;
  rom[base + 0x149] = 0x00;
  writeHeaderChecksum(rom, base);
}

function expectCartridgeError(action: () => unknown, code: CartridgeError["code"]): void {
  try {
    action();
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(CartridgeError);
    if (error instanceof CartridgeError) {
      expect(error.code).toBe(code);
    }
    return;
  }
  throw new Error(`Expected CartridgeError with code ${code}.`);
}

describe("MBC1", () => {
  it.each([
    [0x01, 0x00, false, 0],
    [0x02, 0x02, false, RAM_BANK_SIZE],
    [0x03, 0x02, true, RAM_BANK_SIZE],
  ] as const)(
    "constructs type $%s with the expected RAM and battery capabilities",
    (cartridgeType, ramSize, hasBattery, ramSizeBytes) => {
      const cartridge = createCartridge(makeMapperRom({ cartridgeType, ramSize }));

      expect(cartridge.hasBattery).toBe(hasBattery);
      expect(cartridge.ramSizeBytes).toBe(ramSizeBytes);
    },
  );

  it("stores the raw five-bit register before translation and connected-line masking", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x01, romSize: 0x03 }),
    );

    expect(cartridge.read(0x0000)).toBe(0x00);
    expect(cartridge.read(0x4000)).toBe(0x01);
    cartridge.write(0x2000, 0x10);
    expect(cartridge.read(0x4000)).toBe(0x00);
    cartridge.write(0x2000, 0x00);
    expect(cartridge.read(0x4000)).toBe(0x01);
    cartridge.write(0x2000, 0xe1);
    expect(cartridge.read(0x4000)).toBe(0x01);
  });

  it("maps four independent RAM banks in mode 1 and locks bank 0 in mode 0", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x03, romSize: 0x04, ramSize: 0x03 }),
    );

    expect(cartridge.hasBattery).toBe(true);
    expect(cartridge.ramSizeBytes).toBe(4 * RAM_BANK_SIZE);
    expect(cartridge.read(0xa000)).toBe(0xff);
    cartridge.write(0xa000, 0x10);
    cartridge.write(0x0000, 0x1a);
    expect(cartridge.read(0xa000)).toBe(0xff);

    cartridge.write(0xa000, 0x10);
    cartridge.write(0xbfff, 0x1f);
    for (let bank = 1; bank < 4; bank += 1) {
      cartridge.write(0x6000, 0x01);
      cartridge.write(0x4000, bank);
      cartridge.write(0xa000, 0x10 + bank);
      cartridge.write(0xbfff, 0x20 + bank);
    }

    for (let bank = 0; bank < 4; bank += 1) {
      cartridge.write(0x4000, bank);
      expect(cartridge.read(0xa000)).toBe(0x10 + bank);
      expect(cartridge.read(0xbfff)).toBe(bank === 0 ? 0x1f : 0x20 + bank);
    }
    cartridge.write(0x6000, 0x00);
    cartridge.write(0x4000, 0x03);
    expect(cartridge.read(0xa000)).toBe(0x10);

    cartridge.write(0x0000, 0x00);
    expect(cartridge.read(0xa000)).toBe(0xff);
    cartridge.write(0xa000, 0xaa);
    cartridge.write(0x0000, 0x0a);
    expect(cartridge.read(0xa000)).toBe(0x10);
  });

  it("keeps 8 KiB RAM fixed to bank 0 in either mode", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x02, romSize: 0x05, ramSize: 0x02 }),
    );
    cartridge.write(0x0000, 0xfa);
    cartridge.write(0xa000, 0x42);
    cartridge.write(0x6000, 0x01);
    cartridge.write(0x4000, 0x03);

    expect(cartridge.hasBattery).toBe(false);
    expect(cartridge.read(0xa000)).toBe(0x42);
  });

  it("detects MBC1M embedded headers and applies its alternative wiring", () => {
    const regularRom = makeMapperRom({ cartridgeType: 0x01, romSize: 0x05 });
    regularRom[17 * ROM_BANK_SIZE] = 0x17;
    regularRom[33 * ROM_BANK_SIZE] = 0x33;
    const regular = createCartridge(regularRom);
    regular.write(0x2000, 0x01);
    regular.write(0x4000, 0x01);
    expect(regular.read(0x4000)).toBe(0x33);

    const multicartRom = makeMapperRom({ cartridgeType: 0x01, romSize: 0x05 });
    installMbc1MulticartHeader(multicartRom);
    multicartRom[17 * ROM_BANK_SIZE] = 0x17;
    multicartRom[33 * ROM_BANK_SIZE] = 0x33;
    const multicart = createCartridge(multicartRom);
    multicart.write(0x2000, 0x01);
    multicart.write(0x4000, 0x01);
    expect(multicart.read(0x4000)).toBe(0x17);
    multicart.write(0x6000, 0x01);
    expect(multicart.read(0x0000)).toBe(0x10);
    multicart.write(0x2000, 0x10);
    expect(multicart.read(0x4000)).toBe(0x10);
  });

  it("resets mapper registers while preserving RAM and its dirty revision", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x03, romSize: 0x04, ramSize: 0x03 }),
    );
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0xa000, 0x42);
    cartridge.write(0x2000, 0x02);
    cartridge.write(0x4000, 0x03);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0x4000)).toBe(0x02);
    expect(cartridge.ramDirty).toBe(true);
    const revision = cartridge.ramRevision;

    cartridge.resetMapper();

    expect(cartridge.read(0x0000)).toBe(0x00);
    expect(cartridge.read(0x4000)).toBe(0x01);
    expect(cartridge.read(0xa000)).toBe(0xff);
    expect(cartridge.ramRevision).toBe(revision);
    expect(cartridge.ramDirty).toBe(true);
    cartridge.write(0x0000, 0x0a);
    expect(cartridge.read(0xa000)).toBe(0x42);
  });

  it("rejects invalid RAM capability and large-ROM wiring combinations", () => {
    expectCartridgeError(
      () => createCartridge(makeMapperRom({ cartridgeType: 0x01, ramSize: 0x02 })),
      "UNSUPPORTED_RAM_SIZE",
    );
    expectCartridgeError(
      () => createCartridge(makeMapperRom({ cartridgeType: 0x02, ramSize: 0x00 })),
      "UNSUPPORTED_RAM_SIZE",
    );
    expectCartridgeError(
      () =>
        createCartridge(
          makeMapperRom({ cartridgeType: 0x03, romSize: 0x05, ramSize: 0x03 }),
        ),
      "UNSUPPORTED_RAM_SIZE",
    );
  });
});

describe("MBC3", () => {
  it.each([
    [0x0f, 0x00, true, 0],
    [0x10, 0x02, true, RAM_BANK_SIZE],
    [0x11, 0x00, false, 0],
    [0x12, 0x02, false, RAM_BANK_SIZE],
    [0x13, 0x02, true, RAM_BANK_SIZE],
  ] as const)(
    "constructs type $%s with the expected RAM and battery capabilities",
    (cartridgeType, ramSize, hasBattery, ramSizeBytes) => {
      const cartridge = createCartridge(makeMapperRom({ cartridgeType, ramSize }));

      expect(cartridge.hasBattery).toBe(hasBattery);
      expect(cartridge.ramSizeBytes).toBe(ramSizeBytes);
    },
  );

  it("maps all seven ROM bank bits without MBC1 forbidden-bank translation", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x11, romSize: 0x06 }),
    );

    expect(cartridge.read(0x0000)).toBe(0x00);
    expect(cartridge.read(0x4000)).toBe(0x01);
    for (const bank of [0x20, 0x40, 0x60, 0x7f]) {
      cartridge.write(0x2000, bank);
      expect(cartridge.read(0x4000)).toBe(bank);
    }
    cartridge.write(0x2000, 0x00);
    expect(cartridge.read(0x4000)).toBe(0x01);
    cartridge.write(0x2000, 0xff);
    expect(cartridge.read(0x4000)).toBe(0x7f);

    const smallCartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x11, romSize: 0x01 }),
    );
    smallCartridge.write(0x2000, 0x05);
    expect(smallCartridge.read(0x4000)).toBe(0x01);
  });

  it("banks RAM, mirrors disconnected selector bits, and rejects invalid targets", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x13, romSize: 0x02, ramSize: 0x03 }),
    );
    expect(cartridge.read(0xa000)).toBe(0xff);
    cartridge.write(0x0000, 0x1a);

    for (let bank = 0; bank < 4; bank += 1) {
      cartridge.write(0x4000, bank);
      cartridge.write(0xa000, 0x50 + bank);
      cartridge.write(0xbfff, 0x60 + bank);
    }
    for (let bank = 0; bank < 4; bank += 1) {
      cartridge.write(0x4000, bank);
      expect(cartridge.read(0xa000)).toBe(0x50 + bank);
      expect(cartridge.read(0xbfff)).toBe(0x60 + bank);
    }

    cartridge.write(0x4000, 0x04);
    expect(cartridge.read(0xa000)).toBe(0x50);
    cartridge.write(0x4000, 0x0d);
    expect(cartridge.read(0xa000)).toBe(0xff);
    cartridge.write(0xa000, 0x99);
    cartridge.write(0x4000, 0x00);
    expect(cartridge.read(0xa000)).toBe(0x50);
  });

  it("keeps live RTC writes frozen behind explicit 00-to-01 latch edges", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x10, romSize: 0x01, ramSize: 0x02 }),
    );
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0x4000, 0x08);
    cartridge.write(0xa000, 0x3b);
    expect(cartridge.read(0xbfff)).toBe(0x00);

    cartridge.write(0x6000, 0x00);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0xa000)).toBe(0x3b);
    cartridge.write(0xa000, 0x02);
    cartridge.write(0x6000, 0x00);
    cartridge.write(0x6000, 0x02);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0xa000)).toBe(0x3b);
    cartridge.write(0x6000, 0x00);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0xa000)).toBe(0x02);

    cartridge.write(0x4000, 0x0c);
    cartridge.write(0xa000, 0xff);
    cartridge.write(0x6000, 0x00);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0xa000)).toBe(0xc1);
  });

  it("applies the deterministic RTC-stub masks to all five live registers", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x10, romSize: 0x01, ramSize: 0x02 }),
    );
    cartridge.write(0x0000, 0x0a);
    for (let selector = 0x08; selector <= 0x0c; selector += 1) {
      cartridge.write(0x4000, selector);
      cartridge.write(0xa000, 0xff);
    }
    cartridge.write(0x0000, 0x00);
    cartridge.write(0x6000, 0x00);
    cartridge.write(0x6000, 0x01);
    cartridge.write(0x0000, 0x0a);

    for (const [selector, expected] of [
      [0x08, 0x3f],
      [0x09, 0x3f],
      [0x0a, 0x1f],
      [0x0b, 0xff],
      [0x0c, 0xc1],
    ] as const) {
      cartridge.write(0x4000, selector);
      expect(cartridge.read(0xbfff)).toBe(expected);
    }
  });

  it("maps RTC only on timer cartridge types and gates it with the shared enable", () => {
    const timer = createCartridge(
      makeMapperRom({ cartridgeType: 0x0f, romSize: 0x01, ramSize: 0x00 }),
    );
    expect(timer.hasBattery).toBe(true);
    expect(timer.ramSizeBytes).toBe(0);
    timer.write(0x0000, 0x0a);
    timer.write(0x4000, 0x08);
    timer.write(0xa000, 0x12);
    timer.write(0x6000, 0x00);
    timer.write(0x6000, 0x01);
    expect(timer.read(0xa000)).toBe(0x12);
    timer.write(0x0000, 0x00);
    expect(timer.read(0xa000)).toBe(0xff);

    const noTimer = createCartridge(
      makeMapperRom({ cartridgeType: 0x13, romSize: 0x01, ramSize: 0x02 }),
    );
    noTimer.write(0x0000, 0x0a);
    noTimer.write(0x4000, 0x08);
    noTimer.write(0xa000, 0x44);
    expect(noTimer.read(0xa000)).toBe(0xff);
  });

  it("keeps the frozen RTC unchanged while the rest of the core executes", () => {
    const rom = makeMapperRom({ cartridgeType: 0x0f, romSize: 0x01, ramSize: 0x00 });
    rom[0x0100] = 0x18;
    rom[0x0101] = 0xfe;
    const gameBoy = GameBoy.fromRom(rom);
    gameBoy.cartridge.write(0x0000, 0x0a);
    gameBoy.cartridge.write(0x4000, 0x08);
    gameBoy.cartridge.write(0xa000, 0x12);

    for (let instruction = 0; instruction < 10_000; instruction += 1) {
      gameBoy.stepInstruction();
    }
    gameBoy.cartridge.write(0x6000, 0x00);
    gameBoy.cartridge.write(0x6000, 0x01);
    expect(gameBoy.cartridge.read(0xa000)).toBe(0x12);
  });

  it("resets mapper selection while preserving RAM and the frozen RTC domain", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x10, romSize: 0x02, ramSize: 0x03 }),
    );
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0x4000, 0x00);
    cartridge.write(0xa000, 0x56);
    cartridge.write(0x4000, 0x08);
    cartridge.write(0xa000, 0x2a);
    cartridge.write(0x2000, 0x03);
    expect(cartridge.read(0x4000)).toBe(0x03);
    const revision = cartridge.ramRevision;

    cartridge.resetMapper();

    expect(cartridge.read(0x4000)).toBe(0x01);
    expect(cartridge.read(0xa000)).toBe(0xff);
    expect(cartridge.ramRevision).toBe(revision);
    cartridge.write(0x0000, 0x0a);
    expect(cartridge.read(0xa000)).toBe(0x56);
    cartridge.write(0x4000, 0x08);
    cartridge.write(0x6000, 0x00);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0xa000)).toBe(0x2a);
  });

  it.each([
    [0x0f, 0x02],
    [0x11, 0x02],
    [0x10, 0x00],
    [0x12, 0x00],
    [0x13, 0x00],
  ] as const)("rejects incompatible type %# and RAM code %#", (cartridgeType, ramSize) => {
    expectCartridgeError(
      () => createCartridge(makeMapperRom({ cartridgeType, ramSize })),
      "UNSUPPORTED_RAM_SIZE",
    );
  });

  it("clones declared ROM data, tolerates padding, and rejects truncation", () => {
    const source = makeMapperRom({ cartridgeType: 0x11, romSize: 0x01, padding: 512 });
    source[0x4000] = 0x42;
    const cartridge = createCartridge(source);
    source[0x4000] = 0x99;

    expect(cartridge.header.actualRomSizeBytes).toBe(64 * 1024 + 512);
    expect(cartridge.read(0x4000)).toBe(0x42);

    const truncated = makeMapperRom({ cartridgeType: 0x11, romSize: 0x01 });
    truncated[0x148] = 0x02;
    writeHeaderChecksum(truncated, 0);
    expectCartridgeError(() => createCartridge(truncated), "TRUNCATED_ROM");
  });

  it.each([0x01, 0x04, 0x05] as const)(
    "rejects unsupported external RAM size code $%s",
    (ramSize) => {
      expectCartridgeError(
        () => createCartridge(makeMapperRom({ cartridgeType: 0x13, ramSize })),
        "UNSUPPORTED_RAM_SIZE",
      );
    },
  );

  it.each([0x01, 0x11] as const)(
    "rejects mapper type $%s when the header declares more than 2 MiB of ROM",
    (cartridgeType) => {
      const rom = makeMapperRom({ cartridgeType });
      rom[0x148] = 0x07;
      writeHeaderChecksum(rom, 0);

      expectCartridgeError(() => createCartridge(rom), "UNSUPPORTED_ROM_SIZE");
    },
  );
});

describe("cartridge RAM persistence contract", () => {
  it("exports clones, imports exact-sized saves, and clears only matching revisions", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x03, romSize: 0x02, ramSize: 0x02 }),
    );
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0xa000, 0x11);
    const firstRevision = cartridge.ramRevision;
    const exported = cartridge.exportRam();
    exported[0] = 0xee;
    expect(cartridge.read(0xa000)).toBe(0x11);

    cartridge.write(0xa000, 0x22);
    cartridge.markRamPersisted(firstRevision);
    expect(cartridge.ramDirty).toBe(true);
    cartridge.markRamPersisted(cartridge.ramRevision);
    expect(cartridge.ramDirty).toBe(false);

    const imported = new Uint8Array(RAM_BANK_SIZE);
    imported.fill(0x77);
    cartridge.importRam(imported);
    imported[0] = 0x00;
    expect(cartridge.read(0xa000)).toBe(0x77);
    expect(cartridge.ramRevision).toBe(0);
    expect(cartridge.ramDirty).toBe(false);
    expect(() => cartridge.importRam(new Uint8Array(1))).toThrow(RangeError);
  });

  it("increments revisions only when persistent RAM bytes actually change", () => {
    const cartridge = createCartridge(
      makeMapperRom({ cartridgeType: 0x13, romSize: 0x01, ramSize: 0x02 }),
    );
    cartridge.write(0xa000, 0x12);
    expect(cartridge.ramRevision).toBe(0);
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0xa000, 0xff);
    expect(cartridge.ramRevision).toBe(0);
    cartridge.write(0xa000, 0x12);
    expect(cartridge.ramRevision).toBe(1);
    cartridge.write(0xa000, 0x12);
    expect(cartridge.ramRevision).toBe(1);
  });
});
