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
const GLOBAL_CHECKSUM_HIGH_ADDRESS = 0x14e;
const GLOBAL_CHECKSUM_LOW_ADDRESS = 0x14f;
const ROM_ONLY_SIZE = 32 * 1024;
const ROM_BANK_SIZE = 16 * 1024;
const MBC1_MAXIMUM_ROM_SIZE = 2 * 1024 * 1024;
const MBC3_MAXIMUM_ROM_SIZE = 2 * 1024 * 1024;
const EXTERNAL_RAM_BANK_SIZE = 8 * 1024;
const EXTERNAL_RAM_START = 0xa000;
const EXTERNAL_RAM_END = 0xbfff;

const NINTENDO_LOGO = new Uint8Array([
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83,
  0x00, 0x0c, 0x00, 0x0d, 0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e,
  0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99, 0xbb, 0xbb, 0x67, 0x63,
  0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
]);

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
    // HW-NOTE: The stored global checksum is big-endian and is not verified by
    // the boot ROM. It is retained as stable cartridge identity metadata.
    // Pan Docs, "014E-014F - Global checksum".
    globalChecksum:
      (requireHeaderByte(rom, GLOBAL_CHECKSUM_HIGH_ADDRESS) << 8) |
      requireHeaderByte(rom, GLOBAL_CHECKSUM_LOW_ADDRESS),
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

class ExternalRam {
  readonly #data: Uint8Array;
  #revision = 0;
  #persistedRevision = 0;

  public constructor(size: number) {
    this.#data = new Uint8Array(size);
    // HW-NOTE: Cartridge SRAM power-up contents are not specified. Filling
    // with $FF provides deterministic erased storage. Pan Docs, "MBC1 - Memory".
    this.#data.fill(0xff);
  }

  public get size(): number {
    return this.#data.length;
  }

  public get revision(): number {
    return this.#revision;
  }

  public get dirty(): boolean {
    return this.#revision !== this.#persistedRevision;
  }

  public read(offset: number): number {
    const value = this.#data[offset];
    if (value === undefined) {
      throw new RangeError(`External RAM offset ${String(offset)} is outside mapped RAM.`);
    }
    return value;
  }

  public write(offset: number, value: number): void {
    const previous = this.#data[offset];
    if (previous === undefined) {
      throw new RangeError(`External RAM offset ${String(offset)} is outside mapped RAM.`);
    }
    if (previous === value) {
      return;
    }
    this.#data[offset] = value;
    this.#revision += 1;
  }

  public export(): Uint8Array {
    return this.#data.slice();
  }

  public import(data: Uint8Array): void {
    if (!(data instanceof Uint8Array)) {
      throw new TypeError("Imported cartridge RAM must be a Uint8Array.");
    }
    if (data.length !== this.#data.length) {
      throw new RangeError(
        `Imported cartridge RAM has ${data.length} bytes; expected ${this.#data.length}.`,
      );
    }
    this.#data.set(data);
    this.#revision = 0;
    this.#persistedRevision = 0;
  }

  public markPersisted(revision: number): void {
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > this.#revision) {
      throw new RangeError(
        `Persisted RAM revision must be between 0 and ${String(this.#revision)}; received ${String(revision)}.`,
      );
    }
    if (revision === this.#revision) {
      this.#persistedRevision = revision;
    }
  }
}

abstract class BaseCartridge implements Cartridge {
  public readonly header: CartridgeHeader;
  public readonly hasBattery: boolean;
  protected readonly ram: ExternalRam;

  public constructor(header: CartridgeHeader, ramSizeBytes: number, hasBattery: boolean) {
    this.header = header;
    this.hasBattery = hasBattery;
    this.ram = new ExternalRam(ramSizeBytes);
  }

  public get ramSizeBytes(): number {
    return this.ram.size;
  }

  public get ramDirty(): boolean {
    return this.ram.dirty;
  }

  public get ramRevision(): number {
    return this.ram.revision;
  }

  public exportRam(): Uint8Array {
    return this.ram.export();
  }

  public importRam(data: Uint8Array): void {
    this.ram.import(data);
  }

  public markRamPersisted(revision: number): void {
    this.ram.markPersisted(revision);
  }

  public abstract read(address: number): number;
  public abstract write(address: number, value: number): void;
  public abstract resetMapper(): void;
}

class RomOnlyCartridge extends BaseCartridge {
  readonly #rom: Uint8Array;

  public constructor(rom: Uint8Array, header: CartridgeHeader) {
    super(header, 0, false);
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

  public resetMapper(): void {
    // No-MBC cartridges have no mutable mapper registers.
  }
}

class Mbc1Cartridge extends BaseCartridge {
  readonly #rom: Uint8Array;
  readonly #romBankMask: number;
  readonly #ramBankMask: number;
  readonly #multicart: boolean;
  #ramEnabled = false;
  #lowBankRegister = 0;
  #secondaryBankRegister = 0;
  #bankingMode = 0;

  public constructor(
    rom: Uint8Array,
    header: CartridgeHeader,
    declaredSize: number,
    ramSize: number,
    hasBattery: boolean,
  ) {
    super(header, ramSize, hasBattery);
    this.#rom = rom.slice(0, declaredSize);
    this.#romBankMask = declaredSize / ROM_BANK_SIZE - 1;
    this.#ramBankMask = Math.max(0, ramSize / EXTERNAL_RAM_BANK_SIZE - 1);
    this.#multicart = isMbc1Multicart(rom, declaredSize);
  }

  public read(address: number): number {
    assertCartridgeAddress(address);
    if (address >= EXTERNAL_RAM_START) {
      if (!this.#ramEnabled || this.ramSizeBytes === 0) {
        return 0xff;
      }
      const bank = this.#bankingMode === 0 ? 0 : this.#secondaryBankRegister & this.#ramBankMask;
      return this.ram.read(bank * EXTERNAL_RAM_BANK_SIZE + address - EXTERNAL_RAM_START);
    }

    const bank = address < ROM_BANK_SIZE ? this.lowerRomBank() : this.upperRomBank();
    const offset = bank * ROM_BANK_SIZE + (address & (ROM_BANK_SIZE - 1));
    const value = this.#rom[offset];
    if (value === undefined) {
      throw new RangeError(`MBC1 ROM bank ${String(bank)} is outside the mapped ROM.`);
    }
    return value;
  }

  public write(address: number, value: number): void {
    assertCartridgeAddress(address);
    assertByte(value);
    if (address >= EXTERNAL_RAM_START) {
      if (this.#ramEnabled && this.ramSizeBytes > 0) {
        const bank =
          this.#bankingMode === 0 ? 0 : this.#secondaryBankRegister & this.#ramBankMask;
        this.ram.write(bank * EXTERNAL_RAM_BANK_SIZE + address - EXTERNAL_RAM_START, value);
      }
      return;
    }
    if (address <= 0x1fff) {
      // HW-NOTE: Any value whose low nibble is $A enables MBC1 RAM.
      // Pan Docs, "MBC1 - RAM Enable".
      this.#ramEnabled = (value & 0x0f) === 0x0a;
      return;
    }
    if (address <= 0x3fff) {
      this.#lowBankRegister = value & 0x1f;
      return;
    }
    if (address <= 0x5fff) {
      this.#secondaryBankRegister = value & 0x03;
      return;
    }
    this.#bankingMode = value & 0x01;
  }

  public resetMapper(): void {
    // HW-NOTE: A browser reset is modeled as a cartridge power-on: mapper
    // registers return to their documented initial mapping while external RAM
    // remains battery-backed. Pan Docs, "MBC1" and "MBC1 - Registers".
    this.#ramEnabled = false;
    this.#lowBankRegister = 0;
    this.#secondaryBankRegister = 0;
    this.#bankingMode = 0;
  }

  private lowerRomBank(): number {
    if (this.#bankingMode === 0) {
      return 0;
    }
    const shift = this.#multicart ? 4 : 5;
    return (this.#secondaryBankRegister << shift) & this.#romBankMask;
  }

  private upperRomBank(): number {
    // HW-NOTE: Zero-to-one translation compares the full five-bit register
    // before disconnected ROM address lines are masked. This permits raw $10
    // to alias bank 0 on a 256 KiB cart. Pan Docs, "MBC1 - ROM Bank Number".
    const translatedLow = this.#lowBankRegister === 0 ? 1 : this.#lowBankRegister;
    if (this.#multicart) {
      return (
        ((this.#secondaryBankRegister << 4) | (translatedLow & 0x0f)) & this.#romBankMask
      );
    }
    return ((this.#secondaryBankRegister << 5) | translatedLow) & this.#romBankMask;
  }
}

class Mbc3Cartridge extends BaseCartridge {
  readonly #rom: Uint8Array;
  readonly #romBankMask: number;
  readonly #ramBankMask: number;
  readonly #hasRtc: boolean;
  readonly #liveRtc = new Uint8Array(5);
  readonly #latchedRtc = new Uint8Array(5);
  #ramAndRtcEnabled = false;
  #romBankRegister = 0;
  #externalSelection = 0;
  #previousLatchWrite = 0xff;

  public constructor(
    rom: Uint8Array,
    header: CartridgeHeader,
    declaredSize: number,
    ramSize: number,
    hasBattery: boolean,
    hasRtc: boolean,
  ) {
    super(header, ramSize, hasBattery);
    this.#rom = rom.slice(0, declaredSize);
    this.#romBankMask = declaredSize / ROM_BANK_SIZE - 1;
    this.#ramBankMask = Math.max(0, ramSize / EXTERNAL_RAM_BANK_SIZE - 1);
    this.#hasRtc = hasRtc;
  }

  public read(address: number): number {
    assertCartridgeAddress(address);
    if (address < ROM_BANK_SIZE) {
      return this.readRomByte(address);
    }
    if (address < 0x8000) {
      const translatedBank = this.#romBankRegister === 0 ? 1 : this.#romBankRegister;
      const bank = translatedBank & this.#romBankMask;
      return this.readRomByte(bank * ROM_BANK_SIZE + address - ROM_BANK_SIZE);
    }
    if (!this.#ramAndRtcEnabled) {
      return 0xff;
    }
    if (this.#externalSelection <= 0x07 && this.ramSizeBytes > 0) {
      // HW-NOTE: Regular MBC3 exposes selectors $00-$07 but has at most four
      // physical RAM banks; disconnected bank bits mirror connected storage.
      // Pan Docs does not explicitly state this aliasing behavior.
      const bank = this.#externalSelection & this.#ramBankMask;
      return this.ram.read(bank * EXTERNAL_RAM_BANK_SIZE + address - EXTERNAL_RAM_START);
    }
    if (this.#hasRtc && this.#externalSelection >= 0x08 && this.#externalSelection <= 0x0c) {
      return this.#latchedRtc[this.#externalSelection - 0x08] ?? 0xff;
    }
    return 0xff;
  }

  public write(address: number, value: number): void {
    assertCartridgeAddress(address);
    assertByte(value);
    if (address >= EXTERNAL_RAM_START) {
      this.writeExternal(address, value);
      return;
    }
    if (address <= 0x1fff) {
      this.#ramAndRtcEnabled = (value & 0x0f) === 0x0a;
      return;
    }
    if (address <= 0x3fff) {
      this.#romBankRegister = value & 0x7f;
      return;
    }
    if (address <= 0x5fff) {
      this.#externalSelection = value;
      return;
    }

    // HW-NOTE: MBC3 latches on an exact $00->$01 write transition. The
    // deterministic RTC stub never advances, but live writes remain invisible
    // until this edge copies them into the read snapshot. Pan Docs, "MBC3 -
    // Latch Clock Data".
    if (this.#previousLatchWrite === 0x00 && value === 0x01 && this.#hasRtc) {
      this.#latchedRtc.set(this.#liveRtc);
    }
    this.#previousLatchWrite = value;
  }

  public resetMapper(): void {
    // HW-NOTE: Pan Docs specifies the bank/register interface but not the exact
    // battery-backed RTC latch state across a console power cycle. Mapper
    // selection/enable/latch-edge registers reset; frozen live RTC and RAM data
    // persist, and the visible RTC snapshot is refreshed deterministically.
    // Pan Docs, "MBC3" and "MBC3 - Latch Clock Data".
    this.#ramAndRtcEnabled = false;
    this.#romBankRegister = 0;
    this.#externalSelection = 0;
    this.#previousLatchWrite = 0xff;
    this.#latchedRtc.set(this.#liveRtc);
  }

  private readRomByte(offset: number): number {
    const value = this.#rom[offset];
    if (value === undefined) {
      throw new RangeError(`MBC3 ROM offset ${String(offset)} is outside mapped ROM.`);
    }
    return value;
  }

  private writeExternal(address: number, value: number): void {
    if (!this.#ramAndRtcEnabled) {
      return;
    }
    if (this.#externalSelection <= 0x07 && this.ramSizeBytes > 0) {
      const bank = this.#externalSelection & this.#ramBankMask;
      this.ram.write(bank * EXTERNAL_RAM_BANK_SIZE + address - EXTERNAL_RAM_START, value);
      return;
    }
    if (this.#hasRtc && this.#externalSelection >= 0x08 && this.#externalSelection <= 0x0c) {
      const register = this.#externalSelection - 0x08;
      const masks = [0x3f, 0x3f, 0x1f, 0xff, 0xc1] as const;
      // HW-NOTE: Pan Docs specifies valid RTC ranges but not invalid-write
      // behavior. This frozen stub deterministically masks physically described
      // register bits and does not consult wall-clock time.
      this.#liveRtc[register] = value & (masks[register] ?? 0xff);
    }
  }
}

type MapperKind = "rom-only" | "mbc1" | "mbc3";

interface MapperConfiguration {
  readonly kind: MapperKind;
  readonly hasRam: boolean;
  readonly hasBattery: boolean;
  readonly hasRtc: boolean;
}

function mapperConfiguration(type: number): MapperConfiguration | undefined {
  switch (type) {
    case 0x00:
      return { kind: "rom-only", hasRam: false, hasBattery: false, hasRtc: false };
    case 0x01:
      return { kind: "mbc1", hasRam: false, hasBattery: false, hasRtc: false };
    case 0x02:
      return { kind: "mbc1", hasRam: true, hasBattery: false, hasRtc: false };
    case 0x03:
      return { kind: "mbc1", hasRam: true, hasBattery: true, hasRtc: false };
    case 0x0f:
      return { kind: "mbc3", hasRam: false, hasBattery: true, hasRtc: true };
    case 0x10:
      return { kind: "mbc3", hasRam: true, hasBattery: true, hasRtc: true };
    case 0x11:
      return { kind: "mbc3", hasRam: false, hasBattery: false, hasRtc: false };
    case 0x12:
      return { kind: "mbc3", hasRam: true, hasBattery: false, hasRtc: false };
    case 0x13:
      return { kind: "mbc3", hasRam: true, hasBattery: true, hasRtc: false };
    default:
      return undefined;
  }
}

function isMbc1Multicart(rom: Uint8Array, declaredSize: number): boolean {
  if (declaredSize !== 1024 * 1024) {
    return false;
  }
  const headerBase = 0x10 * ROM_BANK_SIZE;
  for (let index = 0; index < NINTENDO_LOGO.length; index += 1) {
    if (rom[headerBase + 0x104 + index] !== NINTENDO_LOGO[index]) {
      return false;
    }
  }
  let checksum = 0;
  for (let address = 0x134; address <= 0x14c; address += 1) {
    checksum = (checksum - (rom[headerBase + address] ?? 0) - 1) & 0xff;
  }
  // HW-NOTE: Pan Docs identifies MBC1M via a Nintendo header in bank $10 but
  // calls this a heuristic. Requiring its logo and valid embedded checksum
  // avoids classifying ordinary 1 MiB MBC1 data on logo bytes alone.
  // Pan Docs, "MBC1M - 1 MiB Multi-Game Compilation Carts".
  return checksum === rom[headerBase + HEADER_CHECKSUM_ADDRESS];
}

function validateRamSize(
  header: CartridgeHeader,
  configuration: MapperConfiguration,
): number {
  if (!configuration.hasRam) {
    if (header.ramSize.code !== 0x00 || header.ramSize.bytes !== 0) {
      throw new CartridgeError(
        "UNSUPPORTED_RAM_SIZE",
        `Cartridge type ${header.cartridgeType.name} must declare no external RAM; header declares ${header.ramSize.name}.`,
      );
    }
    return 0;
  }
  if (
    (header.ramSize.code !== 0x02 && header.ramSize.code !== 0x03) ||
    header.ramSize.bytes === null
  ) {
    throw new CartridgeError(
      "UNSUPPORTED_RAM_SIZE",
      `Cartridge type ${header.cartridgeType.name} requires 8 KiB or 32 KiB RAM; header declares ${header.ramSize.name}.`,
    );
  }
  return header.ramSize.bytes;
}

export function createCartridge(rom: Uint8Array): Cartridge {
  const header = parseCartridgeHeader(rom);

  if (!header.headerChecksum.valid) {
    throw new CartridgeError(
      "INVALID_HEADER_CHECKSUM",
      `Header checksum mismatch: stored ${formatCode(header.headerChecksum.stored)}, computed ${formatCode(header.headerChecksum.computed)}.`,
    );
  }
  const configuration = mapperConfiguration(header.cartridgeType.code);
  if (configuration === undefined) {
    throw new CartridgeError(
      "UNSUPPORTED_CARTRIDGE_TYPE",
      `Cartridge type ${header.cartridgeType.name} is not implemented; supported families are ROM ONLY, MBC1, and MBC3.`,
    );
  }
  if (
    configuration.kind === "rom-only" &&
    (header.romSize.code !== 0x00 || header.romSize.bytes !== ROM_ONLY_SIZE)
  ) {
    throw new CartridgeError(
      "UNSUPPORTED_ROM_SIZE",
      `ROM ONLY cartridges must declare 32 KiB (${formatCode(0x00)}); header declares ${header.romSize.name}.`,
    );
  }
  const maximumRomSize =
    configuration.kind === "mbc3" ? MBC3_MAXIMUM_ROM_SIZE : MBC1_MAXIMUM_ROM_SIZE;
  if (
    header.romSize.bytes === null ||
    header.romSize.code > 0x06 ||
    header.romSize.bytes > maximumRomSize
  ) {
    throw new CartridgeError(
      "UNSUPPORTED_ROM_SIZE",
      `Cartridge ROM size ${header.romSize.name} is not supported by ${configuration.kind.toUpperCase()}.`,
    );
  }
  const declaredSize = header.romSize.bytes;
  const ramSize = validateRamSize(header, configuration);
  if (configuration.kind === "mbc1" && declaredSize > 512 * 1024 && ramSize > 8 * 1024) {
    throw new CartridgeError(
      "UNSUPPORTED_RAM_SIZE",
      "MBC1 cartridges larger than 512 KiB can expose at most one fixed 8 KiB RAM bank.",
    );
  }
  if (rom.length < declaredSize) {
    throw new CartridgeError(
      "TRUNCATED_ROM",
      `ROM declares ${declaredSize} bytes but contains ${rom.length} bytes.`,
    );
  }

  switch (configuration.kind) {
    case "rom-only":
      return new RomOnlyCartridge(rom, header);
    case "mbc1":
      return new Mbc1Cartridge(
        rom,
        header,
        declaredSize,
        ramSize,
        configuration.hasBattery,
      );
    case "mbc3":
      return new Mbc3Cartridge(
        rom,
        header,
        declaredSize,
        ramSize,
        configuration.hasBattery,
        configuration.hasRtc,
      );
  }
}
