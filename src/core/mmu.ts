import { Apu, APU_REGISTER } from "./apu";
import type { AudioSampleCallback } from "./apu";
import type { Cartridge } from "./types";
import { Joypad } from "./joypad";
import { Ppu, PPU_REGISTER } from "./ppu";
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
const JOYPAD_ADDRESS = 0xff00;
const SC_ADDRESS = 0xff02;
const IF_ADDRESS = 0xff0f;
const DMA_ADDRESS = 0xff46;
const SERIAL_TRANSFER_MASK = 0x81;
const SERIAL_TRANSFER_M_CYCLES = 1024;
const SERIAL_INTERRUPT_MASK = 0x08;
const TIMER_INTERRUPT_MASK = 0x04;
const STAT_INTERRUPT_MASK = 0x02;
const VBLANK_INTERRUPT_MASK = 0x01;
const JOYPAD_INTERRUPT_MASK = 0x10;
const INTERRUPT_MASK = 0x1f;
const UNUSED_INTERRUPT_BITS = 0xe0;

const WRAM_SIZE = WRAM_END - WRAM_START + 1;
const IO_SIZE = IO_END - IO_START + 1;
const HRAM_SIZE = HRAM_END - HRAM_START + 1;

export interface MmuOptions {
  readonly onSerialByte?: ((value: number) => void) | undefined;
  readonly onAudioSample?: AudioSampleCallback | undefined;
}

/**
 * The DMG memory bus after the original boot ROM has handed execution to the
 * cartridge at $0100. Bus-facing CPU accesses consume one M-cycle; component
 * accesses use peek/poke so they do not invent CPU bus cycles.
 */
export class Mmu {
  public readonly apu: Apu;
  public readonly ppu: Ppu;
  public readonly joypad: Joypad;

  readonly #cartridge: Cartridge;
  readonly #wram = new Uint8Array(WRAM_SIZE);
  readonly #io = new Uint8Array(IO_SIZE);
  readonly #hram = new Uint8Array(HRAM_SIZE);
  readonly #onSerialByte: ((value: number) => void) | undefined;
  readonly #timer: Timer;
  #interruptEnable = 0;
  #mCycles = 0;
  #serialTransferMCyclesRemaining: number | null = null;
  #oamDmaIndex: number | null = null;
  #oamDmaSourceBase = 0;
  #dmaRegister = 0xff;

  public constructor(cartridge: Cartridge, options: MmuOptions = {}) {
    this.#cartridge = cartridge;
    this.#onSerialByte = options.onSerialByte;
    this.joypad = new Joypad({
      requestInterrupt: () => this.requestInterrupt(JOYPAD_INTERRUPT_MASK),
    });
    this.ppu = new Ppu({
      requestVBlankInterrupt: () => this.requestInterrupt(VBLANK_INTERRUPT_MASK),
      requestStatInterrupt: () => this.requestInterrupt(STAT_INTERRUPT_MASK),
    });
    const postBootDividerCounter = 0xabcc;
    this.apu = new Apu({
      dividerCounter: postBootDividerCounter,
      onSample: options.onAudioSample,
    });
    this.#timer = new Timer({
      // HW-NOTE: Pan Docs reports DIV=$AB at DMG boot-ROM hand-off but the
      // lower counter byte is not directly readable. $CC is selected
      // deterministically so the exposed byte is exact and subsequent edge
      // timing is repeatable; its phase remains an explicit model assumption.
      // Pan Docs, "Power-Up Sequence - Hardware registers".
      dividerCounter: postBootDividerCounter,
      requestInterrupt: () => this.requestInterrupt(TIMER_INTERRUPT_MASK),
      clockApuFrameSequencer: () => this.apu.clockFrameSequencer(),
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

  public get oamDmaActive(): boolean {
    return this.#oamDmaIndex !== null;
  }

  public read(address: number): number {
    assertAddress(address);
    const blockedByDma = this.isCpuBusBlockedByDma(address);
    this.advanceMachineCycle();
    return blockedByDma ? 0xff : this.readMapped(address, true);
  }

  public write(address: number, value: number): void {
    assertAddress(address);
    assertByte(value);
    const blockedByDma = this.isCpuBusBlockedByDma(address);
    this.advanceMachineCycle();
    if (!blockedByDma) {
      this.writeMapped(address, value, true);
    }
  }

  public peek(address: number): number {
    assertAddress(address);
    return this.readMapped(address, false);
  }

  public poke(address: number, value: number): void {
    assertAddress(address);
    assertByte(value);
    this.writeMapped(address, value, false);
  }

  public tick(mCycles = 1): void {
    if (!Number.isSafeInteger(mCycles) || mCycles <= 0) {
      throw new RangeError(`M-cycle count must be a positive safe integer; received ${String(mCycles)}.`);
    }

    if (this.#mCycles > Number.MAX_SAFE_INTEGER - mCycles) {
      throw new RangeError("M-cycle counter exceeded the largest safe integer.");
    }
    for (let cycle = 0; cycle < mCycles; cycle += 1) {
      this.advanceMachineCycle();
    }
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
      [0x01, 0x00], // SB
      [0x02, 0x7e], // SC
      [0x04, 0xab], // DIV
      [0x05, 0x00], // TIMA
      [0x06, 0x00], // TMA
      [0x07, 0xf8], // TAC
      [0x0f, 0x01], // IF, upper bits are supplied on reads
      // FF40-FF45 and FF47-FF4B are owned by the PPU. FF46 is the DMA unit.
    ];

    for (const [offset, value] of defaults) {
      this.#io[offset] = value;
    }
  }

  private readMapped(address: number, cpuAccess: boolean): number {
    if (address < VRAM_START) {
      return this.#cartridge.read(address);
    }
    if (address <= VRAM_END) {
      return this.ppu.readVram(address, cpuAccess);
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
      return this.ppu.readOam(address, cpuAccess);
    }
    if (address >= UNUSABLE_START && address <= UNUSABLE_END) {
      // HW-NOTE: Real DMG behavior outside OAM blocking can vary and may cause
      // OAM corruption. This unusable range deterministically reads $FF and
      // ignores writes; Pan Docs, "Memory Map: FEA0-FEFF range".
      return 0xff;
    }
    if (address >= IO_START && address <= IO_END) {
      if (address === JOYPAD_ADDRESS) {
        return this.joypad.read();
      }
      if (address >= TIMER_REGISTER.DIV && address <= TIMER_REGISTER.TAC) {
        return this.#timer.read(address);
      }
      if (isApuAddress(address)) {
        return this.apu.read(address, cpuAccess);
      }
      if (isPpuRegister(address)) {
        return this.ppu.readRegister(address);
      }
      if (address === DMA_ADDRESS) {
        return this.#dmaRegister;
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

  private writeMapped(address: number, value: number, cpuAccess: boolean): void {
    if (address < VRAM_START) {
      this.#cartridge.write(address, value);
      return;
    }
    if (address <= VRAM_END) {
      this.ppu.writeVram(address, value, cpuAccess);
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
      this.ppu.writeOam(address, value, cpuAccess);
      return;
    }
    if (address >= UNUSABLE_START && address <= UNUSABLE_END) {
      return;
    }
    if (address >= IO_START && address <= IO_END) {
      if (address === JOYPAD_ADDRESS) {
        this.joypad.write(value);
        return;
      }
      if (address >= TIMER_REGISTER.DIV && address <= TIMER_REGISTER.TAC) {
        this.#timer.write(address, value);
        return;
      }
      if (isApuAddress(address)) {
        this.apu.write(address, value, cpuAccess);
        return;
      }
      if (isPpuRegister(address)) {
        this.ppu.writeRegister(address, value);
        return;
      }
      if (address === DMA_ADDRESS) {
        this.startOamDma(value);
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

  private advanceMachineCycle(): void {
    if (this.#mCycles === Number.MAX_SAFE_INTEGER) {
      throw new RangeError("M-cycle counter exceeded the largest safe integer.");
    }
    this.#mCycles += 1;
    this.#timer.tickTCycle();
    this.apu.tickTCycle(0);
    this.#timer.tickTCycle();
    this.apu.tickTCycle(1);
    this.#timer.tickTCycle();
    this.apu.tickTCycle(2);
    this.#timer.tickTCycle();
    this.apu.tickTCycle(3);
    this.ppu.tickMachineCycle();
    if (this.#serialTransferMCyclesRemaining !== null) {
      this.advanceSerialTransfer(1);
    }
    if (this.#oamDmaIndex !== null) {
      this.advanceOamDma();
    }
  }

  private startOamDma(value: number): void {
    this.#dmaRegister = value;
    this.#oamDmaSourceBase = value << 8;
    this.#oamDmaIndex = 0;
    this.ppu.setOamDmaState(0);
  }

  private advanceOamDma(): void {
    const index = this.#oamDmaIndex;
    if (index === null) {
      return;
    }

    const sourceAddress = (this.#oamDmaSourceBase + index) & 0xffff;
    this.ppu.writeOamDmaByte(index, this.readMapped(sourceAddress, false));
    const nextIndex = index + 1;
    if (nextIndex === 160) {
      this.#oamDmaIndex = null;
      this.ppu.setOamDmaState(null);
    } else {
      this.#oamDmaIndex = nextIndex;
      this.ppu.setOamDmaState(nextIndex);
    }
  }

  private isCpuBusBlockedByDma(address: number): boolean {
    // HW-NOTE: On DMG, only HRAM $FF80-$FFFE remains accessible to the CPU
    // during OAM DMA. The state is sampled before the M-cycle advances so the
    // 160th transfer cycle remains blocked. Pan Docs, "OAM DMA Transfer".
    return this.#oamDmaIndex !== null && (address < HRAM_START || address > HRAM_END);
  }

  private requestInterrupt(mask: number): void {
    this.#io[IF_ADDRESS - IO_START] =
      (readArray(this.#io, IF_ADDRESS - IO_START) | mask) & INTERRUPT_MASK;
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

function isPpuRegister(address: number): boolean {
  return (
    (address >= PPU_REGISTER.LCDC && address <= PPU_REGISTER.LYC) ||
    (address >= PPU_REGISTER.BGP && address <= PPU_REGISTER.WX)
  );
}

function isApuAddress(address: number): boolean {
  return (
    (address >= APU_REGISTER.NR10 && address <= APU_REGISTER.NR52) ||
    (address >= APU_REGISTER.WAVE_RAM_START && address <= APU_REGISTER.WAVE_RAM_END)
  );
}
