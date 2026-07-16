import type { AudioSampleCallback } from "../core/apu";
import { AudioRateController } from "./audio-control";
import { AudioResampler } from "./audio-resampler";
import {
  createSharedAudioRing,
  SharedAudioRingProducer,
} from "./audio-ring";
import audioWorkletUrl from "./audio-worklet.ts?worker&url";

const PROCESSOR_NAME = "game-boy-audio";
const SHARED_CAPACITY_FRAMES = 16_384;
const SHARED_TARGET_FRAMES = 4_096;
const FALLBACK_BLOCK_FRAMES = 512;
const FALLBACK_BLOCK_COUNT = 32;
const FALLBACK_TARGET_FRAMES = 2_048;
const AUDIO_START_TIMEOUT_MS = 5_000;

export type AudioTransportMode = "disabled" | "shared" | "message";

export interface BrowserAudioOptions {
  readonly forceMessageTransport?: boolean;
}

export class BrowserAudio {
  readonly #forceMessageTransport: boolean;
  readonly #rateController = new AudioRateController();
  #context: AudioContext | null = null;
  #node: AudioWorkletNode | null = null;
  #resampler: AudioResampler | null = null;
  #sharedProducer: SharedAudioRingProducer | null = null;
  #mode: AudioTransportMode = "disabled";
  #enabling: Promise<void> | null = null;
  #fallbackFreeBuffers: ArrayBuffer[] = [];
  #fallbackWriteBuffer: ArrayBuffer | null = null;
  #fallbackWriteSamples: Float32Array | null = null;
  #fallbackWriteFrame = 0;
  #fallbackGeneration = 0;
  #fallbackProducedFrames = 0;
  #fallbackConsumedFrames = 0;
  #fallbackUnderruns = 0;
  #fallbackRecycledBuffers = 0;
  #processorFailed = false;
  #desiredRunning = true;
  #lifecycleOperation: Promise<void> = Promise.resolve();

  public constructor(options: BrowserAudioOptions = {}) {
    this.#forceMessageTransport = options.forceMessageTransport ?? false;
  }

  public readonly onNativeSample: AudioSampleCallback = (left, right) => {
    this.#resampler?.push(left, right);
  };

  public get enabled(): boolean {
    return this.#context !== null && this.#node !== null && !this.#processorFailed;
  }

  public get mode(): AudioTransportMode {
    return this.#mode;
  }

  public get fillFrames(): number {
    return this.#sharedProducer?.fillFrames ?? Math.max(
      0,
      this.#fallbackProducedFrames - this.#fallbackConsumedFrames,
    );
  }

  public get underruns(): number {
    return this.#sharedProducer?.underruns ?? this.#fallbackUnderruns;
  }

  public get failed(): boolean {
    return this.#processorFailed;
  }

  public get contextState(): AudioContextState | "unavailable" {
    return this.#context?.state ?? "unavailable";
  }

  public get recycledBuffers(): number {
    return this.#fallbackRecycledBuffers;
  }

  public enable(): Promise<void> {
    if (this.#enabling !== null) {
      return this.#enabling;
    }
    if (this.enabled) {
      return this.setDesiredRunning(true);
    }

    // AudioContext creation and resume happen before the first await so this
    // remains inside the click gesture required by browser autoplay policies.
    const context = new AudioContext({ latencyHint: "interactive" });
    this.#context = context;
    this.#processorFailed = false;
    this.#desiredRunning = true;
    const resumePromise = context.resume();
    this.#enabling = this.finishEnable(context, resumePromise).finally(() => {
      this.#enabling = null;
    });
    return this.#enabling;
  }

  public speedMultiplier(elapsedMilliseconds: number): number {
    const context = this.#context;
    const ready =
      context !== null &&
      context.state === "running" &&
      this.#mode !== "disabled" &&
      this.fillFrames > 0;
    const target = this.#mode === "shared" ? SHARED_TARGET_FRAMES : FALLBACK_TARGET_FRAMES;
    return this.#rateController.update(
      this.fillFrames,
      target,
      elapsedMilliseconds,
      ready,
    );
  }

  public reset(): void {
    this.#resampler?.reset();
    this.#rateController.reset();
    this.#sharedProducer?.reset();
    this.resetFallbackProducer();
    this.#fallbackGeneration += 1;
    this.#fallbackProducedFrames = 0;
    this.#fallbackConsumedFrames = 0;
    this.#node?.port.postMessage({
      type: "reset",
      generation: this.#fallbackGeneration,
    });
  }

  public suspend(): Promise<void> {
    this.reset();
    return this.setDesiredRunning(false);
  }

  public resume(): Promise<void> {
    return this.setDesiredRunning(true);
  }

  private async finishEnable(context: AudioContext, resumePromise: Promise<void>): Promise<void> {
    try {
      await Promise.all([
        withTimeout(
          resumePromise,
          "The browser did not resume its AudioContext after the sound gesture.",
        ),
        withTimeout(
          context.audioWorklet.addModule(audioWorkletUrl),
          "The browser did not load the AudioWorklet module.",
        ),
      ]);
      if (this.#context !== context) {
        return;
      }
      const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
      });
      node.addEventListener("processorerror", () => {
        this.handleProcessorError(context, node);
      });
      node.connect(context.destination);
      node.port.addEventListener("message", (event: MessageEvent<unknown>) => {
        this.handleWorkletMessage(event.data);
      });
      node.port.start();
      this.#node = node;
      this.#resampler = new AudioResampler(context.sampleRate, (left, right) => {
        this.enqueueOutputSample(left, right);
      });
      this.configureTransport(node);
      await this.setDesiredRunning(this.#desiredRunning);
    } catch (error: unknown) {
      this.#context = null;
      this.#node = null;
      this.#resampler = null;
      this.#mode = "disabled";
      await context.close();
      throw error;
    }
  }

  private configureTransport(node: AudioWorkletNode): void {
    if (
      !this.#forceMessageTransport &&
      crossOriginIsolated &&
      typeof SharedArrayBuffer === "function"
    ) {
      try {
        const buffers = createSharedAudioRing(SHARED_CAPACITY_FRAMES);
        this.#sharedProducer = new SharedAudioRingProducer(buffers);
        this.#mode = "shared";
        node.port.postMessage({
          type: "configure-shared",
          stateBuffer: buffers.stateBuffer,
          sampleBuffer: buffers.sampleBuffer,
          capacityFrames: buffers.capacityFrames,
          targetFrames: SHARED_TARGET_FRAMES,
        });
        return;
      } catch {
        this.#sharedProducer = null;
      }
    }

    this.#mode = "message";
    this.#fallbackFreeBuffers = [];
    for (let block = 0; block < FALLBACK_BLOCK_COUNT; block += 1) {
      this.#fallbackFreeBuffers.push(new ArrayBuffer(FALLBACK_BLOCK_FRAMES * 2 * 4));
    }
    node.port.postMessage({
      type: "configure-message",
      targetFrames: FALLBACK_TARGET_FRAMES,
      generation: this.#fallbackGeneration,
    });
  }

  private enqueueOutputSample(left: number, right: number): void {
    if (this.#mode === "shared") {
      this.#sharedProducer?.write(left, right);
      return;
    }
    if (this.#mode !== "message") {
      return;
    }
    if (this.#fallbackWriteSamples === null) {
      const buffer = this.#fallbackFreeBuffers.pop();
      if (buffer === undefined) {
        return;
      }
      this.#fallbackWriteBuffer = buffer;
      this.#fallbackWriteSamples = new Float32Array(buffer);
      this.#fallbackWriteFrame = 0;
    }
    const samples = this.#fallbackWriteSamples;
    if (samples === null) {
      return;
    }
    const offset = this.#fallbackWriteFrame * 2;
    samples[offset] = left;
    samples[offset + 1] = right;
    this.#fallbackWriteFrame += 1;
    if (this.#fallbackWriteFrame === FALLBACK_BLOCK_FRAMES) {
      const buffer = this.#fallbackWriteBuffer;
      if (buffer === null) {
        throw new Error("Fallback audio block lost its backing buffer.");
      }
      this.#fallbackProducedFrames += FALLBACK_BLOCK_FRAMES;
      this.#node?.port.postMessage(
        {
          type: "block",
          buffer,
          frames: FALLBACK_BLOCK_FRAMES,
          generation: this.#fallbackGeneration,
        },
        [buffer],
      );
      this.#fallbackWriteBuffer = null;
      this.#fallbackWriteSamples = null;
      this.#fallbackWriteFrame = 0;
    }
  }

  private handleWorkletMessage(message: unknown): void {
    if (!isRecord(message) || typeof message.type !== "string") {
      return;
    }
    if (message.type === "underrun") {
      if (message.generation === this.#fallbackGeneration) {
        this.#fallbackUnderruns += 1;
      }
      return;
    }
    if (message.type === "status") {
      if (
        message.generation === this.#fallbackGeneration &&
        typeof message.consumedFrames === "number" &&
        Number.isSafeInteger(message.consumedFrames) &&
        message.consumedFrames >= 0
      ) {
        this.#fallbackConsumedFrames = Math.max(
          this.#fallbackConsumedFrames,
          message.consumedFrames,
        );
      }
      return;
    }
    if (message.type !== "recycle") {
      return;
    }
    const buffer = message.buffer;
    if (!(buffer instanceof ArrayBuffer)) {
      return;
    }
    if (buffer.byteLength === FALLBACK_BLOCK_FRAMES * 2 * 4) {
      this.#fallbackFreeBuffers.push(buffer);
      this.#fallbackRecycledBuffers += 1;
    }
  }

  private resetFallbackProducer(): void {
    if (this.#fallbackWriteBuffer !== null) {
      this.#fallbackFreeBuffers.push(this.#fallbackWriteBuffer);
    }
    this.#fallbackWriteBuffer = null;
    this.#fallbackWriteSamples = null;
    this.#fallbackWriteFrame = 0;
  }

  private setDesiredRunning(running: boolean): Promise<void> {
    this.#desiredRunning = running;
    const operation = this.#lifecycleOperation.catch(() => undefined).then(async () => {
      const context = this.#context;
      if (context === null || context.state === "closed") {
        return;
      }
      let requestedState: boolean;
      do {
        requestedState = this.#desiredRunning;
        if (requestedState && context.state === "suspended") {
          await context.resume();
        } else if (!requestedState && context.state === "running") {
          await context.suspend();
        }
      } while (
        this.#context === context &&
        requestedState !== this.#desiredRunning
      );
    });
    this.#lifecycleOperation = operation;
    return operation;
  }

  private handleProcessorError(context: AudioContext, node: AudioWorkletNode): void {
    if (this.#context !== context || this.#node !== node) {
      return;
    }
    this.#processorFailed = true;
    this.#mode = "disabled";
    this.#node = null;
    this.#context = null;
    this.#resampler = null;
    this.#sharedProducer = null;
    this.#rateController.reset();
    node.disconnect();
    void context.close().catch(() => undefined);
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

function withTimeout<T>(operation: Promise<T>, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error(message));
    }, AUDIO_START_TIMEOUT_MS);
    operation.then(
      (value) => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}
