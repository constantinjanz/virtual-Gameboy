import { describe, expect, it } from "vitest";

import {
  CartridgeError,
  createCartridge,
  parseCartridgeHeader,
} from "../../src/core/cartridge";

const ROM_ONLY_SIZE = 32 * 1024;

interface FakeRomOptions {
  readonly length?: number;
  readonly title?: readonly number[];
  readonly cgbFlag?: number;
  readonly cartridgeType?: number;
  readonly romSize?: number;
  readonly ramSize?: number;
  readonly globalChecksum?: number;
}

function computeHeaderChecksum(rom: Uint8Array): number {
  let checksum = 0;
  for (let address = 0x134; address <= 0x14c; address += 1) {
    const value = rom[address];
    if (value === undefined) {
      throw new Error("Fake ROM is too short to contain a header");
    }
    checksum = (checksum - value - 1) & 0xff;
  }
  return checksum;
}

function makeFakeRom(options: FakeRomOptions = {}): Uint8Array {
  const rom = new Uint8Array(options.length ?? ROM_ONLY_SIZE);
  const title = options.title ?? Array.from("TEST GAME", (character) => character.charCodeAt(0));
  title.slice(0, 16).forEach((value, index) => {
    rom[0x134 + index] = value;
  });
  rom[0x143] = options.cgbFlag ?? 0x00;
  rom[0x147] = options.cartridgeType ?? 0x00;
  rom[0x148] = options.romSize ?? 0x00;
  rom[0x149] = options.ramSize ?? 0x00;
  const globalChecksum = options.globalChecksum ?? 0x0000;
  rom[0x14e] = globalChecksum >>> 8;
  rom[0x14f] = globalChecksum & 0xff;
  rom[0x14d] = computeHeaderChecksum(rom);
  return rom;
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
  throw new Error(`Expected CartridgeError with code ${code}`);
}

describe("parseCartridgeHeader", () => {
  it("parses a valid ROM-only header and reports actual size", () => {
    const rom = makeFakeRom({ title: Array.from("DMG TEST", (character) => character.charCodeAt(0)) });

    const header = parseCartridgeHeader(rom);

    expect(header).toEqual({
      title: "DMG TEST",
      cgbFlag: 0x00,
      cartridgeType: { code: 0x00, name: "ROM ONLY", known: true },
      romSize: {
        code: 0x00,
        name: "32 KiB",
        bytes: ROM_ONLY_SIZE,
        banks: 2,
        known: true,
        provenance: "documented",
      },
      ramSize: {
        code: 0x00,
        name: "No RAM",
        bytes: 0,
        banks: 0,
        known: true,
        provenance: "documented",
      },
      actualRomSizeBytes: ROM_ONLY_SIZE,
      headerChecksum: {
        stored: rom[0x14d],
        computed: rom[0x14d],
        valid: true,
      },
      globalChecksum: 0x0000,
    });
  });

  it("uses all 16 legacy title bytes when CGB flag bit 7 is clear", () => {
    const title = Array.from("SIXTEEN-CHAR-TXT", (character) => character.charCodeAt(0));
    expect(title).toHaveLength(16);
    const legacyFlag = title[15];
    if (legacyFlag === undefined) {
      throw new Error("Legacy title lacks its sixteenth byte");
    }

    expect(parseCartridgeHeader(makeFakeRom({ title, cgbFlag: legacyFlag })).title).toBe(
      "SIXTEEN-CHAR-TXT",
    );
  });

  it("uses only 15 title bytes when CGB flag bit 7 is set", () => {
    const title = Array.from("FIFTEEN-CHARS!!", (character) => character.charCodeAt(0));
    expect(title).toHaveLength(15);

    const header = parseCartridgeHeader(makeFakeRom({ title, cgbFlag: 0x80 }));

    expect(header.title).toBe("FIFTEEN-CHARS!!");
    expect(header.cgbFlag).toBe(0x80);
  });

  it("stops titles at NUL and deterministically replaces non-printable bytes", () => {
    const rom = makeFakeRom({ title: [0x41, 0x1f, 0x7f, 0x42, 0x00, 0x43] });

    expect(parseCartridgeHeader(rom).title).toBe("A��B");
  });

  it.each([
    [0x00, "ROM ONLY"],
    [0x01, "MBC1"],
    [0x02, "MBC1+RAM"],
    [0x03, "MBC1+RAM+BATTERY"],
    [0x05, "MBC2"],
    [0x06, "MBC2+BATTERY"],
    [0x08, "ROM+RAM"],
    [0x09, "ROM+RAM+BATTERY"],
    [0x0b, "MMM01"],
    [0x0c, "MMM01+RAM"],
    [0x0d, "MMM01+RAM+BATTERY"],
    [0x0f, "MBC3+TIMER+BATTERY"],
    [0x10, "MBC3+TIMER+RAM+BATTERY"],
    [0x11, "MBC3"],
    [0x12, "MBC3+RAM"],
    [0x13, "MBC3+RAM+BATTERY"],
    [0x19, "MBC5"],
    [0x1a, "MBC5+RAM"],
    [0x1b, "MBC5+RAM+BATTERY"],
    [0x1c, "MBC5+RUMBLE"],
    [0x1d, "MBC5+RUMBLE+RAM"],
    [0x1e, "MBC5+RUMBLE+RAM+BATTERY"],
    [0x20, "MBC6"],
    [0x22, "MBC7+SENSOR+RUMBLE+RAM+BATTERY"],
    [0xfc, "POCKET CAMERA"],
    [0xfd, "BANDAI TAMA5"],
    [0xfe, "HuC3"],
    [0xff, "HuC1+RAM+BATTERY"],
  ])("recognizes documented cartridge type %#", (code, name) => {
    expect(parseCartridgeHeader(makeFakeRom({ cartridgeType: code })).cartridgeType).toEqual({
      code,
      name,
      known: true,
    });
  });

  it.each([
    [0x00, "32 KiB", 32 * 1024, 2],
    [0x01, "64 KiB", 64 * 1024, 4],
    [0x02, "128 KiB", 128 * 1024, 8],
    [0x03, "256 KiB", 256 * 1024, 16],
    [0x04, "512 KiB", 512 * 1024, 32],
    [0x05, "1 MiB", 1024 * 1024, 64],
    [0x06, "2 MiB", 2 * 1024 * 1024, 128],
    [0x07, "4 MiB", 4 * 1024 * 1024, 256],
    [0x08, "8 MiB", 8 * 1024 * 1024, 512],
    [0x52, "1.1 MiB", 72 * 16 * 1024, 72],
    [0x53, "1.2 MiB", 80 * 16 * 1024, 80],
    [0x54, "1.5 MiB", 96 * 16 * 1024, 96],
  ])("recognizes documented ROM size code %#", (code, name, bytes, banks) => {
    expect(parseCartridgeHeader(makeFakeRom({ romSize: code })).romSize).toEqual({
      code,
      name,
      bytes,
      banks,
      known: true,
      provenance: code >= 0x52 ? "unofficial" : "documented",
    });
  });

  it.each([
    [0x00, "No RAM", 0, 0],
    [0x01, "Unused", null, null],
    [0x02, "8 KiB", 8 * 1024, 1],
    [0x03, "32 KiB", 32 * 1024, 4],
    [0x04, "128 KiB", 128 * 1024, 16],
    [0x05, "64 KiB", 64 * 1024, 8],
  ])("recognizes documented RAM size code %#", (code, name, bytes, banks) => {
    expect(parseCartridgeHeader(makeFakeRom({ ramSize: code })).ramSize).toEqual({
      code,
      name,
      bytes,
      banks,
      known: true,
      provenance: "documented",
    });
  });

  it("preserves invalid header-checksum metadata for inspection", () => {
    const rom = makeFakeRom();
    const stored = rom[0x14d];
    if (stored === undefined) {
      throw new Error("Fake ROM lacks checksum byte");
    }
    rom[0x14d] = stored ^ 0xff;

    expect(parseCartridgeHeader(rom).headerChecksum).toEqual({
      stored: stored ^ 0xff,
      computed: stored,
      valid: false,
    });
  });

  it("parses the stored global checksum as an unverified big-endian identity", () => {
    const header = parseCartridgeHeader(makeFakeRom({ globalChecksum: 0x04a2 }));

    expect(header.globalChecksum).toBe(0x04a2);
    expect(header.headerChecksum.valid).toBe(true);
  });

  it("exposes unknown type and size fields without rejecting the header", () => {
    const header = parseCartridgeHeader(
      makeFakeRom({ cartridgeType: 0x04, romSize: 0x09, ramSize: 0x06 }),
    );

    expect(header.cartridgeType).toEqual({ code: 0x04, name: "Unknown (0x04)", known: false });
    expect(header.romSize).toEqual({
      code: 0x09,
      name: "Unknown (0x09)",
      bytes: null,
      banks: null,
      known: false,
      provenance: "unknown",
    });
    expect(header.ramSize).toEqual({
      code: 0x06,
      name: "Unknown (0x06)",
      bytes: null,
      banks: null,
      known: false,
      provenance: "unknown",
    });
  });

  it("rejects files too short to contain the complete header", () => {
    expectCartridgeError(
      () => parseCartridgeHeader(new Uint8Array(0x14f)),
      "ROM_TOO_SMALL",
    );
  });

  it("matches the literal all-zero Pan Docs checksum vector", () => {
    const rom = new Uint8Array(0x150);

    expect(parseCartridgeHeader(rom).headerChecksum).toEqual({
      stored: 0x00,
      computed: 0xe7,
      valid: false,
    });
  });
});

describe("createCartridge", () => {
  it("maps both 16 KiB ROM banks and returns open-bus data for external RAM", () => {
    const rom = makeFakeRom();
    rom[0x0000] = 0x11;
    rom[0x3fff] = 0x22;
    rom[0x4000] = 0x33;
    rom[0x7fff] = 0x44;
    const cartridge = createCartridge(rom);

    expect(cartridge.read(0x0000)).toBe(0x11);
    expect(cartridge.read(0x3fff)).toBe(0x22);
    expect(cartridge.read(0x4000)).toBe(0x33);
    expect(cartridge.read(0x7fff)).toBe(0x44);
    expect(cartridge.read(0xa000)).toBe(0xff);
    expect(cartridge.read(0xbfff)).toBe(0xff);
  });

  it("ignores writes throughout ROM and external RAM address ranges", () => {
    const rom = makeFakeRom();
    rom[0x0000] = 0x12;
    rom[0x7fff] = 0x34;
    const cartridge = createCartridge(rom);

    cartridge.write(0x0000, 0xff);
    cartridge.write(0x7fff, 0xff);
    cartridge.write(0xa000, 0x55);
    cartridge.write(0xbfff, 0xaa);

    expect(cartridge.read(0x0000)).toBe(0x12);
    expect(cartridge.read(0x7fff)).toBe(0x34);
    expect(cartridge.read(0xa000)).toBe(0xff);
    expect(cartridge.read(0xbfff)).toBe(0xff);
  });

  it("clones mapped ROM bytes so later source mutations cannot affect execution", () => {
    const rom = makeFakeRom();
    rom[0x2000] = 0x42;
    const cartridge = createCartridge(rom);

    rom[0x2000] = 0x99;

    expect(cartridge.read(0x2000)).toBe(0x42);
  });

  it("tolerates dump padding without mapping bytes beyond 32 KiB", () => {
    const rom = makeFakeRom({ length: ROM_ONLY_SIZE + 512 });
    const cartridge = createCartridge(rom);

    expect(cartridge.header.actualRomSizeBytes).toBe(ROM_ONLY_SIZE + 512);
    expect(() => cartridge.read(0x8000)).toThrow(RangeError);
  });

  it("rejects invalid checksums", () => {
    const rom = makeFakeRom();
    const stored = rom[0x14d];
    if (stored === undefined) {
      throw new Error("Fake ROM lacks checksum byte");
    }
    rom[0x14d] = stored ^ 0x01;

    expectCartridgeError(() => createCartridge(rom), "INVALID_HEADER_CHECKSUM");
  });

  it("rejects valid headers for unsupported mapper types", () => {
    expectCartridgeError(
      () => createCartridge(makeFakeRom({ cartridgeType: 0x05 })),
      "UNSUPPORTED_CARTRIDGE_TYPE",
    );
  });

  it("maps MBC1 type 01 ROM banks and remaps a zero low bank field", () => {
    const rom = makeFakeRom({
      length: 64 * 1024,
      cartridgeType: 0x01,
      romSize: 0x01,
    });
    for (let bank = 0; bank < 4; bank += 1) {
      rom[bank * 0x4000] = 0x10 + bank;
    }
    const cartridge = createCartridge(rom);

    expect(cartridge.read(0x0000)).toBe(0x10);
    expect(cartridge.read(0x4000)).toBe(0x11);
    cartridge.write(0x2000, 0x02);
    expect(cartridge.read(0x4000)).toBe(0x12);
    cartridge.write(0x2000, 0x00);
    expect(cartridge.read(0x4000)).toBe(0x11);
  });

  it("applies connected MBC1 bank bits and clones declared ROM data", () => {
    const rom = makeFakeRom({
      length: 64 * 1024,
      cartridgeType: 0x01,
      romSize: 0x01,
    });
    rom[0x0000] = 0x20;
    rom[0x4000] = 0x21;
    const cartridge = createCartridge(rom);
    rom[0x4000] = 0xff;

    cartridge.write(0x2000, 0x05);
    expect(cartridge.read(0x4000)).toBe(0x21);
    cartridge.write(0x6000, 0x01);
    cartridge.write(0x4000, 0x03);
    expect(cartridge.read(0x0000)).toBe(0x20);
    expect(cartridge.read(0xa000)).toBe(0xff);
  });

  it("maps all seven MBC1 ROM bank bits and mode-1 lower banks at 2 MiB", () => {
    const rom = makeFakeRom({
      length: 2 * 1024 * 1024,
      cartridgeType: 0x01,
      romSize: 0x06,
    });
    for (let bank = 0; bank < 128; bank += 1) {
      rom[bank * 0x4000] = bank;
    }
    const cartridge = createCartridge(rom);

    cartridge.write(0x2000, 0x00);
    cartridge.write(0x4000, 0x01);
    expect(cartridge.read(0x4000)).toBe(0x21); // $20 is remapped to $21.
    cartridge.write(0x4000, 0x02);
    expect(cartridge.read(0x4000)).toBe(0x41); // $40 is remapped to $41.
    cartridge.write(0x4000, 0x03);
    expect(cartridge.read(0x4000)).toBe(0x61); // $60 is remapped to $61.

    cartridge.write(0x2000, 0x1f);
    expect(cartridge.read(0x4000)).toBe(0x7f);
    expect(cartridge.read(0x0000)).toBe(0x00);
    cartridge.write(0x6000, 0x01);
    expect(cartridge.read(0x0000)).toBe(0x60);
    expect(cartridge.read(0x4000)).toBe(0x7f);
  });

  it("ignores disconnected high MBC1 bank bits on a 1 MiB cartridge", () => {
    const rom = makeFakeRom({
      length: 1024 * 1024,
      cartridgeType: 0x01,
      romSize: 0x05,
    });
    rom[0x4000] = 0x11;
    rom[33 * 0x4000] = 0x33;
    const cartridge = createCartridge(rom);

    cartridge.write(0x2000, 0x01);
    cartridge.write(0x4000, 0x01);
    expect(cartridge.read(0x4000)).toBe(0x33);
    cartridge.write(0x4000, 0x03);
    expect(cartridge.read(0x4000)).toBe(0x33);
  });

  it("rejects ROM-only cartridges that do not declare 32 KiB", () => {
    expectCartridgeError(
      () => createCartridge(makeFakeRom({ romSize: 0x01 })),
      "UNSUPPORTED_ROM_SIZE",
    );
  });

  it("rejects ROM-only headers that declare external RAM", () => {
    expectCartridgeError(
      () => createCartridge(makeFakeRom({ ramSize: 0x02 })),
      "UNSUPPORTED_RAM_SIZE",
    );
  });

  it("rejects truncated ROM-only data", () => {
    expectCartridgeError(
      () => createCartridge(makeFakeRom({ length: 0x4000 })),
      "TRUNCATED_ROM",
    );
  });

  it.each([-1, 0x8000, 0x9fff, 0xc000, 0x10000, 1.5, Number.NaN])(
    "rejects read address %s outside cartridge ranges",
    (address) => {
      expect(() => createCartridge(makeFakeRom()).read(address)).toThrow(RangeError);
    },
  );

  it.each([-1, 0x8000, 0x9fff, 0xc000, 0x10000, 1.5, Number.NaN])(
    "rejects write address %s outside cartridge ranges",
    (address) => {
      expect(() => createCartridge(makeFakeRom()).write(address, 0)).toThrow(RangeError);
    },
  );

  it.each([-1, 0x100, 1.5, Number.NaN])("rejects non-byte write value %s", (value) => {
    expect(() => createCartridge(makeFakeRom()).write(0x0000, value)).toThrow(RangeError);
  });
});
