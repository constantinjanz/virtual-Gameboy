export const AUDIO_RING_STATE = {
  READ_FRAME: 0,
  WRITE_FRAME: 1,
  UNDERRUNS: 2,
  OVERFLOWS: 3,
  EPOCH: 4,
} as const;

export const AUDIO_RING_STATE_LENGTH = 5;

export interface SharedAudioRingBuffers {
  readonly capacityFrames: number;
  readonly stateBuffer: SharedArrayBuffer;
  readonly sampleBuffer: SharedArrayBuffer;
}

export function createSharedAudioRing(capacityFrames: number): SharedAudioRingBuffers {
  assertPowerOfTwo(capacityFrames);
  return {
    capacityFrames,
    stateBuffer: new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * AUDIO_RING_STATE_LENGTH),
    sampleBuffer: new SharedArrayBuffer(
      Float32Array.BYTES_PER_ELEMENT * capacityFrames * 2,
    ),
  };
}

export class SharedAudioRingProducer {
  readonly #capacityFrames: number;
  readonly #mask: number;
  readonly #state: Int32Array;
  readonly #samples: Float32Array;

  public constructor(buffers: SharedAudioRingBuffers) {
    assertPowerOfTwo(buffers.capacityFrames);
    this.#capacityFrames = buffers.capacityFrames;
    this.#mask = buffers.capacityFrames - 1;
    this.#state = new Int32Array(buffers.stateBuffer);
    this.#samples = new Float32Array(buffers.sampleBuffer);
    if (this.#state.length !== AUDIO_RING_STATE_LENGTH) {
      throw new RangeError("Shared audio ring state buffer has an invalid length.");
    }
    if (this.#samples.length !== buffers.capacityFrames * 2) {
      throw new RangeError("Shared audio ring sample buffer has an invalid length.");
    }
  }

  public get fillFrames(): number {
    const read = Atomics.load(this.#state, AUDIO_RING_STATE.READ_FRAME) >>> 0;
    const write = Atomics.load(this.#state, AUDIO_RING_STATE.WRITE_FRAME) >>> 0;
    return (write - read) >>> 0;
  }

  public get underruns(): number {
    return Atomics.load(this.#state, AUDIO_RING_STATE.UNDERRUNS) >>> 0;
  }

  public get overflows(): number {
    return Atomics.load(this.#state, AUDIO_RING_STATE.OVERFLOWS) >>> 0;
  }

  public write(left: number, right: number): boolean {
    const read = Atomics.load(this.#state, AUDIO_RING_STATE.READ_FRAME) >>> 0;
    const write = Atomics.load(this.#state, AUDIO_RING_STATE.WRITE_FRAME) >>> 0;
    if (((write - read) >>> 0) >= this.#capacityFrames) {
      Atomics.add(this.#state, AUDIO_RING_STATE.OVERFLOWS, 1);
      return false;
    }
    const frame = write & this.#mask;
    const offset = frame * 2;
    this.#samples[offset] = left;
    this.#samples[offset + 1] = right;
    Atomics.store(this.#state, AUDIO_RING_STATE.WRITE_FRAME, (write + 1) | 0);
    return true;
  }

  public reset(): void {
    const read = Atomics.load(this.#state, AUDIO_RING_STATE.READ_FRAME);
    // The producer remains the only WRITE_FRAME owner. Publishing an epoch
    // lets an in-flight consumer avoid restoring an old read position.
    Atomics.store(this.#state, AUDIO_RING_STATE.WRITE_FRAME, read);
    Atomics.add(this.#state, AUDIO_RING_STATE.EPOCH, 1);
  }
}

/** Test/diagnostic consumer using the same shared counter contract as the worklet. */
export class SharedAudioRingConsumer {
  readonly #mask: number;
  readonly #state: Int32Array;
  readonly #samples: Float32Array;

  public constructor(buffers: SharedAudioRingBuffers) {
    assertPowerOfTwo(buffers.capacityFrames);
    this.#mask = buffers.capacityFrames - 1;
    this.#state = new Int32Array(buffers.stateBuffer);
    this.#samples = new Float32Array(buffers.sampleBuffer);
  }

  public read(target: Float32Array, frameCount: number): boolean {
    if (!Number.isSafeInteger(frameCount) || frameCount < 0 || target.length < frameCount * 2) {
      throw new RangeError("Audio ring read target or frame count is invalid.");
    }
    const read = Atomics.load(this.#state, AUDIO_RING_STATE.READ_FRAME) >>> 0;
    const write = Atomics.load(this.#state, AUDIO_RING_STATE.WRITE_FRAME) >>> 0;
    if (((write - read) >>> 0) < frameCount) {
      Atomics.add(this.#state, AUDIO_RING_STATE.UNDERRUNS, 1);
      return false;
    }
    for (let output = 0; output < frameCount; output += 1) {
      const sourceFrame = (read + output) & this.#mask;
      target[output * 2] = this.#samples[sourceFrame * 2] ?? 0;
      target[output * 2 + 1] = this.#samples[sourceFrame * 2 + 1] ?? 0;
    }
    Atomics.store(this.#state, AUDIO_RING_STATE.READ_FRAME, (read + frameCount) | 0);
    return true;
  }
}

function assertPowerOfTwo(value: number): void {
  if (!Number.isSafeInteger(value) || value < 2 || (value & (value - 1)) !== 0) {
    throw new RangeError(`Audio ring capacity must be a power of two of at least 2; received ${String(value)}.`);
  }
}
