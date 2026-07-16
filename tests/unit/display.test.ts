import { describe, expect, it } from "vitest";

import {
  DISPLAY_PALETTES,
  nextDisplayPalette,
  paintPaletteIndices,
} from "../../src/web/display";
import {
  accumulateEmulationTime,
  EmulationTelemetry,
  maximumCatchUpFrames,
  nextEmulationSpeed,
} from "../../src/web/emulation-state";

describe("display palettes", () => {
  it("cycles between classic green and grayscale", () => {
    expect(nextDisplayPalette("classic")).toBe("grayscale");
    expect(nextDisplayPalette("grayscale")).toBe("classic");
  });

  it("renders all four palette indices into a caller-owned RGBA buffer", () => {
    const rgba = new Uint8ClampedArray(16);
    paintPaletteIndices(new Uint8Array([0, 1, 2, 3]), rgba, DISPLAY_PALETTES.grayscale);
    expect(Array.from(rgba)).toEqual([
      255, 255, 255, 255,
      170, 170, 170, 255,
      85, 85, 85, 255,
      0, 0, 0, 255,
    ]);
  });

  it("rejects malformed targets and palette indices", () => {
    expect(() =>
      paintPaletteIndices(new Uint8Array([0]), new Uint8ClampedArray(3), DISPLAY_PALETTES.classic),
    ).toThrow(RangeError);
    expect(() =>
      paintPaletteIndices(new Uint8Array([4]), new Uint8ClampedArray(4), DISPLAY_PALETTES.classic),
    ).toThrow(RangeError);
  });
});

describe("host emulation scheduler", () => {
  it("cycles speeds and scales the bounded catch-up budget", () => {
    expect(nextEmulationSpeed(1)).toBe(2);
    expect(nextEmulationSpeed(2)).toBe(4);
    expect(nextEmulationSpeed(4)).toBe(1);
    expect(maximumCatchUpFrames(1)).toBe(4);
    expect(maximumCatchUpFrames(2)).toBe(4);
    expect(maximumCatchUpFrames(4)).toBe(8);
  });

  it("scales host time and discards stale debt beyond the speed budget", () => {
    expect(accumulateEmulationTime(0, 10, 1, 20)).toBe(10);
    expect(accumulateEmulationTime(0, 10, 2, 20)).toBe(20);
    expect(accumulateEmulationTime(0, 10, 4, 20)).toBe(40);
    expect(accumulateEmulationTime(70, 1000, 4, 20)).toBe(160);
  });

  it("rejects invalid scheduler inputs", () => {
    expect(() => accumulateEmulationTime(-1, 10, 1, 20)).toThrow(RangeError);
    expect(() => accumulateEmulationTime(0, Number.NaN, 1, 20)).toThrow(RangeError);
    expect(() => accumulateEmulationTime(0, 10, 1, 0)).toThrow(RangeError);
  });
});

describe("emulation telemetry", () => {
  it("reports emulated FPS and speed over bounded windows", () => {
    const telemetry = new EmulationTelemetry(1000 / 60);
    telemetry.reset(100, 5);
    expect(telemetry.update(400, 23)).toBeNull();
    const metrics = telemetry.update(600, 35);
    expect(metrics).not.toBeNull();
    expect(metrics?.framesPerSecond).toBeCloseTo(60);
    expect(metrics?.speedPercent).toBeCloseTo(100);
  });

  it("resets safely across timestamp and frame-counter discontinuities", () => {
    const telemetry = new EmulationTelemetry(1000 / 60);
    telemetry.reset(500, 20);
    expect(telemetry.update(400, 21)).toBeNull();
    expect(telemetry.update(1000, 10)).toBeNull();
  });
});
