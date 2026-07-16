import { describe, expect, it } from "vitest";

import { Joypad, JOYPAD_BUTTON } from "../../src/core/joypad";

describe("Joypad P1 matrix", () => {
  it("starts at the documented DMG hand-off value and ignores lower-nibble writes", () => {
    const joypad = new Joypad();

    expect(joypad.read()).toBe(0xcf);
    joypad.write(0x0a);

    expect(joypad.read()).toBe(0xcf);
  });

  it.each([
    [JOYPAD_BUTTON.RIGHT, 0x0e],
    [JOYPAD_BUTTON.LEFT, 0x0d],
    [JOYPAD_BUTTON.UP, 0x0b],
    [JOYPAD_BUTTON.DOWN, 0x07],
  ] as const)("maps direction button $%i onto its active-low output", (button, output) => {
    const joypad = new Joypad();
    joypad.write(0x20);

    joypad.setButton(button, true);

    expect(joypad.read()).toBe(0xe0 | output);
  });

  it.each([
    [JOYPAD_BUTTON.A, 0x0e],
    [JOYPAD_BUTTON.B, 0x0d],
    [JOYPAD_BUTTON.SELECT, 0x0b],
    [JOYPAD_BUTTON.START, 0x07],
  ] as const)("maps action button $%i onto its active-low output", (button, output) => {
    const joypad = new Joypad();
    joypad.write(0x10);

    joypad.setButton(button, true);

    expect(joypad.read()).toBe(0xd0 | output);
  });

  it("returns all released when neither group is selected", () => {
    const joypad = new Joypad();
    joypad.setPressedButtons(0xff);
    joypad.write(0x30);

    expect(joypad.read()).toBe(0xff);
  });

  it("combines corresponding action and direction buttons when both groups are selected", () => {
    const joypad = new Joypad();
    joypad.setPressedButtons(JOYPAD_BUTTON.RIGHT | JOYPAD_BUTTON.B | JOYPAD_BUTTON.START);

    expect(joypad.read()).toBe(0xc4);
  });
});

describe("Joypad interrupt edges", () => {
  it("requests once for a selected press, not for repeats or releases", () => {
    let requests = 0;
    const joypad = new Joypad({
      requestInterrupt: () => {
        requests += 1;
      },
    });
    joypad.write(0x20);

    expect(joypad.setButton(JOYPAD_BUTTON.RIGHT, true)).toBe(true);
    expect(joypad.setButton(JOYPAD_BUTTON.RIGHT, true)).toBe(false);
    expect(joypad.setButton(JOYPAD_BUTTON.RIGHT, false)).toBe(false);
    expect(requests).toBe(1);
  });

  it("does not request for a press in an unselected group", () => {
    let requests = 0;
    const joypad = new Joypad({
      requestInterrupt: () => {
        requests += 1;
      },
    });
    joypad.write(0x20);

    expect(joypad.setButton(JOYPAD_BUTTON.A, true)).toBe(false);
    expect(requests).toBe(0);
  });

  it("requests when a selector write exposes a held button", () => {
    let requests = 0;
    const joypad = new Joypad({
      requestInterrupt: () => {
        requests += 1;
      },
    });
    joypad.write(0x30);
    joypad.setButton(JOYPAD_BUTTON.A, true);

    joypad.write(0x10);
    expect(requests).toBe(1);
  });

  it("requests again when deselecting and reselecting a held group recreates the edge", () => {
    let requests = 0;
    const joypad = new Joypad({
      requestInterrupt: () => {
        requests += 1;
      },
    });
    joypad.write(0x30);
    joypad.setButton(JOYPAD_BUTTON.RIGHT, true);

    joypad.write(0x20);
    joypad.write(0x30);
    joypad.write(0x20);

    expect(requests).toBe(2);
  });

  it("does not request when another selected button already holds the same line low", () => {
    let requests = 0;
    const joypad = new Joypad({
      requestInterrupt: () => {
        requests += 1;
      },
    });
    joypad.setButton(JOYPAD_BUTTON.RIGHT, true);
    expect(requests).toBe(1);

    expect(joypad.setButton(JOYPAD_BUTTON.A, true)).toBe(false);
    expect(requests).toBe(1);
  });

  it("rejects invalid public state", () => {
    const joypad = new Joypad();

    expect(() => joypad.write(0x100)).toThrow(RangeError);
    expect(() => joypad.setPressedButtons(-1)).toThrow(RangeError);
    expect(() => joypad.setButton(0x03 as never, true)).toThrow(RangeError);
    expect(() => joypad.setButton(JOYPAD_BUTTON.A, 1 as never)).toThrow(TypeError);
  });
});
