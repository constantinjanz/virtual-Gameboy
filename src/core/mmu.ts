import type { Cartridge } from "./types";
import { Timer, TIMER_REGISTER } from "./timer";

const ADDRESS_SPACE_SIZE = 0x10000;
const VRAM_START = 0x8000;
const VRAM_END = 0x9fff;
const EXTERNAL_RAM_START = 0xa000;
const EXTERNAL_RAM_END = 0xbfff;
const WRAM_START = 0xc000;
const WRAM_END = 0xdfff;
const ECHO_RAM_START = 0xe000;
const ECHO_RAM_END = 0xfdff;
const OAM_START = 0xfe00;
const OAM_END = 0xfe9f;
const UNUSABLE_START = 0xfea0;
const UNUSABLE_END = 0xfeff;
const IO_START = 0xff00;
const IO_END = 0xff7f;
const HRAM_START = 0xff80;
const HRAM_END = 0xfffe;
const SB_ADDRESS = 0xff01;
const SC_ADDRESS = 0xff02;
const IF_ADDRESS = 0xff0f;
const SERIAL_TRANSFER_MASK = 0x81;
const SERIAL_TRANSFER_M_CYCLES = 1024;
const SERIAL_INTERRUPT_MASK = 0x08;
const TIMER_INTERRUPT_MASK = 0x04;
const INTERRUPT_MASK = 0x1f;
const UNUSED_INTERRUPT_BITS = 0xe0;

const VRAM_SIZE = VRAM_END - VRAM_START + 1;
const WRAM_SIZE = WRAM_END - WRAM_START + 1;
const OAM_SIZE = OAM_END - OAM_START + 1;
const IO_SIZE = IO_END - IO_START + 1;
const HRAM_SIZE = HRAM_END - HRAM_START + 1;

export interface MmuOptions {
  readonly onSerialByte?: ((value: number) => void) | undefined;
}

/**
 * The DMG memory bus after the original boot ROM has handed execution to the
 * cartridge at $0100. Bus-facing CPU accesses consume one M-cycle; component
 * accesses use peek/poke so they do not invent CPU bus cycles.
 */
export class Mmu {
  readonly #cartridge: Cartridge;
  readonly #vram = new Uint8Array(VRAM_SIZE);
  readonly #wram = new Uint8Array(WRAM_SIZE);
  readonly #oam = new Uint8Array(OAM_SIZE);
  readonly #io = new Uint8Array(IO_SIZE);
  readonly #hram = new Uint8Array(HRAM_SIZE);
  readonly #onSerialByte: ((value: number) => void) | undefined;
  readonly #timer: Timer;
  #interruptEnable = 0;
  #mCycles = 0;
  #serialTransferMCyclesRemaining: number | null = null;

  public constructor(cartridge: Cartridge, options: MmuOptions = {}) {
    this.#cartridge = cartridge;
    this.#onSerialByte = options.onSerialByte;
    this.#timer = new Timer({
      // HW-NOTE: Pan Docs reports DIV=$AB at DMG boot-ROM hand-off but the
      // lower counter byte is not directly readable. $CC is selected
      // deterministically so the exposed byte is exact and subsequent edge
      // timing is repeatable; its phase remains an explicit model assumption.
      // Pan Docs, "Power-Up Sequence - Hardware registers".
      dividerCounter: 0xabcc,
      requestInterrupt: () => {
        this.#io[IF_ADDRESS - IO_START] =
          (readArray(this.#io, IF_ADDRESS - IO_START) | TIMER_INTERRUPT_MASK) & INTERRUPT_MASK;
      },
    });

    // HW-NOTE: WRAM and HRAM contain nondeterministic power-up data on real
    // hardware. Determinism is a project requirement, so all typed-array RAM
    // (including VRAM and OAM where values are otherwise unspecified here) is
    // deliberately initialized to $00. Pan Docs, "Power-Up Sequence",
    // "Console state after boot ROM hand-off: Common remarks".
    this.initializePostBootIo();
  }

  public get mCycles(): number {
    return this.#mCycles;
  }

  public read(address: number): number {
    assertAddress(address);
    this.tick();
    return this.readMapped(address);
  }

  public write(address: number, value: number): void {
    assertAddress(address);
    assertByte(value);
    this.tick();
    this.writeMapped(address, value);
  }

  public peek(address: number): number {
    assertAddress(address);
    return this.readMapped(address);
  }

  public poke(address: number, value: number): void {
    assertAddress(address);
    assertByte(value);
    this.writeMapped(address, value);
  }

  public tick(mCycles = 1): void {
    if (!Number.isSafeInteger(mCycles) || mCycles <= 0) {
      throw new RangeError(`M-cycle count must be a positive safe integer; received ${String(mCycles)}.`);
    }

    const next = this.#mCycles + mCycles;
    if (!Number.isSafeInteger(next)) {
      throw new RangeError("M-cycle counter exceeded the largest safe integer.");
    }
    this.#mCycles = next;
    this.#timer.tickMCycles(mCycles);
    this.advanceSerialTransfer(mCycles);
  }

  public enterStop(): void {
    // HW-NOTE: Entering STOP resets the complete system counter immediately;
    // subsequent stopped CPU steps advance no cycles, so it remains frozen
    // until wake. Pan Docs, "Timer and Divider Registers - DIV" and "Stopping".
    this.#timer.resetSystemCounter();
  }

  private initializePostBootIo(): void {
    // HW-NOTE: These are the DMG/MGB values observed at PC=$0100 after the
    // boot ROM finishes. Registers absent from the Pan Docs table remain at
    // the deterministic $00 array default. Pan Docs, "Power-Up Sequence",
    // "Hardware registers" (DMG / MGB column).
    const defaults: readonly (readonly [offset: number, value: number])[] = [
      [0x00, 0xcf], // P1
      [0x01, 0x00], // SB
      [0x02, 0x7e], // SC
      [0x04, 0xab], // DIV
      [0x05, 0x00], // TIMA
      [0x06, 0x00], // TMA
      [0x07, 0xf8], // TAC
      [0x0f, 0x01], // IF, upper bits are supplied on reads
      [0x10, 0x80], // NR10
      [0x11, 0xbf], // NR11
      [0x12, 0xf3], // NR12
      [0x13, 0xff], // NR13
      [0x14, 0xbf], // NR14
      [0x16, 0x3f], // NR21
      [0x17, 0x00], // NR22
      [0x18, 0xff], // NR23
      [0x19, 0xbf], // NR24
      [0x1a, 0x7f], // NR30
      [0x1b, 0xff], // NR31
      [0x1c, 0x9f], // NR32
      [0x1d, 0xff], // NR33
      [0x1e, 0xbf], // NR34
      [0x20, 0xff], // NR41
      [0x21, 0x00], // NR42
      [0x22, 0x00], // NR43
      [0x23, 0xbf], // NR44
      [0x24, 0x77], // NR50
      [0x25, 0xf3], // NR51
      [0x26, 0xf1], // NR52
      [0x40, 0x91], // LCDC
      [0x41, 0x85], // STAT
      [0x42, 0x00], // SCY
      [0x43, 0x00], // SCX
      [0x44, 0x00], // LY
      [0x45, 0x00], // LYC
      [0x46, 0xff], // DMA
      [0x47, 0xfc], // BGP
      // OBP0/OBP1 are uninitialized on hardware and deliberately remain $00.
      [0x4a, 0x00], // WY
      [0x4b, 0x00], // WX
    ];

    for (const [offset, value] of defaults) {
      this.#io[offset] = value;
    }
  }

  private readMapped(address: number): number {
    if (address < VRAM_START) {
      return this.#cartridge.read(address);
    }
    if (address <= VRAM_END) {
      return readArray(this.#vram, address - VRAM_START);
    }
    if (address >= EXTERNAL_RAM_START && address <= EXTERNAL_RAM_END) {
      return this.#cartridge.read(address);
    }
    if (address >= WRAM_START && address <= WRAM_END) {
      return readArray(this.#wram, address - WRAM_START);
    }
    if (address >= ECHO_RAM_START && address <= ECHO_RAM_END) {
      // HW-NOTE: $E000-$FDFF has only the lower 13 address bits connected and
      // therefore mirrors $C000-$DDFF. Pan Docs, "Memory Map: Echo RAM".
      return readArray(this.#wram, address - ECHO_RAM_START);
    }
    if (address >= OAM_START && address <= OAM_END) {
      return readArray(this.#oam, address - OAM_START);
    }
    if (address >= UNUSABLE_START && address <= UNUSABLE_END) {
      // HW-NOTE: Real DMG behavior outside OAM blocking can vary and may cause
      // OAM corruption. Milestone 2 has no PPU bus arbitration, so this range
      // deterministically reads $FF and ignores writes as required here. Pan
      // Docs, "Memory Map: FEA0-FEFF range".
      return 0xff;
    }
    if (address >= IO_START && address <= IO_END) {
      if (address >= TIMER_REGISTER.DIV && address <= TIMER_REGISTER.TAC) {
        return this.#timer.read(address);
      }
      if (address === IF_ADDRESS) {
        return UNUSED_INTERRUPT_BITS | (readArray(this.#io, address - IO_START) & INTERRUPT_MASK);
      }
      if (address === SC_ADDRESS) {
        return 0x7e | (readArray(this.#io, address - IO_START) & SERIAL_TRANSFER_MASK);
      }
      if (!isMappedDmgIoAddress(address)) {
        // HW-NOTE: Unmapped and CGB-only I/O registers are not connected on a
        // DMG and read as open bus. Pan Docs, "Memory Map - I/O ranges".
        return 0xff;
      }
      return readArray(this.#io, address - IO_START);
    }
    if (address >= HRAM_START && address <= HRAM_END) {
      return readArray(this.#hram, address - HRAM_START);
    }
    return this.#interruptEnable;
  }

  private writeMapped(address: number, value: number): void {
    if (address < VRAM_START) {
      this.#cartridge.write(address, value);
      return;
    }
    if (address <= VRAM_END) {
      this.#vram[address - VRAM_START] = value;
      return;
    }
    if (address >= EXTERNAL_RAM_START && address <= EXTERNAL_RAM_END) {
      this.#cartridge.write(address, value);
      return;
    }
    if (address >= WRAM_START && address <= WRAM_END) {
      this.#wram[address - WRAM_START] = value;
      return;
    }
    if (address >= ECHO_RAM_START && address <= ECHO_RAM_END) {
      this.#wram[address - ECHO_RAM_START] = value;
      return;
    }
    if (address >= OAM_START && address <= OAM_END) {
      this.#oam[address - OAM_START] = value;
      return;
    }
    if (address >= UNUSABLE_START && address <= UNUSABLE_END) {
      return;
    }
    if (address >= IO_START && address <= IO_END) {
      if (address >= TIMER_REGISTER.DIV && address <= TIMER_REGISTER.TAC) {
        this.#timer.write(address, value);
        return;
      }
      if (address === IF_ADDRESS) {
        this.#io[address - IO_START] = value & INTERRUPT_MASK;
        return;
      }

      if (!isMappedDmgIoAddress(address)) {
        return;
      }

      this.#io[address - IO_START] = value;
      if (address === SC_ADDRESS) {
        this.#serialTransferMCyclesRemaining = null;
        if ((value & SERIAL_TRANSFER_MASK) !== SERIAL_TRANSFER_MASK) {
          return;
        }

        // The hook observes the conventional Blargg debug-port write without
        // changing the hardware-visible completion time.
        this.#onSerialByte?.(readArray(this.#io, SB_ADDRESS - IO_START));
        this.#serialTransferMCyclesRemaining = SERIAL_TRANSFER_M_CYCLES;
      }
      return;
    }
    if (address >= HRAM_START && address <= HRAM_END) {
      this.#hram[address - HRAM_START] = value;
      return;
    }
    this.#interruptEnable = value;
  }

  private advanceSerialTransfer(mCycles: number): void {
    if (this.#serialTransferMCyclesRemaining === null) {
      return;
    }
    this.#serialTransferMCyclesRemaining -= mCycles;
    if (this.#serialTransferMCyclesRemaining > 0) {
      return;
    }

    // HW-NOTE: At 8192 Hz, an internal-clock transfer shifts eight bits in
    // 4096 T-cycles (1024 normal-speed M-cycles), then clears SC.7 and requests
    // the serial interrupt. Pan Docs, "Serial Data Transfer".
    this.#serialTransferMCyclesRemaining = null;
    this.#io[SC_ADDRESS - IO_START] = readArray(this.#io, SC_ADDRESS - IO_START) & 0x7f;
    this.#io[IF_ADDRESS - IO_START] =
      (readArray(this.#io, IF_ADDRESS - IO_START) | SERIAL_INTERRUPT_MASK) & INTERRUPT_MASK;
  }
}

// Both spellings are exported so call sites can use the architecture acronym
// without giving up conventional TypeScript class casing.
export { Mmu as MMU };

function assertAddress(address: number): void {
  if (!Number.isInteger(address) || address < 0 || address >= ADDRESS_SPACE_SIZE) {
    throw new RangeError(`MMU address must be a 16-bit integer; received ${String(address)}.`);
  }
}

function assertByte(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`MMU write value must be an integer byte; received ${String(value)}.`);
  }
}

function readArray(array: Uint8Array, index: number): number {
  const value = array[index];
  if (value === undefined) {
    throw new RangeError(`Internal MMU array index is out of range: ${String(index)}.`);
  }
  return value;
}

function isMappedDmgIoAddress(address: number): boolean {
  return (
    (address >= 0xff00 && address <= 0xff02) ||
    (address >= 0xff04 && address <= 0xff07) ||
    address === 0xff0f ||
    (address >= 0xff10 && address <= 0xff26) ||
    (address >= 0xff30 && address <= 0xff4b) ||
    address === 0xff50
  );
}
