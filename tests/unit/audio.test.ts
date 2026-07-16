import { describe, expect, it } from "vitest";

import { AudioRateController } from "../../src/web/audio-control";
import {
  AudioResampler,
  NATIVE_AUDIO_RATE,
} from "../../src/web/audio-resampler";
import {
  createSharedAudioRing,
  SharedAudioRingConsumer,
  SharedAudioRingProducer,
} from "../../src/web/audio-ring";

describe("AudioResampler", () => {
  it("emits exactly the output sample rate after one native-rate second", () => {
    // Every emitted frame is still checked, but comparing inline instead of
    // calling expect() per frame keeps the assertion framework out of a
    // million-iteration hot loop (~4s of overhead against ~0.1s of real work).
    const tolerance = 0.5e-6;
    let emitted = 0;
    let firstDeviation: { frame: number; left: number; right: number } | null =
      null;
    const resampler = new AudioResampler(48_000, (left, right) => {
      emitted += 1;
      if (
        firstDeviation === null &&
        (Math.abs(left - 0.25) >= tolerance || Math.abs(right + 0.5) >= tolerance)
      ) {
        firstDeviation = { frame: emitted, left, right };
      }
    });

    for (let sample = 0; sample < NATIVE_AUDIO_RATE; sample += 1) {
      resampler.push(0.25, -0.5);
    }

    expect(firstDeviation).toBeNull();
    expect(emitted).toBe(48_000);
  });

  it("box-filters every contributing native sample and resets partial state", () => {
    const frames: Array<readonly [number, number]> = [];
    const resampler = new AudioResampler(NATIVE_AUDIO_RATE / 4, (left, right) => {
      frames.push([left, right]);
    });

    resampler.push(1, -1);
    resampler.push(0.5, -0.5);
    resampler.reset();
    resampler.push(1, 0);
    resampler.push(0, 1);
    resampler.push(-1, 0);
    resampler.push(0, -1);

    expect(frames).toEqual([[0, 0]]);
  });

  it("rejects invalid output rates", () => {
    expect(() => new AudioResampler(0, () => undefined)).toThrow(RangeError);
  });
});

describe("shared audio ring", () => {
  it("preserves stereo ordering through full and wrapped states", () => {
    const buffers = createSharedAudioRing(4);
    const producer = new SharedAudioRingProducer(buffers);
    const consumer = new SharedAudioRingConsumer(buffers);

    expect(producer.write(1, -1)).toBe(true);
    expect(producer.write(2, -2)).toBe(true);
    expect(producer.write(3, -3)).toBe(true);
    expect(producer.write(4, -4)).toBe(true);
    expect(producer.write(5, -5)).toBe(false);
    expect(producer.overflows).toBe(1);

    const first = new Float32Array(4);
    expect(consumer.read(first, 2)).toBe(true);
    expect([...first]).toEqual([1, -1, 2, -2]);
    expect(producer.write(5, -5)).toBe(true);
    expect(producer.write(6, -6)).toBe(true);

    const wrapped = new Float32Array(8);
    expect(consumer.read(wrapped, 4)).toBe(true);
    expect([...wrapped]).toEqual([3, -3, 4, -4, 5, -5, 6, -6]);
    expect(producer.fillFrames).toBe(0);
  });

  it("counts underruns without consuming and supports producer reset", () => {
    const buffers = createSharedAudioRing(8);
    const producer = new SharedAudioRingProducer(buffers);
    const consumer = new SharedAudioRingConsumer(buffers);
    const target = new Float32Array(4);

    producer.write(0.25, -0.25);
    expect(consumer.read(target, 2)).toBe(false);
    expect(producer.underruns).toBe(1);
    expect(producer.fillFrames).toBe(1);
    producer.reset();
    expect(producer.fillFrames).toBe(0);
  });

  it("requires a power-of-two capacity", () => {
    expect(() => createSharedAudioRing(1)).toThrow(RangeError);
    expect(() => createSharedAudioRing(6)).toThrow(RangeError);
  });
});

describe("AudioRateController", () => {
  it("nudges toward target fill and remains inside the 0.5 percent bound", () => {
    const controller = new AudioRateController();
    expect(controller.update(0, 4_096, 500, true)).toBe(1.005);
    expect(controller.update(8_192, 4_096, 500, true)).toBe(0.995);
    expect(controller.update(4_096, 4_096, 500, true)).toBe(1);
  });

  it("returns to exact nominal speed while audio is not ready", () => {
    const controller = new AudioRateController();
    controller.update(0, 1_000, 250, true);
    expect(controller.speed).toBeGreaterThan(1);
    expect(controller.update(0, 1_000, 16, false)).toBe(1);
  });
});
