import { AUDIO_RING_STATE, AUDIO_RING_STATE_LENGTH } from "./audio-ring";

const PROCESSOR_NAME = "game-boy-audio";
const FALLBACK_QUEUE_CAPACITY = 64;

interface FallbackBlock {
  readonly buffer: ArrayBuffer;
  readonly samples: Float32Array;
  readonly frames: number;
  readonly generation: number;
}

class GameBoyAudioProcessor extends AudioWorkletProcessor {
  #mode: "unconfigured" | "shared" | "message" = "unconfigured";
  #sharedState: Int32Array | null = null;
  #sharedSamples: Float32Array | null = null;
  #sharedMask = 0;
  #sharedEpoch = 0;
  #targetFrames = 0;
  #armed = false;
  readonly #queue = new Array<FallbackBlock | undefined>(FALLBACK_QUEUE_CAPACITY);
  #queueRead = 0;
  #queueWrite = 0;
  #queueLength = 0;
  #queuedFrames = 0;
  #currentBlock: FallbackBlock | null = null;
  #currentFrame = 0;
  #messageGeneration = 0;
  #messageConsumedFrames = 0;

  public constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    this.port.addEventListener("message", (event: MessageEvent<unknown>) => {
      this.handleMessage(event.data);
    });
    this.port.start();
  }

  public process(
    _inputs: readonly (readonly Float32Array[])[],
    outputs: readonly (readonly Float32Array[])[],
    _parameters: Readonly<Record<string, Float32Array>>,
  ): boolean {
    const output = outputs[0];
    const left = output?.[0];
    const right = output?.[1];
    if (left === undefined || right === undefined) {
      return true;
    }
    if (left.length !== right.length) {
      left.fill(0);
      right.fill(0);
      return true;
    }
    if (this.#mode === "shared") {
      this.renderShared(left, right);
    } else if (this.#mode === "message") {
      this.renderMessages(left, right);
    } else {
      left.fill(0);
      right.fill(0);
    }
    return true;
  }

  private handleMessage(message: unknown): void {
    if (!isRecord(message) || typeof message.type !== "string") {
      return;
    }
    if (message.type === "configure-shared") {
      this.configureShared(message);
      return;
    }
    if (message.type === "configure-message") {
      const targetFrames = readPositiveInteger(message.targetFrames);
      const generation = readNonNegativeInteger(message.generation);
      if (targetFrames === null || generation === null) {
        return;
      }
      this.recycleFallbackQueue();
      this.#mode = "message";
      this.#targetFrames = targetFrames;
      this.#armed = false;
      this.#messageGeneration = generation;
      this.#messageConsumedFrames = 0;
      return;
    }
    if (message.type === "block") {
      this.enqueueFallbackBlock(message);
      return;
    }
    if (message.type === "reset") {
      this.#armed = false;
      if (this.#mode === "message") {
        const generation = readNonNegativeInteger(message.generation);
        if (generation === null) {
          return;
        }
        this.recycleFallbackQueue();
        this.#messageGeneration = generation;
        this.#messageConsumedFrames = 0;
      }
    }
  }

  private configureShared(message: Readonly<Record<string, unknown>>): void {
    const capacityFrames = readPositiveInteger(message.capacityFrames);
    const targetFrames = readPositiveInteger(message.targetFrames);
    const stateBuffer = message.stateBuffer;
    const sampleBuffer = message.sampleBuffer;
    if (
      capacityFrames === null ||
      targetFrames === null ||
      targetFrames > capacityFrames ||
      (capacityFrames & (capacityFrames - 1)) !== 0 ||
      !(stateBuffer instanceof SharedArrayBuffer) ||
      !(sampleBuffer instanceof SharedArrayBuffer)
    ) {
      return;
    }
    const state = new Int32Array(stateBuffer);
    const samples = new Float32Array(sampleBuffer);
    if (state.length !== AUDIO_RING_STATE_LENGTH || samples.length !== capacityFrames * 2) {
      return;
    }
    this.recycleFallbackQueue();
    this.#sharedState = state;
    this.#sharedSamples = samples;
    this.#sharedMask = capacityFrames - 1;
    this.#sharedEpoch = Atomics.load(state, AUDIO_RING_STATE.EPOCH);
    this.#targetFrames = targetFrames;
    this.#armed = false;
    this.#mode = "shared";
  }

  private enqueueFallbackBlock(message: Readonly<Record<string, unknown>>): void {
    if (this.#mode !== "message") {
      return;
    }
    const buffer = message.buffer;
    const frames = readPositiveInteger(message.frames);
    const generation = readNonNegativeInteger(message.generation);
    if (
      !(buffer instanceof ArrayBuffer) ||
      frames === null ||
      generation === null ||
      buffer.byteLength !== frames * 8
    ) {
      return;
    }
    if (generation !== this.#messageGeneration) {
      this.port.postMessage({ type: "recycle", buffer, generation }, [buffer]);
      return;
    }
    if (this.#queueLength >= FALLBACK_QUEUE_CAPACITY) {
      this.#messageConsumedFrames += frames;
      this.port.postMessage({ type: "recycle", buffer, generation }, [buffer]);
      this.postMessageStatus();
      return;
    }
    const block: FallbackBlock = {
      buffer,
      samples: new Float32Array(buffer),
      frames,
      generation,
    };
    this.#queue[this.#queueWrite] = block;
    this.#queueWrite = (this.#queueWrite + 1) % FALLBACK_QUEUE_CAPACITY;
    this.#queueLength += 1;
    this.#queuedFrames += frames;
  }

  private renderShared(left: Float32Array, right: Float32Array): void {
    const state = this.#sharedState;
    const samples = this.#sharedSamples;
    if (state === null || samples === null) {
      left.fill(0);
      right.fill(0);
      return;
    }
    const epoch = Atomics.load(state, AUDIO_RING_STATE.EPOCH);
    if (epoch !== this.#sharedEpoch) {
      this.#sharedEpoch = epoch;
      this.#armed = false;
    }
    const read = Atomics.load(state, AUDIO_RING_STATE.READ_FRAME) >>> 0;
    const write = Atomics.load(state, AUDIO_RING_STATE.WRITE_FRAME) >>> 0;
    const fillFrames = (write - read) >>> 0;
    if (!this.#armed) {
      if (fillFrames < this.#targetFrames) {
        left.fill(0);
        right.fill(0);
        return;
      }
      this.#armed = true;
    }
    if (fillFrames < left.length) {
      Atomics.add(state, AUDIO_RING_STATE.UNDERRUNS, 1);
      this.#armed = false;
      left.fill(0);
      right.fill(0);
      return;
    }
    for (let output = 0; output < left.length; output += 1) {
      const frame = (read + output) & this.#sharedMask;
      left[output] = samples[frame * 2] ?? 0;
      right[output] = samples[frame * 2 + 1] ?? 0;
    }
    const finalEpoch = Atomics.load(state, AUDIO_RING_STATE.EPOCH);
    if (finalEpoch === epoch) {
      Atomics.store(state, AUDIO_RING_STATE.READ_FRAME, (read + left.length) | 0);
    } else {
      this.#sharedEpoch = finalEpoch;
      this.#armed = false;
    }
  }

  private renderMessages(left: Float32Array, right: Float32Array): void {
    if (!this.#armed) {
      if (this.#queuedFrames < this.#targetFrames) {
        left.fill(0);
        right.fill(0);
        return;
      }
      this.#armed = true;
    }
    if (this.#queuedFrames < left.length) {
      this.#armed = false;
      left.fill(0);
      right.fill(0);
      this.port.postMessage({ type: "underrun", generation: this.#messageGeneration });
      return;
    }

    for (let output = 0; output < left.length; output += 1) {
      const block = this.currentFallbackBlock();
      if (block === null) {
        this.#armed = false;
        left.fill(0, output);
        right.fill(0, output);
        this.port.postMessage({ type: "underrun", generation: this.#messageGeneration });
        return;
      }
      const source = this.#currentFrame * 2;
      left[output] = block.samples[source] ?? 0;
      right[output] = block.samples[source + 1] ?? 0;
      this.#currentFrame += 1;
      this.#queuedFrames -= 1;
      this.#messageConsumedFrames += 1;
      if (this.#currentFrame === block.frames) {
        this.recycleCurrentBlock();
      }
    }
    this.postMessageStatus();
  }

  private currentFallbackBlock(): FallbackBlock | null {
    if (this.#currentBlock !== null) {
      return this.#currentBlock;
    }
    if (this.#queueLength === 0) {
      return null;
    }
    const block = this.#queue[this.#queueRead];
    this.#queue[this.#queueRead] = undefined;
    this.#queueRead = (this.#queueRead + 1) % FALLBACK_QUEUE_CAPACITY;
    this.#queueLength -= 1;
    if (block === undefined) {
      return null;
    }
    this.#currentBlock = block;
    this.#currentFrame = 0;
    return block;
  }

  private recycleCurrentBlock(): void {
    const block = this.#currentBlock;
    if (block === null) {
      return;
    }
    this.#currentBlock = null;
    this.#currentFrame = 0;
    this.port.postMessage(
      { type: "recycle", buffer: block.buffer, generation: block.generation },
      [block.buffer],
    );
  }

  private recycleFallbackQueue(): void {
    const current = this.#currentBlock;
    if (current !== null) {
      this.port.postMessage(
        { type: "recycle", buffer: current.buffer, generation: current.generation },
        [current.buffer],
      );
    }
    this.#currentBlock = null;
    this.#currentFrame = 0;
    while (this.#queueLength > 0) {
      const block = this.#queue[this.#queueRead];
      this.#queue[this.#queueRead] = undefined;
      this.#queueRead = (this.#queueRead + 1) % FALLBACK_QUEUE_CAPACITY;
      this.#queueLength -= 1;
      if (block !== undefined) {
        this.port.postMessage(
          { type: "recycle", buffer: block.buffer, generation: block.generation },
          [block.buffer],
        );
      }
    }
    this.#queueRead = 0;
    this.#queueWrite = 0;
    this.#queuedFrames = 0;
  }

  private postMessageStatus(): void {
    this.port.postMessage({
      type: "status",
      generation: this.#messageGeneration,
      consumedFrames: this.#messageConsumedFrames,
    });
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

function readPositiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function readNonNegativeInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

registerProcessor(PROCESSOR_NAME, GameBoyAudioProcessor);
