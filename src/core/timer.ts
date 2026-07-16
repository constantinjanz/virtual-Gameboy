export const TIMER_REGISTER = {
  DIV: 0xff04,
  TIMA: 0xff05,
  TMA: 0xff06,
  TAC: 0xff07,
} as const;

export interface TimerOptions {
  readonly dividerCounter?: number;
  readonly tima?: number;
  readonly tma?: number;
  readonly tac?: number;
  readonly requestInterrupt?: () => void;
  readonly clockApuFrameSequencer?: (() => void) | undefined;
}

const BYTE_MASK = 0xff;
const WORD_MASK = 0xffff;
const TAC_MASK = 0x07;
const TAC_UNUSED_BITS = 0xf8;
const TIMER_ENABLE_MASK = 0x04;
const RELOAD_DELAY_T_CYCLES = 4;
const TIMER_DIVIDER_BITS: readonly number[] = [9, 3, 5, 7];
const APU_DIVIDER_BIT = 12;

const noopInterruptRequest = (): void => undefined;

/**
 * DMG divider and programmable timer, advanced from deterministic emulated
 * cycles. It deliberately has no dependency on the CPU bus or browser APIs.
 */
export class Timer {
  readonly #requestInterrupt: () => void;
  readonly #clockApuFrameSequencer: (() => void) | undefined;
  #dividerCounter: number;
  #tima: number;
  #tma: number;
  #tac: number;
  #reloadDelayTCycles: number | null = null;
  #reloadJustOccurred = false;

  public constructor(options: TimerOptions = {}) {
    this.#dividerCounter = options.dividerCounter ?? 0;
    this.#tima = options.tima ?? 0;
    this.#tma = options.tma ?? 0;
    this.#tac = options.tac ?? 0;
    this.#requestInterrupt = options.requestInterrupt ?? noopInterruptRequest;
    this.#clockApuFrameSequencer = options.clockApuFrameSequencer;

    assertWord(this.#dividerCounter, "divider counter");
    assertByte(this.#tima, "TIMA");
    assertByte(this.#tma, "TMA");
    assertByte(this.#tac, "TAC");
    this.#tac &= TAC_MASK;
  }

  /** The full internal divider is exposed for deterministic save-state wiring. */
  public get dividerCounter(): number {
    return this.#dividerCounter;
  }

  public get reloadPending(): boolean {
    return this.#reloadDelayTCycles !== null;
  }

  public read(address: number): number {
    switch (address) {
      case TIMER_REGISTER.DIV:
        // HW-NOTE: DIV exposes bits 8-15 of the internal 16-bit system
        // counter. Pan Docs, "Timer and Divider Registers" / DIV:
        // https://gbdev.io/pandocs/Timer_and_Divider_Registers.html#ff04--div-divider-register
        return this.#dividerCounter >>> 8;
      case TIMER_REGISTER.TIMA:
        return this.#tima;
      case TIMER_REGISTER.TMA:
        return this.#tma;
      case TIMER_REGISTER.TAC:
        return TAC_UNUSED_BITS | this.#tac;
      default:
        throw new RangeError(`Address ${formatHex(address)} is not a timer register.`);
    }
  }

  public write(address: number, value: number): void {
    assertByte(value, "timer register value");

    switch (address) {
      case TIMER_REGISTER.DIV:
        this.writeDivider();
        return;
      case TIMER_REGISTER.TIMA:
        // HW-NOTE: Writing TIMA during the four-T-cycle overflow window
        // cancels the pending TMA reload and timer interrupt. Pan Docs,
        // "Timer Obscure Behaviour" / Timer overflow behavior:
        // https://gbdev.io/pandocs/Timer_Obscure_Behaviour.html#timer-overflow-behavior
        if (!this.#reloadJustOccurred) {
          this.#tima = value;
          this.#reloadDelayTCycles = null;
        }
        return;
      case TIMER_REGISTER.TMA:
        // HW-NOTE: A pending reload reads TMA when the reload occurs, so a
        // write in the delay window changes the value loaded into TIMA. Pan
        // Docs, "Timer Obscure Behaviour" / Timer overflow behavior.
        // HW-NOTE: The summary timer-register page currently says the old TMA
        // value is copied for a reload-cycle collision, while the detailed
        // circuit page says the new value is copied. We follow the detailed
        // behavior exercised by Mooneye's hardware-derived timer tests.
        this.#tma = value;
        if (this.#reloadJustOccurred) {
          this.#tima = value;
        }
        return;
      case TIMER_REGISTER.TAC:
        this.writeControl(value);
        return;
      default:
        throw new RangeError(`Address ${formatHex(address)} is not a timer register.`);
    }
  }

  public tickTCycles(tCycles = 1): void {
    assertCycleCount(tCycles, "T-cycle");

    for (let cycle = 0; cycle < tCycles; cycle += 1) {
      this.advanceTCycle();
    }
  }

  /** Hot-path single-cycle step used to interleave timer and APU edges. */
  public tickTCycle(): void {
    this.advanceTCycle();
  }

  public tickMCycles(mCycles = 1): void {
    assertCycleCount(mCycles, "M-cycle");
    if (mCycles > Number.MAX_SAFE_INTEGER / 4) {
      throw new RangeError("M-cycle count is too large to convert to T-cycles safely.");
    }
    this.tickTCycles(mCycles * 4);
  }

  /** Resets the complete system counter without advancing emulated time. */
  public resetSystemCounter(): void {
    const previousSignal = this.timerInputSignal();
    const previousApuSignal = this.apuInputSignal();
    this.#dividerCounter = 0;

    // HW-NOTE: DIV writes and entering STOP reset the complete system
    // counter. The timer observes the counter through a falling-edge detector,
    // so resetting a selected high bit can increment TIMA. Pan Docs, "Timer
    // Obscure Behaviour - System counter" and "DIV write".
    // https://gbdev.io/pandocs/Timer_Obscure_Behaviour.html
    this.detectFallingEdge(previousSignal, this.timerInputSignal());
    this.detectApuFallingEdge(previousApuSignal, this.apuInputSignal());
  }

  private writeDivider(): void {
    this.resetSystemCounter();
  }

  private writeControl(value: number): void {
    const previousSignal = this.timerInputSignal();
    this.#tac = value & TAC_MASK;

    // HW-NOTE: Changing TAC participates in the same falling-edge detector
    // as the divider. Disabling the timer or selecting a low divider bit while
    // the old input is high can increment TIMA. Pan Docs, "Timer Obscure
    // Behaviour" / TAC write:
    // https://gbdev.io/pandocs/Timer_Obscure_Behaviour.html#tac-write
    this.detectFallingEdge(previousSignal, this.timerInputSignal());
  }

  private timerInputSignal(): boolean {
    if ((this.#tac & TIMER_ENABLE_MASK) === 0) {
      return false;
    }

    // HW-NOTE: TAC clock selection observes divider bits 9, 3, 5, and 7,
    // respectively; TIMA advances on their falling edge. Pan Docs, "Timer and
    // Divider Registers" / TAC and "Timer Obscure Behaviour" / Relation
    // between timer and divider register.
    const dividerBit = TIMER_DIVIDER_BITS[this.#tac & 0x03];
    if (dividerBit === undefined) {
      throw new Error("TAC clock selector escaped its two-bit range.");
    }
    return ((this.#dividerCounter >>> dividerBit) & 1) !== 0;
  }

  private apuInputSignal(): boolean {
    // HW-NOTE: DIV-APU clocks on the falling edge of visible DIV bit 4,
    // which is bit 12 of this 16-bit system counter. Pan Docs,
    // "Audio Details - DIV-APU".
    return ((this.#dividerCounter >>> APU_DIVIDER_BIT) & 1) !== 0;
  }

  private detectApuFallingEdge(previousSignal: boolean, currentSignal: boolean): void {
    if (previousSignal && !currentSignal) {
      this.#clockApuFrameSequencer?.();
    }
  }

  private advanceTCycle(): void {
    this.#reloadJustOccurred = false;
    this.advancePendingReload();

    const previousSignal = this.timerInputSignal();
    const previousApuSignal = this.apuInputSignal();
    this.#dividerCounter = (this.#dividerCounter + 1) & WORD_MASK;
    this.detectFallingEdge(previousSignal, this.timerInputSignal());
    this.detectApuFallingEdge(previousApuSignal, this.apuInputSignal());
  }

  private detectFallingEdge(previousSignal: boolean, currentSignal: boolean): void {
    if (previousSignal && !currentSignal) {
      this.incrementTima();
    }
  }

  private incrementTima(): void {
    if (this.#reloadDelayTCycles !== null) {
      return;
    }

    if (this.#tima === BYTE_MASK) {
      this.#tima = 0;
      this.#reloadDelayTCycles = RELOAD_DELAY_T_CYCLES;
      return;
    }

    this.#tima += 1;
  }

  private advancePendingReload(): void {
    if (this.#reloadDelayTCycles === null) {
      return;
    }

    this.#reloadDelayTCycles -= 1;
    if (this.#reloadDelayTCycles === 0) {
      this.#reloadDelayTCycles = null;
      this.#tima = this.#tma;
      // HW-NOTE: During the reload M-cycle, TIMA writes are overwritten and
      // TMA writes also update TIMA. Keeping this latch until the next T-cycle
      // lets an MMU bus write at the end of the cycle reproduce that behavior.
      // Pan Docs, "Timer Obscure Behaviour - Timer overflow behavior".
      this.#reloadJustOccurred = true;
      this.#requestInterrupt();
    }
  }
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > BYTE_MASK) {
    throw new RangeError(`${label} must be an integer from 0x00 through 0xFF; received ${String(value)}.`);
  }
}

function assertWord(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > WORD_MASK) {
    throw new RangeError(`${label} must be an integer from 0x0000 through 0xFFFF; received ${String(value)}.`);
  }
}

function assertCycleCount(value: number, unit: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${unit} count must be a non-negative safe integer; received ${String(value)}.`);
  }
}

function formatHex(value: number): string {
  if (!Number.isInteger(value)) {
    return String(value);
  }
  return `0x${value.toString(16).toUpperCase().padStart(4, "0")}`;
}
