export type EmulationSpeed = 1 | 2 | 4;

export interface EmulationMetrics {
  readonly framesPerSecond: number;
  readonly speedPercent: number;
}

const MAXIMUM_HOST_ELAPSED_MS = 100;
const METRICS_WINDOW_MS = 500;

export function nextEmulationSpeed(current: EmulationSpeed): EmulationSpeed {
  switch (current) {
    case 1:
      return 2;
    case 2:
      return 4;
    case 4:
      return 1;
  }
}

export function maximumCatchUpFrames(speed: EmulationSpeed): number {
  return Math.max(4, speed * 2);
}

export function accumulateEmulationTime(
  currentDebtMs: number,
  elapsedHostMs: number,
  speed: EmulationSpeed,
  frameDurationMs: number,
): number {
  if (
    !Number.isFinite(currentDebtMs) ||
    currentDebtMs < 0 ||
    !Number.isFinite(elapsedHostMs) ||
    elapsedHostMs < 0 ||
    !Number.isFinite(frameDurationMs) ||
    frameDurationMs <= 0
  ) {
    throw new RangeError("Emulation scheduler inputs must be finite and non-negative.");
  }
  const elapsed = Math.min(elapsedHostMs, MAXIMUM_HOST_ELAPSED_MS);
  const maximumDebt = frameDurationMs * maximumCatchUpFrames(speed);
  return Math.min(currentDebtMs + elapsed * speed, maximumDebt);
}

export class EmulationTelemetry {
  readonly #frameDurationMs: number;
  #windowStartTimestamp: number | null = null;
  #windowStartFrame = 0;

  public constructor(frameDurationMs: number) {
    if (!Number.isFinite(frameDurationMs) || frameDurationMs <= 0) {
      throw new RangeError("Telemetry frame duration must be positive and finite.");
    }
    this.#frameDurationMs = frameDurationMs;
  }

  public reset(timestamp: number, frameCounter: number): void {
    assertMeasurement(timestamp, frameCounter);
    this.#windowStartTimestamp = timestamp;
    this.#windowStartFrame = frameCounter;
  }

  public update(timestamp: number, frameCounter: number): EmulationMetrics | null {
    assertMeasurement(timestamp, frameCounter);
    const startTimestamp = this.#windowStartTimestamp;
    if (
      startTimestamp === null ||
      timestamp < startTimestamp ||
      frameCounter < this.#windowStartFrame
    ) {
      this.reset(timestamp, frameCounter);
      return null;
    }
    const elapsed = timestamp - startTimestamp;
    if (elapsed < METRICS_WINDOW_MS) {
      return null;
    }
    const frames = frameCounter - this.#windowStartFrame;
    const framesPerSecond = frames * 1000 / elapsed;
    const speedPercent = frames * this.#frameDurationMs / elapsed * 100;
    this.reset(timestamp, frameCounter);
    return { framesPerSecond, speedPercent };
  }
}

function assertMeasurement(timestamp: number, frameCounter: number): void {
  if (
    !Number.isFinite(timestamp) ||
    timestamp < 0 ||
    !Number.isSafeInteger(frameCounter) ||
    frameCounter < 0
  ) {
    throw new RangeError("Telemetry measurements must be non-negative and finite.");
  }
}
