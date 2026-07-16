const MAXIMUM_RATE_ADJUSTMENT = 0.005;

export class AudioRateController {
  #speed = 1;

  public get speed(): number {
    return this.#speed;
  }

  public update(
    fillFrames: number,
    targetFrames: number,
    elapsedMilliseconds: number,
    ready: boolean,
  ): number {
    if (
      !Number.isFinite(fillFrames) ||
      !Number.isFinite(targetFrames) ||
      targetFrames <= 0 ||
      !Number.isFinite(elapsedMilliseconds) ||
      elapsedMilliseconds < 0
    ) {
      throw new RangeError("Audio rate-controller inputs must be finite and non-negative.");
    }
    if (!ready) {
      this.#speed = 1;
      return this.#speed;
    }
    const normalizedError = clamp((targetFrames - fillFrames) / targetFrames, -1, 1);
    const desired = 1 + normalizedError * MAXIMUM_RATE_ADJUSTMENT;
    const alpha = Math.min(1, elapsedMilliseconds / 500);
    this.#speed = clamp(
      this.#speed + (desired - this.#speed) * alpha,
      1 - MAXIMUM_RATE_ADJUSTMENT,
      1 + MAXIMUM_RATE_ADJUSTMENT,
    );
    return this.#speed;
  }

  public reset(): void {
    this.#speed = 1;
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
