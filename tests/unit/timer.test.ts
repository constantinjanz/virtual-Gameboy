import { describe, expect, it } from "vitest";

import { Timer, TIMER_REGISTER } from "../../src/core/timer";

describe("Timer", () => {
  it("starts deterministically and accepts an exact post-boot divider state", () => {
    const timer = new Timer({
      dividerCounter: 0xabcc,
      tima: 0x12,
      tma: 0x34,
      tac: 0x05,
    });

    expect(timer.dividerCounter).toBe(0xabcc);
    expect(timer.read(TIMER_REGISTER.DIV)).toBe(0xab);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x12);
    expect(timer.read(TIMER_REGISTER.TMA)).toBe(0x34);
    expect(timer.read(TIMER_REGISTER.TAC)).toBe(0xfd);
  });

  it("exposes the upper divider byte and wraps its 16-bit counter", () => {
    const timer = new Timer({ dividerCounter: 0x12ff });

    timer.tickTCycles();
    expect(timer.read(TIMER_REGISTER.DIV)).toBe(0x13);

    const wrappingTimer = new Timer({ dividerCounter: 0xffff });
    wrappingTimer.tickTCycles();
    expect(wrappingTimer.dividerCounter).toBe(0);
  });

  it.each([
    { selection: 0x00, periodTCycles: 1024 },
    { selection: 0x01, periodTCycles: 16 },
    { selection: 0x02, periodTCycles: 64 },
    { selection: 0x03, periodTCycles: 256 },
  ])(
    "increments TIMA on falling edges for TAC selection $selection",
    ({ selection, periodTCycles }) => {
      const timer = new Timer({ tac: 0x04 | selection });

      timer.tickTCycles(periodTCycles - 1);
      expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0);
      timer.tickTCycles();
      expect(timer.read(TIMER_REGISTER.TIMA)).toBe(1);
    },
  );

  it("does not increment TIMA while disabled", () => {
    const timer = new Timer({ tac: 0x01 });

    timer.tickTCycles(64);

    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0);
  });

  it("increments TIMA when a DIV write creates a falling edge", () => {
    const timer = new Timer({ dividerCounter: 0x0008, tac: 0x05, tima: 0x42 });

    timer.write(TIMER_REGISTER.DIV, 0xff);

    expect(timer.dividerCounter).toBe(0);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x43);
  });

  it("resets the system counter on STOP entry through the same falling-edge detector", () => {
    const timer = new Timer({ dividerCounter: 0x1208, tac: 0x05, tima: 0x42 });

    timer.resetSystemCounter();

    expect(timer.dividerCounter).toBe(0);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x43);
  });

  it("increments TIMA when a TAC write creates a falling edge", () => {
    const timer = new Timer({ dividerCounter: 0x0008, tac: 0x05, tima: 0x42 });

    timer.write(TIMER_REGISTER.TAC, 0x00);

    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x43);
    expect(timer.read(TIMER_REGISTER.TAC)).toBe(0xf8);
  });

  it("holds TIMA at zero for four T-cycles before reloading and requesting an interrupt", () => {
    let interruptRequests = 0;
    const timer = new Timer({
      dividerCounter: 0x000f,
      tima: 0xff,
      tma: 0xa7,
      tac: 0x05,
      requestInterrupt: () => {
        interruptRequests += 1;
      },
    });

    timer.tickTCycles();
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0);
    expect(timer.reloadPending).toBe(true);

    timer.tickTCycles(3);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0);
    expect(interruptRequests).toBe(0);

    timer.tickTCycles();
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0xa7);
    expect(timer.reloadPending).toBe(false);
    expect(interruptRequests).toBe(1);
  });

  it("cancels a pending reload when TIMA is written", () => {
    let interruptRequests = 0;
    const timer = new Timer({
      dividerCounter: 0x000f,
      tima: 0xff,
      tma: 0xa7,
      tac: 0x05,
      requestInterrupt: () => {
        interruptRequests += 1;
      },
    });

    timer.tickTCycles();
    timer.write(TIMER_REGISTER.TIMA, 0x55);
    timer.tickTCycles(4);

    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x55);
    expect(timer.reloadPending).toBe(false);
    expect(interruptRequests).toBe(0);
  });

  it("uses a TMA value written during the pending reload window", () => {
    const timer = new Timer({
      dividerCounter: 0x000f,
      tima: 0xff,
      tma: 0x11,
      tac: 0x05,
    });

    timer.tickTCycles();
    timer.write(TIMER_REGISTER.TMA, 0x77);
    timer.tickTCycles(4);

    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x77);
  });

  it("ignores TIMA writes and mirrors TMA writes during the reload cycle", () => {
    const timer = new Timer({
      dividerCounter: 0x000f,
      tima: 0xff,
      tma: 0x11,
      tac: 0x05,
    });

    timer.tickTCycles();
    timer.tickTCycles(4);
    timer.write(TIMER_REGISTER.TIMA, 0x55);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x11);
    timer.write(TIMER_REGISTER.TMA, 0x77);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x77);

    timer.tickTCycles();
    timer.write(TIMER_REGISTER.TIMA, 0x55);
    expect(timer.read(TIMER_REGISTER.TIMA)).toBe(0x55);
  });

  it("advances one M-cycle as exactly four T-cycles", () => {
    const timer = new Timer({ dividerCounter: 0x00fc });

    timer.tickMCycles();

    expect(timer.dividerCounter).toBe(0x0100);
    expect(timer.read(TIMER_REGISTER.DIV)).toBe(1);
  });

  it("rejects unsupported registers, invalid values, and invalid cycle counts", () => {
    const timer = new Timer();

    expect(() => timer.read(0xff03)).toThrow(RangeError);
    expect(() => timer.write(0xff08, 0)).toThrow(RangeError);
    expect(() => timer.write(TIMER_REGISTER.TIMA, 0x100)).toThrow(RangeError);
    expect(() => timer.tickTCycles(-1)).toThrow(RangeError);
    expect(() => timer.tickMCycles(0.5)).toThrow(RangeError);
    expect(() => new Timer({ dividerCounter: 0x10000 })).toThrow(RangeError);
  });
});
