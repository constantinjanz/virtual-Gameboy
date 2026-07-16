import type {
  Cartridge,
  CartridgeHeader,
  CartridgeSizeDescriptor,
  CartridgeTypeDescriptor,
} from "./types";

const HEADER_MINIMUM_LENGTH = 0x150;
const TITLE_START = 0x134;
const LEGACY_TITLE_END = 0x143;
const CGB_TITLE_END = 0x142;
const CGB_FLAG_ADDRESS = 0x143;
const CARTRIDGE_TYPE_ADDRESS = 0x147;
const ROM_SIZE_ADDRESS = 0x148;
const RAM_SIZE_ADDRESS = 0x149;
const HEADER_CHECKSUM_INPUT_END = 0x14c;
const HEADER_CHECKSUM_ADDRESS = 0x14d;
const ROM_ONLY_SIZE = 32 * 1024;
const EXTERNAL_RAM_START = 0xa000;
const EXTERNAL_RAM_END = 0xbfff;

const CARTRIDGE_TYPE_NAMES: Readonly<Record<number, string>> = {
  0x00: "ROM ONLY",
  0x01: "MBC1",
  0x02: "MBC1+RAM",
  0x03: "MBC1+RAM+BATTERY",
  0x05: "MBC2",
  0x06: "MBC2+BATTERY",
  0x08: "ROM+RAM",
  0x09: "ROM+RAM+BATTERY",
  0x0b: "MMM01",
  0x0c: "MMM01+RAM",
  0x0d: "MMM01+RAM+BATTERY",
  0x0f: "MBC3+TIMER+BATTERY",
  0x10: "MBC3+TIMER+RAM+BATTERY",
  0x11: "MBC3",
  0x12: "MBC3+RAM",
  0x13: "MBC3+RAM+BATTERY",
  0x19: "MBC5",
  0x1a: "MBC5+RAM",
  0x1b: "MBC5+RAM+BATTERY",
  0x1c: "MBC5+RUMBLE",
  0x1d: "MBC5+RUMBLE+RAM",
  0x1e: "MBC5+RUMBLE+RAM+BATTERY",
  0x20: "MBC6",
  0x22: "MBC7+SENSOR+RUMBLE+RAM+BATTERY",
  0xfc: "POCKET CAMERA",
  0xfd: "BANDAI TAMA5",
  0xfe: "HuC3",
  0xff: "HuC1+RAM+BATTERY",
};

const ROM_SIZE_DESCRIPTORS: Readonly<Record<number, Omit<CartridgeSizeDescriptor, "code">>> = {
  0x00: {
    name: "32 KiB",
    bytes: 32 * 1024,
    banks: 2,
    known: true,
    provenance: "documented",
  },
  0x01: {
    name: "64 KiB",
    bytes: 64 * 1024,
    banks: 4,
    known: true,
    provenance: "documented",
  },
  0x02: {
    name: "128 KiB",
    bytes: 128 * 1024,
    banks: 8,
    known: true,
    provenance: "documented",
  },
  0x03: {
    name: "256 KiB",
    bytes: 256 * 1024,
    banks: 16,
    known: true,
    provenance: "documented",
  },
  0x04: {
    name: "512 KiB",
    bytes: 512 * 1024,
    banks: 32,
    known: true,
    provenance: "documented",
  },
  0x05: {
    name: "1 MiB",
    bytes: 1024 * 1024,
    banks: 64,
    known: true,
    provenance: "documented",
  },
  0x06: {
    name: "2 MiB",
    bytes: 2 * 1024 * 1024,
    banks: 128,
    known: true,
    provenance: "documented",
  },
  0x07: {
    name: "4 MiB",
    bytes: 4 * 1024 * 1024,
    banks: 256,
    known: true,
    provenance: "documented",
  },
  0x08: {
    name: "8 MiB",
    bytes: 8 * 1024 * 1024,
    banks: 512,
    known: true,
    provenance: "documented",
  },
  // HW-NOTE: Pan Docs lists codes $52-$54 from unofficial sources, states
  // that no ROMs are known to use them, and warns that the sizes may be
  // inaccurate. Pan Docs, "0148 - ROM size".
  0x52: {
    name: "1.1 MiB",
    bytes: 72 * 16 * 1024,
    banks: 72,
    known: true,
    provenance: "unofficial",
  },
  0x53: {
    name: "1.2 MiB",
    bytes: 80 * 16 * 1024,
    banks: 80,
    known: true,
    provenance: "unofficial",
  },
  0x54: {
    name: "1.5 MiB",
    bytes: 96 * 16 * 1024,
    banks: 96,
    known: true,
    provenance: "unofficial",
  },
};

const RAM_SIZE_DESCRIPTORS: Readonly<Record<number, Omit<CartridgeSizeDescriptor, "code">>> = {
  0x00: { name: "No RAM", bytes: 0, banks: 0, known: true, provenance: "documented" },
  0x01: { name: "Unused", bytes: null, banks: null, known: true, provenance: "documented" },
  0x02: { name: "8 KiB", bytes: 8 * 1024, banks: 1, known: true, provenance: "documented" },
  0x03: { name: "32 KiB", bytes: 32 * 1024, banks: 4, known: true, provenance: "documented" },
  0x04: { name: "128 KiB", bytes: 128 * 1024, banks: 16, known: true, provenance: "documented" },
  0x05: { name: "64 KiB", bytes: 64 * 1024, banks: 8, known: true, provenance: "documented" },
};

export type CartridgeErrorCode =
  | "ROM_TOO_SMALL"
  | "INVALID_HEADER_CHECKSUM"
  | "UNSUPPORTED_CARTRIDGE_TYPE"
  | "UNSUPPORTED_ROM_SIZE"
  | "UNSUPPORTED_RAM_SIZE"
  | "TRUNCATED_ROM";

export class CartridgeError extends Error {
  public readonly code: CartridgeErrorCode;

  public constructor(code: CartridgeErrorCode, message: string) {
    super(message);
    this.name = "CartridgeError";
    this.code = code;
  }
}

function requireHeaderByte(rom: Uint8Array, address: number): number {
  const value = rom[address];
  if (value === undefined) {
    throw new CartridgeError(
      "ROM_TOO_SMALL",
      `ROM is ${rom.length} bytes; at least ${HEADER_MINIMUM_LENGTH} bytes are required to read the cartridge header.`,
    );
  }
  return value;
}

function formatCode(code: number): string {
  return `0x${code.toString(16).toUpperCase().padStart(2, "0")}`;
}

function describeCartridgeType(code: number): CartridgeTypeDescriptor {
  const name = CARTRIDGE_TYPE_NAMES[code];
  if (name === undefined) {
    return { code, name: `Unknown (${formatCode(code)})`, known: false };
  }
  return { code, name, known: true };
}

function describeSize(
  code: number,
  descriptors: Readonly<Record<number, Omit<CartridgeSizeDescriptor, "code">>>,
): CartridgeSizeDescriptor {
  const descriptor = descriptors[code];
  if (descriptor === undefined) {
    return {
      code,
      name: `Unknown (${formatCode(code)})`,
      bytes: null,
      banks: null,
      known: false,
      provenance: "unknown",
    };
  }
  return { code, ...descriptor };
}

function decodeTitle(rom: Uint8Array, cgbFlag: number): string {
  // HW-NOTE: When CGB flag bit 7 is set, address $0143 is not title data,
  // reducing the title from 16 bytes to 15. Newer headers can also overlap
  // four manufacturer-code bytes; Pan Docs provides no universal discriminator,
  // so this parser deliberately follows the approved 15/16-byte policy.
  // Pan Docs, "0134-0143 - Title" and "013F-0142 - Manufacturer code".
  const titleEnd = (cgbFlag & 0x80) !== 0 ? CGB_TITLE_END : LEGACY_TITLE_END;
  let title = "";
  for (let address = TITLE_START; address <= titleEnd; address += 1) {
    const value = requireHeaderByte(rom, address);
    if (value === 0) {
      break;
    }
    title += value >= 0x20 && value <= 0x7e ? String.fromCharCode(value) : "\uFFFD";
  }
  return title;
}

function computeHeaderChecksum(rom: Uint8Array): number {
  // HW-NOTE: The boot ROM subtracts every byte at $0134-$014C plus one,
  // retaining the low eight bits. Pan Docs, "014D - Header checksum".
  let checksum = 0;
  for (let address = TITLE_START; address <= HEADER_CHECKSUM_INPUT_END; address += 1) {
    checksum = (checksum - requireHeaderByte(rom, address) - 1) & 0xff;
  }
  return checksum;
}

export function parseCartridgeHeader(rom: Uint8Array): CartridgeHeader {
  if (rom.length < HEADER_MINIMUM_LENGTH) {
    throw new CartridgeError(
      "ROM_TOO_SMALL",
      `ROM is ${rom.length} bytes; at least ${HEADER_MINIMUM_LENGTH} bytes are required to read the cartridge header.`,
    );
  }

  const cgbFlag = requireHeaderByte(rom, CGB_FLAG_ADDRESS);
  const storedChecksum = requireHeaderByte(rom, HEADER_CHECKSUM_ADDRESS);
  const computedChecksum = computeHeaderChecksum(rom);

  return {
    title: decodeTitle(rom, cgbFlag),
    cgbFlag,
    cartridgeType: describeCartridgeType(requireHeaderByte(rom, CARTRIDGE_TYPE_ADDRESS)),
    romSize: describeSize(requireHeaderByte(rom, ROM_SIZE_ADDRESS), ROM_SIZE_DESCRIPTORS),
    ramSize: describeSize(requireHeaderByte(rom, RAM_SIZE_ADDRESS), RAM_SIZE_DESCRIPTORS),
    actualRomSizeBytes: rom.length,
    headerChecksum: {
      stored: storedChecksum,
      computed: computedChecksum,
      valid: storedChecksum === computedChecksum,
    },
  };
}

function assertCartridgeAddress(address: number): void {
  const isRom = address >= 0x0000 && address <= 0x7fff;
  const isExternalRam = address >= EXTERNAL_RAM_START && address <= EXTERNAL_RAM_END;
  if (!Number.isInteger(address) || (!isRom && !isExternalRam)) {
    throw new RangeError(
      `Cartridge address must be an integer in $0000-$7FFF or $A000-$BFFF; received ${String(address)}.`,
    );
  }
}

function assertByte(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`Cartridge write value must be an integer byte; received ${String(value)}.`);
  }
}

class RomOnlyCartridge implements Cartridge {
  public readonly header: CartridgeHeader;
  readonly #rom: Uint8Array;

  public constructor(rom: Uint8Array, header: CartridgeHeader) {
    this.header = header;
    this.#rom = rom.slice(0, ROM_ONLY_SIZE);
  }

  public read(address: number): number {
    assertCartridgeAddress(address);
    if (address >= EXTERNAL_RAM_START) {
      // HW-NOTE: Type $00 has no external RAM. Pan Docs does not guarantee an
      // exact open-bus value here, so the emulator deterministically selects
      // $FF, matching the Milestone 1 policy. Pan Docs, "No MBC".
      return 0xff;
    }
    const value = this.#rom[address];
    if (value === undefined) {
      throw new RangeError(`ROM address ${formatCode(address)} is outside the mapped ROM.`);
    }
    return value;
  }

  public write(address: number, value: number): void {
    assertCartridgeAddress(address);
    assertByte(value);
    // HW-NOTE: A 32 KiB no-MBC ROM is directly mapped at $0000-$7FFF and has
    // no mapper registers. Writes therefore have no cartridge effect. Pan Docs,
    // "No MBC". Type $00 also has no external RAM, so $A000-$BFFF is ignored.
  }
}

export function createCartridge(rom: Uint8Array): Cartridge {
  const header = parseCartridgeHeader(rom);

  if (!header.headerChecksum.valid) {
    throw new CartridgeError(
      "INVALID_HEADER_CHECKSUM",
      `Header checksum mismatch: stored ${formatCode(header.headerChecksum.stored)}, computed ${formatCode(header.headerChecksum.computed)}.`,
    );
  }
  if (header.cartridgeType.code !== 0x00) {
    throw new CartridgeError(
      "UNSUPPORTED_CARTRIDGE_TYPE",
      `Cartridge type ${header.cartridgeType.name} is not implemented; Milestone 1 supports ROM ONLY (${formatCode(0x00)}).`,
    );
  }
  if (header.romSize.code !== 0x00 || header.romSize.bytes !== ROM_ONLY_SIZE) {
    throw new CartridgeError(
      "UNSUPPORTED_ROM_SIZE",
      `ROM ONLY cartridges must declare 32 KiB (${formatCode(0x00)}); header declares ${header.romSize.name}.`,
    );
  }
  if (header.ramSize.code !== 0x00 || header.ramSize.bytes !== 0) {
    throw new CartridgeError(
      "UNSUPPORTED_RAM_SIZE",
      `ROM ONLY cartridges must declare no external RAM (${formatCode(0x00)}); header declares ${header.ramSize.name}.`,
    );
  }
  if (rom.length < ROM_ONLY_SIZE) {
    throw new CartridgeError(
      "TRUNCATED_ROM",
      `ROM declares ${ROM_ONLY_SIZE} bytes but contains ${rom.length} bytes.`,
    );
  }

  return new RomOnlyCartridge(rom, header);
}
