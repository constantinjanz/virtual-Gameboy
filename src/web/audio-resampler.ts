export const NATIVE_AUDIO_RATE = 1_048_576;

export type ResampledFrameCallback = (left: number, right: number) => void;

/** Allocation-free box resampler with an exact integer phase accumulator. */
export class AudioResampler {
  readonly #outputRate: number;
  readonly #emit: ResampledFrameCallback;
  #phase = 0;
  #leftSum = 0;
  #rightSum = 0;

  public constructor(outputRate: number, emit: ResampledFrameCallback) {
    if (!Number.isSafeInteger(outputRate) || outputRate <= 0 || outputRate > NATIVE_AUDIO_RATE) {
      throw new RangeError(
        `Audio output rate must be a positive integer no greater than ${NATIVE_AUDIO_RATE.toString()}; received ${String(outputRate)}.`,
      );
    }
    this.#outputRate = outputRate;
    this.#emit = emit;
  }

  public push(left: number, right: number): void {
    let remainingWeight = this.#outputRate;
    while (remainingWeight > 0) {
      const capacity = NATIVE_AUDIO_RATE - this.#phase;
      const take = Math.min(remainingWeight, capacity);
      this.#leftSum += left * take;
      this.#rightSum += right * take;
      this.#phase += take;
      remainingWeight -= take;
      if (this.#phase === NATIVE_AUDIO_RATE) {
        this.#emit(
          this.#leftSum / NATIVE_AUDIO_RATE,
          this.#rightSum / NATIVE_AUDIO_RATE,
        );
        this.#phase = 0;
        this.#leftSum = 0;
        this.#rightSum = 0;
      }
    }
  }

  public reset(): void {
    this.#phase = 0;
    this.#leftSum = 0;
    this.#rightSum = 0;
  }
}
