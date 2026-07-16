import { describe, expect, it } from "vitest";

import { Apu, APU_REGISTER } from "../../src/core/apu";
import { Timer, TIMER_REGISTER } from "../../src/core/timer";

function resetApu(apu: Apu): void {
  apu.write(APU_REGISTER.NR52, 0x00);
  apu.write(APU_REGISTER.NR52, 0x80);
}

describe("DMG APU registers and power", () => {
  it("can attach and detach the host sink without changing emulated state", () => {
    let samples = 0;
    const apu = new Apu();
    apu.setSampleCallback(() => {
      samples += 1;
    });
    apu.tickMachineCycle();
    apu.setSampleCallback(undefined);
    apu.tickMachineCycle();

    expect(samples).toBe(1);
    expect(apu.sampleCount).toBe(2);
  });

  it("exposes the documented post-boot register reads", () => {
    const apu = new Apu({ dividerCounter: 0xabcc });
    const expected = [
      [0xff10, 0x80],
      [0xff11, 0xbf],
      [0xff12, 0xf3],
      [0xff13, 0xff],
      [0xff14, 0xbf],
      [0xff15, 0xff],
      [0xff16, 0x3f],
      [0xff17, 0x00],
      [0xff18, 0xff],
      [0xff19, 0xbf],
      [0xff1a, 0x7f],
      [0xff1b, 0xff],
      [0xff1c, 0x9f],
      [0xff1d, 0xff],
      [0xff1e, 0xbf],
      [0xff1f, 0xff],
      [0xff20, 0xff],
      [0xff21, 0x00],
      [0xff22, 0x00],
      [0xff23, 0xbf],
      [0xff24, 0x77],
      [0xff25, 0xf3],
      [0xff26, 0xf1],
    ] as const;

    for (const [address, value] of expected) {
      expect(apu.read(address)).toBe(value);
    }
  });

  it("clears registers and channels on power-off while preserving wave RAM", () => {
    const apu = new Apu();
    apu.write(APU_REGISTER.WAVE_RAM_START, 0x42, false);
    apu.write(APU_REGISTER.NR52, 0x00);

    expect(apu.read(APU_REGISTER.NR52)).toBe(0x70);
    expect(apu.read(APU_REGISTER.NR10)).toBe(0x80);
    expect(apu.read(APU_REGISTER.NR11)).toBe(0x3f);
    expect(apu.read(APU_REGISTER.NR12)).toBe(0x00);
    expect(apu.read(APU_REGISTER.NR50)).toBe(0x00);
    expect(apu.read(APU_REGISTER.NR51)).toBe(0x00);
    expect(apu.read(APU_REGISTER.WAVE_RAM_START, false)).toBe(0x42);

    apu.write(APU_REGISTER.NR12, 0xf0);
    expect(apu.read(APU_REGISTER.NR12)).toBe(0x00);
    apu.write(APU_REGISTER.NR52, 0x8f);
    expect(apu.read(APU_REGISTER.NR52)).toBe(0xf0);
  });

  it("validates addresses and byte writes", () => {
    const apu = new Apu();
    expect(() => apu.read(0xff0f)).toThrow(RangeError);
    expect(() => apu.write(0xff27, 0)).toThrow(RangeError);
    expect(() => apu.write(APU_REGISTER.NR50, 0x100)).toThrow(RangeError);
  });
});

describe("DIV-APU frame sequencer", () => {
  it("clocks on internal divider bit 12 falling edges and DIV reset", () => {
    let edges = 0;
    const timer = new Timer({
      dividerCounter: 0x0fff,
      clockApuFrameSequencer: () => {
        edges += 1;
      },
    });

    timer.tickTCycles(1);
    expect(edges).toBe(0);
    timer.tickTCycles(4096);
    expect(edges).toBe(1);

    let resetEdges = 0;
    const highTimer = new Timer({
      dividerCounter: 0x1000,
      clockApuFrameSequencer: () => {
        resetEdges += 1;
      },
    });
    highTimer.write(TIMER_REGISTER.DIV, 0x99);
    expect(resetEdges).toBe(1);
    highTimer.write(TIMER_REGISTER.DIV, 0x99);
    expect(resetEdges).toBe(1);
  });

  it("resets sequencer phase when audio power is restored", () => {
    const apu = new Apu({ dividerCounter: 0x0000 });
    expect(apu.nextFrameStep).toBe(1);
    apu.write(APU_REGISTER.NR52, 0x00);
    apu.clockFrameSequencer(4);
    expect(apu.nextFrameStep).toBe(5);
    apu.write(APU_REGISTER.NR52, 0x80);
    expect(apu.nextFrameStep).toBe(0);
  });
});

describe("pulse channels", () => {
  it("triggers only with the DAC enabled and advances an exact period-$7FF duty step", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR11, 0xc0);
    apu.write(APU_REGISTER.NR13, 0xff);
    apu.write(APU_REGISTER.NR14, 0x87);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(0);

    apu.write(APU_REGISTER.NR12, 0xf0);
    apu.write(APU_REGISTER.NR14, 0x87);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(1);
    expect(apu.channelDigitalOutput(1)).toBe(0);
    apu.tickMachineCycle();
    expect(apu.channelDigitalOutput(1)).toBe(15);

    apu.write(APU_REGISTER.NR12, 0x07);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(0);
  });

  it("clocks envelope volume without disabling a zero-volume channel", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR21, 0xc0);
    apu.write(APU_REGISTER.NR22, 0x11);
    apu.write(APU_REGISTER.NR23, 0xff);
    apu.write(APU_REGISTER.NR24, 0x87);
    apu.tickMachineCycle();
    expect(apu.channelDigitalOutput(2)).toBe(1);

    apu.clockFrameSequencer(7);
    expect(apu.channelDigitalOutput(2)).toBe(0);
    expect(apu.read(APU_REGISTER.NR52) & 0x02).toBe(0x02);
    apu.clockFrameSequencer(7);
    expect(apu.read(APU_REGISTER.NR52) & 0x02).toBe(0x02);
  });

  it("expires length on the 256 Hz steps", () => {
    const apu = new Apu({ dividerCounter: 0xe000 });
    resetApu(apu);
    apu.write(APU_REGISTER.NR21, 0xff);
    apu.write(APU_REGISTER.NR22, 0xf0);
    apu.write(APU_REGISTER.NR24, 0xc0);
    expect(apu.read(APU_REGISTER.NR52) & 0x02).toBe(0x02);
    apu.clockFrameSequencer(0);
    expect(apu.read(APU_REGISTER.NR52) & 0x02).toBe(0);
  });

  it("performs CH1 trigger-time and second sweep overflow checks", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR10, 0x11);
    apu.write(APU_REGISTER.NR12, 0xf0);
    apu.write(APU_REGISTER.NR13, 0x00);
    apu.write(APU_REGISTER.NR14, 0x84);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(1);

    apu.clockFrameSequencer(2);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(0);
  });

  it("keeps the private sweep timer when pace changes from zero", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR10, 0x11);
    apu.write(APU_REGISTER.NR12, 0xf0);
    apu.write(APU_REGISTER.NR13, 0x00);
    apu.write(APU_REGISTER.NR14, 0x83);
    apu.clockFrameSequencer(2);

    apu.write(APU_REGISTER.NR10, 0x01);
    for (let clock = 0; clock < 4; clock += 1) {
      apu.clockFrameSequencer(2);
    }
    apu.write(APU_REGISTER.NR10, 0x11);
    for (let clock = 0; clock < 4; clock += 1) {
      apu.clockFrameSequencer(2);
    }
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(1);

    apu.clockFrameSequencer(2);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(0);
  });

  it("disables CH1 when subtraction is cleared after a negate calculation", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR10, 0x19);
    apu.write(APU_REGISTER.NR12, 0xf0);
    apu.write(APU_REGISTER.NR13, 0x00);
    apu.write(APU_REGISTER.NR14, 0x84);
    apu.clockFrameSequencer(2);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(1);
    apu.write(APU_REGISTER.NR10, 0x11);
    expect(apu.read(APU_REGISTER.NR52) & 0x01).toBe(0);
  });
});

describe("wave channel", () => {
  it("retains its old buffer on trigger and fetches sample index one first", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.WAVE_RAM_START, 0xab, false);
    apu.write(APU_REGISTER.NR30, 0x80);
    apu.write(APU_REGISTER.NR32, 0x20);
    apu.write(APU_REGISTER.NR33, 0xfe);
    apu.write(APU_REGISTER.NR34, 0x87);
    expect(apu.channelDigitalOutput(3)).toBe(0);

    apu.tickMachineCycle();
    apu.tickMachineCycle();
    apu.tickMachineCycle();
    expect(apu.channelDigitalOutput(3)).toBe(0x0b);
  });

  it("restricts active DMG wave RAM access to a fetch M-cycle and redirects it", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.WAVE_RAM_START, 0xab, false);
    apu.write(APU_REGISTER.NR30, 0x80);
    apu.write(APU_REGISTER.NR32, 0x20);
    apu.write(APU_REGISTER.NR33, 0xff);
    apu.write(APU_REGISTER.NR34, 0x87);
    expect(apu.read(APU_REGISTER.WAVE_RAM_END)).toBe(0xff);
    apu.write(APU_REGISTER.WAVE_RAM_END, 0x55);
    expect(apu.read(APU_REGISTER.WAVE_RAM_START, false)).toBe(0xab);

    apu.tickMachineCycle();
    apu.tickMachineCycle();
    expect(apu.read(APU_REGISTER.WAVE_RAM_END)).toBe(0xab);
    apu.write(APU_REGISTER.WAVE_RAM_END, 0x55);
    expect(apu.read(APU_REGISTER.WAVE_RAM_START, false)).toBe(0x55);
  });

  it("turns off immediately with its DAC and does not trigger while disabled", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR30, 0x80);
    apu.write(APU_REGISTER.NR34, 0x80);
    expect(apu.read(APU_REGISTER.NR52) & 0x04).toBe(0x04);
    apu.write(APU_REGISTER.NR30, 0x00);
    expect(apu.read(APU_REGISTER.NR52) & 0x04).toBe(0);
    apu.write(APU_REGISTER.NR34, 0x80);
    expect(apu.read(APU_REGISTER.NR52) & 0x04).toBe(0);
  });
});

describe("noise channel and mixer", () => {
  it("produces the documented 15-bit and 7-bit LFSR sequences", () => {
    const wide = new Apu();
    resetApu(wide);
    wide.write(APU_REGISTER.NR42, 0xf0);
    wide.write(APU_REGISTER.NR43, 0x00);
    wide.write(APU_REGISTER.NR44, 0x80);
    for (let tick = 0; tick < 29; tick += 1) {
      wide.tickMachineCycle();
    }
    expect(wide.channelDigitalOutput(4)).toBe(0);
    wide.tickMachineCycle();
    expect(wide.channelDigitalOutput(4)).toBe(15);

    const narrow = new Apu();
    resetApu(narrow);
    narrow.write(APU_REGISTER.NR42, 0xf0);
    narrow.write(APU_REGISTER.NR43, 0x08);
    narrow.write(APU_REGISTER.NR44, 0x80);
    for (let tick = 0; tick < 13; tick += 1) {
      narrow.tickMachineCycle();
    }
    expect(narrow.channelDigitalOutput(4)).toBe(0);
    narrow.tickMachineCycle();
    expect(narrow.channelDigitalOutput(4)).toBe(15);
  });

  it("does not clock the LFSR for shifts 14 and 15", () => {
    const apu = new Apu();
    resetApu(apu);
    apu.write(APU_REGISTER.NR42, 0xf0);
    apu.write(APU_REGISTER.NR43, 0xe0);
    apu.write(APU_REGISTER.NR44, 0x80);
    for (let cycle = 0; cycle < 100_000; cycle += 1) {
      apu.tickMachineCycle();
    }
    expect(apu.channelDigitalOutput(4)).toBe(0);
  });

  it("routes DAC output through NR51, NR50, and the deterministic DMG HPF", () => {
    const samples: Array<readonly [number, number]> = [];
    const apu = new Apu({ onSample: (left, right) => samples.push([left, right]) });
    resetApu(apu);
    apu.write(APU_REGISTER.NR12, 0x08);
    apu.write(APU_REGISTER.NR50, 0x70);
    apu.write(APU_REGISTER.NR51, 0x10);
    apu.tickMachineCycle();

    expect(samples).toHaveLength(1);
    expect(samples[0]?.[0]).toBeCloseTo(0.25, 12);
    expect(samples[0]?.[1]).toBe(0);
    apu.tickMachineCycle();
    expect(samples[1]?.[0]).toBeLessThan(0.25);

    apu.write(APU_REGISTER.NR12, 0x00);
    apu.tickMachineCycle();
    expect(samples[2]).toEqual([0, 0]);
  });

  it("emits exactly one stereo sample per M-cycle without wall-clock input", () => {
    let callbacks = 0;
    const apu = new Apu({ onSample: () => callbacks += 1 });
    for (let cycle = 0; cycle < 1000; cycle += 1) {
      apu.tickMachineCycle();
    }
    expect(callbacks).toBe(1000);
    expect(apu.sampleCount).toBe(1000);
  });
});
