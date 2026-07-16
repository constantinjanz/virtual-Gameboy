export const JOYPAD_BUTTON = {
  RIGHT: 0x01,
  LEFT: 0x02,
  UP: 0x04,
  DOWN: 0x08,
  A: 0x10,
  B: 0x20,
  SELECT: 0x40,
  START: 0x80,
} as const;

export type JoypadButton = (typeof JOYPAD_BUTTON)[keyof typeof JOYPAD_BUTTON];

export interface JoypadOptions {
  readonly requestInterrupt?: (() => void) | undefined;
}

const SELECT_MASK = 0x30;
const SELECT_ACTION = 0x20;
const SELECT_DIRECTION = 0x10;
const OUTPUT_MASK = 0x0f;
const UNUSED_BITS = 0xc0;
const ALL_BUTTONS_MASK = 0xff;

const noopInterruptRequest = (): void => undefined;

/** Pure DMG P1 matrix. Pressed-state bits use the JOYPAD_BUTTON masks. */
export class Joypad {
  readonly #requestInterrupt: () => void;
  #select = 0x00;
  #pressedButtons = 0x00;

  public constructor(options: JoypadOptions = {}) {
    this.#requestInterrupt = options.requestInterrupt ?? noopInterruptRequest;
  }

  public get pressedButtons(): number {
    return this.#pressedButtons;
  }

  public read(): number {
    return UNUSED_BITS | this.#select | this.readOutputLines();
  }

  public write(value: number): void {
    assertByte(value, "P1 write value");
    const previousOutput = this.readOutputLines();
    this.#select = value & SELECT_MASK;
    this.requestInterruptOnFallingEdge(previousOutput, this.readOutputLines());
  }

  public setButton(button: JoypadButton, pressed: boolean): boolean {
    assertButton(button);
    if (typeof pressed !== "boolean") {
      throw new TypeError(`Joypad pressed state must be boolean; received ${String(pressed)}.`);
    }
    const next = pressed ? this.#pressedButtons | button : this.#pressedButtons & ~button;
    return this.setPressedButtons(next);
  }

  public setPressedButtons(pressedButtons: number): boolean {
    assertByte(pressedButtons, "Joypad pressed-button mask");
    if (pressedButtons === this.#pressedButtons) {
      return false;
    }
    const previousOutput = this.readOutputLines();
    this.#pressedButtons = pressedButtons & ALL_BUTTONS_MASK;
    return this.requestInterruptOnFallingEdge(previousOutput, this.readOutputLines());
  }

  private readOutputLines(): number {
    let selectedPressed = 0;
    if ((this.#select & SELECT_DIRECTION) === 0) {
      selectedPressed |= this.#pressedButtons & OUTPUT_MASK;
    }
    if ((this.#select & SELECT_ACTION) === 0) {
      selectedPressed |= this.#pressedButtons >>> 4;
    }
    // HW-NOTE: P1's lower nibble and both select lines are active-low. When
    // both groups are selected, corresponding action/direction inputs are
    // wired onto the same four output lines. Pan Docs, "Joypad Input".
    return OUTPUT_MASK & ~selectedPressed;
  }

  private requestInterruptOnFallingEdge(previous: number, next: number): boolean {
    const fallingEdges = previous & ~next & OUTPUT_MASK;
    if (fallingEdges === 0) {
      return false;
    }
    // HW-NOTE: The joypad interrupt is requested on any selected P1 output
    // changing high-to-low. A selector write can therefore request it when a
    // held button becomes visible. Pan Docs, "Interrupt Sources - Joypad".
    this.#requestInterrupt();
    return true;
  }
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`${label} must be an integer byte; received ${String(value)}.`);
  }
}

function assertButton(button: number): asserts button is JoypadButton {
  if (!Number.isInteger(button) || button <= 0 || button > 0x80 || (button & (button - 1)) !== 0) {
    throw new RangeError(`Joypad button must be one JOYPAD_BUTTON mask; received ${String(button)}.`);
  }
}
