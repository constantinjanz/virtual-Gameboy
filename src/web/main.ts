import {
  CartridgeError,
  createCartridge,
  parseCartridgeHeader,
} from "../core/cartridge";
import { GameBoy } from "../core/gameboy";
import { DOTS_PER_FRAME, PPU_HEIGHT, PPU_WIDTH } from "../core/ppu";
import type {
  CartridgeHeader,
  CartridgeSizeDescriptor,
} from "../core/types";
import { BrowserAudio } from "./audio";
import { attachKeyboardInput } from "./input";
import type { KeyboardInput } from "./input";
import { BatteryPersistence } from "./save-persistence";
import { IndexedDbBatterySaveStore } from "./saves";
import "./styles.css";

type StatusKind = "neutral" | "success" | "warning" | "error";

const HEADER_MINIMUM_BYTES = 0x150;
const MAXIMUM_ROM_BYTES = 8 * 1024 * 1024;
const DMG_CLOCK_HZ = 4_194_304;
const FRAME_DURATION_MS = 1000 / (DMG_CLOCK_HZ / DOTS_PER_FRAME);
const MAXIMUM_CATCH_UP_FRAMES = 4;
const BATTERY_FLUSH_INTERVAL_MS = 1_000;
const CLASSIC_DMG_PALETTE = [
  [224, 248, 208],
  [136, 192, 112],
  [52, 104, 86],
  [8, 24, 32],
] as const;

let latestInspectionId = 0;
let activeGameBoy: GameBoy | null = null;
let activeFileName: string | null = null;
let keyboardInput: KeyboardInput | null = null;
let animationFrameId: number | null = null;
let previousAnimationTimestamp: number | null = null;
let accumulatedFrameTimeMs = 0;
let previousBatteryFlushTimestamp = 0;
let inspectionQueue: Promise<void> = Promise.resolve();

const batteryPersistence = new BatteryPersistence(new IndexedDbBatterySaveStore(indexedDB));
const browserAudio = new BrowserAudio();

const app = document.querySelector<HTMLElement>("#app");
if (app === null) {
  throw new Error("Application root #app was not found.");
}

app.innerHTML = `
  <section class="shell">
    <p class="eyebrow">Milestone 7 - Four-channel DMG audio</p>
    <h1>Virtual Game Boy</h1>
    <p class="intro">
      Drop a Game Boy ROM to run it entirely in this browser. The file never
      leaves your device.
    </p>
    <div class="drop-zone" id="drop-zone" data-active="false">
      <div>
        <p>Drop one <strong>.gb</strong> file here</p>
        <label class="file-label">
          Choose ROM
          <input id="rom-input" type="file" accept=".gb" />
        </label>
      </div>
    </div>
    <div class="audio-controls">
      <button class="audio-button" id="audio-enable" type="button">Enable sound</button>
      <span id="audio-status">Sound is off until enabled.</span>
    </div>
    <section class="screen-panel" id="screen-panel" hidden>
      <canvas
        id="screen"
        width="160"
        height="144"
        role="img"
        aria-label="Game Boy display"
      ></canvas>
      <p class="controls">
        D-pad: arrows &middot; B/A: Z/X &middot; Start: Enter &middot; Select: Shift
      </p>
    </section>
    <p class="status" id="status" data-kind="neutral" role="status" aria-live="polite">
      Waiting for a ROM.
    </p>
    <section class="details" id="details" hidden aria-live="polite"></section>
  </section>
`;

const dropZone = requireElement<HTMLElement>("#drop-zone");
const romInput = requireElement<HTMLInputElement>("#rom-input");
const audioEnable = requireElement<HTMLButtonElement>("#audio-enable");
const audioStatus = requireElement<HTMLElement>("#audio-status");
const status = requireElement<HTMLElement>("#status");
const details = requireElement<HTMLElement>("#details");
const screenPanel = requireElement<HTMLElement>("#screen-panel");
const screen = requireElement<HTMLCanvasElement>("#screen");
const screenContext = requireCanvasContext(screen);
screenContext.imageSmoothingEnabled = false;
const screenImage = screenContext.createImageData(PPU_WIDTH, PPU_HEIGHT);

function requireElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (element === null) {
    throw new Error(`Required element ${selector} was not found.`);
  }
  return element;
}

function requireCanvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { alpha: false });
  if (context === null) {
    throw new Error("The browser did not provide a 2D canvas context.");
  }
  return context;
}

function hexadecimal(value: number, width = 2): string {
  return `0x${value.toString(16).toUpperCase().padStart(width, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) {
    return "0 bytes";
  }
  if (bytes % (1024 * 1024) === 0) {
    return `${String(bytes / (1024 * 1024))} MiB`;
  }
  if (bytes % 1024 === 0) {
    return `${String(bytes / 1024)} KiB`;
  }
  return `${bytes.toLocaleString("en-US")} bytes`;
}

function formatSize(descriptor: CartridgeSizeDescriptor): string {
  const code = hexadecimal(descriptor.code);
  const provenance = descriptor.provenance === "unofficial" ? "; unofficial/uncertain" : "";
  if (descriptor.bytes === null || descriptor.banks === null) {
    return `${descriptor.name} (${code}${provenance})`;
  }
  const bankLabel = descriptor.banks === 1 ? "bank" : "banks";
  return `${descriptor.name} - ${descriptor.banks.toString()} ${bankLabel} (${code}${provenance})`;
}

function setStatus(message: string, kind: StatusKind): void {
  status.textContent = message;
  status.dataset.kind = kind;
}

function appendDetail(list: HTMLDListElement, label: string, value: string): void {
  const term = document.createElement("dt");
  term.textContent = label;
  const description = document.createElement("dd");
  description.textContent = value;
  list.append(term, description);
}

function renderHeader(fileName: string, header: CartridgeHeader): void {
  const heading = document.createElement("h2");
  heading.textContent = "Cartridge header";
  const list = document.createElement("dl");

  appendDetail(list, "File", fileName);
  appendDetail(list, "Title", header.title.length === 0 ? "(untitled)" : header.title);
  appendDetail(
    list,
    "Cartridge type",
    `${header.cartridgeType.name} (${hexadecimal(header.cartridgeType.code)})`,
  );
  appendDetail(list, "Declared ROM", formatSize(header.romSize));
  appendDetail(list, "Actual ROM", formatBytes(header.actualRomSizeBytes));
  appendDetail(list, "Declared RAM", formatSize(header.ramSize));
  appendDetail(list, "CGB flag", hexadecimal(header.cgbFlag));
  appendDetail(
    list,
    "Header checksum",
    `${hexadecimal(header.headerChecksum.stored)} stored - ${hexadecimal(header.headerChecksum.computed)} computed - ${header.headerChecksum.valid ? "valid" : "invalid"}`,
  );
  appendDetail(list, "Global checksum", hexadecimal(header.globalChecksum, 4));

  details.replaceChildren(heading, list);
  details.hidden = false;
}

async function loadCartridge(
  fileName: string,
  rom: Uint8Array,
  header: CartridgeHeader,
  inspectionId: number,
): Promise<void> {
  if (!header.headerChecksum.valid) {
    setStatus("Header inspected, but its checksum is invalid. Cartridge creation was refused.", "error");
    return;
  }

  try {
    const cartridge = createCartridge(rom);
    let saveRestored = false;
    try {
      saveRestored = await batteryPersistence.load(cartridge);
    } catch (error: unknown) {
      if (inspectionId !== latestInspectionId) {
        return;
      }
      const message = error instanceof Error ? error.message : "Unknown save-storage error.";
      setStatus(
        `Battery save could not be loaded, so emulation was not started to protect existing data: ${message}`,
        "error",
      );
      return;
    }
    if (inspectionId !== latestInspectionId) {
      return;
    }
    startEmulator(new GameBoy(cartridge), fileName);
    const saveMessage = saveRestored ? " Battery save restored." : "";
    setStatus(
      `${fileName} is running locally. Target cadence: 59.7 frames per second.${saveMessage}`,
      "success",
    );
  } catch (error: unknown) {
    if (error instanceof CartridgeError && error.code === "UNSUPPORTED_CARTRIDGE_TYPE") {
      setStatus(`Header checksum passed. ${header.cartridgeType.name} is not implemented yet.`, "warning");
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown cartridge error.";
    setStatus(`Header inspected, but the cartridge could not be created: ${message}`, "error");
  }
}

async function inspectFile(file: File, inspectionId: number): Promise<void> {
  if (inspectionId !== latestInspectionId) {
    return;
  }
  try {
    await stopEmulator();
  } catch (error: unknown) {
    if (inspectionId === latestInspectionId) {
      const message = error instanceof Error ? error.message : "Unknown save-storage error.";
      setStatus(
        `Could not switch ROM because the current battery save failed. The current game resumed: ${message}`,
        "warning",
      );
    }
    return;
  }
  if (inspectionId !== latestInspectionId) {
    return;
  }
  details.hidden = true;
  details.replaceChildren();

  if (!file.name.toLowerCase().endsWith(".gb")) {
    setStatus("Choose a file whose name ends in .gb.", "error");
    return;
  }

  if (file.size < HEADER_MINIMUM_BYTES) {
    setStatus(
      `${file.name} is ${file.size.toLocaleString("en-US")} bytes; a cartridge header needs at least ${HEADER_MINIMUM_BYTES.toString()} bytes.`,
      "error",
    );
    return;
  }
  if (file.size > MAXIMUM_ROM_BYTES) {
    setStatus(`${file.name} is larger than the documented 8 MiB Game Boy ROM limit.`, "error");
    return;
  }

  setStatus(`Reading ${file.name}...`, "neutral");
  try {
    const rom = new Uint8Array(await file.arrayBuffer());
    if (inspectionId !== latestInspectionId) {
      return;
    }
    const header = parseCartridgeHeader(rom);
    renderHeader(file.name, header);
    await loadCartridge(file.name, rom, header, inspectionId);
  } catch (error: unknown) {
    if (inspectionId !== latestInspectionId) {
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown file error.";
    setStatus(`Could not inspect ${file.name}: ${message}`, "error");
  }
}

function startEmulator(gameBoy: GameBoy, fileName: string): void {
  if (activeGameBoy !== null) {
    throw new Error("Cannot start a second emulator before stopping the active one.");
  }
  activeGameBoy = gameBoy;
  activeFileName = fileName;
  browserAudio.reset();
  gameBoy.apu.setSampleCallback(
    browserAudio.enabled ? browserAudio.onNativeSample : undefined,
  );
  keyboardInput = attachKeyboardInput(window, (pressedButtons) => {
    handleJoypadState(gameBoy, pressedButtons);
  });
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = FRAME_DURATION_MS;
  previousBatteryFlushTimestamp = performance.now();
  screenPanel.hidden = false;
  updateCanvasScale();
  screen.dataset.frameCounter = gameBoy.ppu.frameCounter.toString();
  renderFramebuffer(gameBoy.ppu.framebuffer);
  animationFrameId = requestAnimationFrame(animate);
}

async function stopEmulator(): Promise<void> {
  const previousGameBoy = activeGameBoy;
  const previousFileName = activeFileName;
  activeGameBoy = null;
  activeFileName = null;
  const previousKeyboardInput = keyboardInput;
  keyboardInput = null;
  previousKeyboardInput?.dispose();
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = 0;
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  screenPanel.hidden = true;
  if (previousGameBoy === null) {
    return;
  }
  previousGameBoy.apu.setSampleCallback(undefined);
  browserAudio.reset();
  try {
    await batteryPersistence.flush(previousGameBoy.cartridge);
  } catch (error: unknown) {
    startEmulator(previousGameBoy, previousFileName ?? "ROM");
    throw error;
  }
}

function queueInspection(file: File): void {
  const inspectionId = ++latestInspectionId;
  inspectionQueue = inspectionQueue.then(
    () => inspectFile(file, inspectionId),
    () => inspectFile(file, inspectionId),
  );
}

function animate(timestamp: number): void {
  animationFrameId = null;
  const gameBoy = activeGameBoy;
  if (gameBoy === null) {
    return;
  }

  updateAudioTelemetry();
  if (browserAudio.failed && audioStatus.dataset.failureReported !== "true") {
    gameBoy.apu.setSampleCallback(undefined);
    audioStatus.dataset.failureReported = "true";
    audioStatus.textContent = "AudioWorklet stopped unexpectedly. Sound can be retried.";
    audioEnable.textContent = "Retry sound";
    audioEnable.disabled = false;
  }

  if (previousAnimationTimestamp !== null) {
    const elapsedMilliseconds = Math.min(timestamp - previousAnimationTimestamp, 100);
    accumulatedFrameTimeMs +=
      elapsedMilliseconds * browserAudio.speedMultiplier(elapsedMilliseconds);
  }
  previousAnimationTimestamp = timestamp;

  let framesRun = 0;
  try {
    while (accumulatedFrameTimeMs >= FRAME_DURATION_MS && framesRun < MAXIMUM_CATCH_UP_FRAMES) {
      const frameBefore = gameBoy.ppu.frameCounter;
      gameBoy.runFrame();
      if (gameBoy.ppu.frameCounter === frameBefore) {
        queueBatteryFlush(gameBoy);
        setStatus("Emulation entered STOP. Press a selected control to resume.", "warning");
        return;
      }
      accumulatedFrameTimeMs -= FRAME_DURATION_MS;
      framesRun += 1;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown emulation error.";
    queueBatteryFlush(gameBoy);
    setStatus(`Emulation stopped: ${message}`, "error");
    gameBoy.apu.setSampleCallback(undefined);
    activeGameBoy = null;
    activeFileName = null;
    const failedKeyboardInput = keyboardInput;
    keyboardInput = null;
    failedKeyboardInput?.dispose();
    return;
  }

  if (framesRun > 0) {
    screen.dataset.frameCounter = gameBoy.ppu.frameCounter.toString();
    renderFramebuffer(gameBoy.ppu.framebuffer);
  }
  if (timestamp - previousBatteryFlushTimestamp >= BATTERY_FLUSH_INTERVAL_MS) {
    previousBatteryFlushTimestamp = timestamp;
    queueBatteryFlush(gameBoy);
  }
  animationFrameId = requestAnimationFrame(animate);
}

function queueBatteryFlush(gameBoy: GameBoy): void {
  if (!gameBoy.cartridge.ramDirty) {
    return;
  }
  void batteryPersistence.flush(gameBoy.cartridge).catch((error: unknown) => {
    if (activeGameBoy !== gameBoy) {
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown save-storage error.";
    setStatus(`Battery save failed; progress remains in memory: ${message}`, "warning");
  });
}

function handleJoypadState(gameBoy: GameBoy, pressedButtons: number): void {
  const wasStopped = gameBoy.cpu.stopped;
  gameBoy.setJoypadState(pressedButtons);
  if (
    activeGameBoy !== gameBoy ||
    !wasStopped ||
    gameBoy.cpu.stopped ||
    animationFrameId !== null
  ) {
    return;
  }

  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = FRAME_DURATION_MS;
  setStatus(`${activeFileName ?? "ROM"} resumed after joypad input.`, "success");
  animationFrameId = requestAnimationFrame(animate);
}

function renderFramebuffer(framebuffer: Uint8Array): void {
  const rgba = screenImage.data;
  for (let pixel = 0; pixel < framebuffer.length; pixel += 1) {
    const shade = framebuffer[pixel];
    const color = shade === undefined ? undefined : CLASSIC_DMG_PALETTE[shade];
    if (color === undefined) {
      throw new RangeError(`Framebuffer shade at pixel ${pixel.toString()} is invalid.`);
    }
    const output = pixel * 4;
    rgba[output] = color[0];
    rgba[output + 1] = color[1];
    rgba[output + 2] = color[2];
    rgba[output + 3] = 0xff;
  }
  screenContext.putImageData(screenImage, 0, 0);
}

function updateCanvasScale(): void {
  const horizontalScale = Math.floor((window.innerWidth - 32) / PPU_WIDTH);
  const scale = Math.max(1, Math.min(4, horizontalScale));
  screen.style.width = `${String(PPU_WIDTH * scale)}px`;
  screen.style.height = `${String(PPU_HEIGHT * scale)}px`;
}

romInput.addEventListener("change", () => {
  romInput.blur();
  const file = romInput.files?.item(0);
  if (file !== null && file !== undefined) {
    queueInspection(file);
  }
});

romInput.addEventListener("cancel", () => romInput.blur());

audioEnable.addEventListener("click", () => {
  audioEnable.disabled = true;
  audioStatus.dataset.failureReported = "false";
  audioStatus.textContent = "Starting AudioWorklet...";
  void browserAudio.enable().then(
    () => {
      activeGameBoy?.apu.setSampleCallback(browserAudio.onNativeSample);
      audioEnable.textContent = "Sound enabled";
      audioStatus.textContent =
        browserAudio.mode === "shared"
          ? "AudioWorklet is using a shared ring buffer."
          : "AudioWorklet is using the compatible message-buffer path.";
      updateAudioTelemetry();
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown browser audio error.";
      audioEnable.disabled = false;
      audioStatus.textContent = `Sound could not start: ${message}`;
      updateAudioTelemetry();
    },
  );
});

function updateAudioTelemetry(): void {
  audioStatus.dataset.transport = browserAudio.mode;
  audioStatus.dataset.contextState = browserAudio.contextState;
  audioStatus.dataset.fillFrames = browserAudio.fillFrames.toString();
  audioStatus.dataset.underruns = browserAudio.underruns.toString();
  audioStatus.dataset.recycledBuffers = browserAudio.recycledBuffers.toString();
  audioStatus.dataset.processorFailed = browserAudio.failed.toString();
}

for (const eventName of ["dragenter", "dragover"] as const) {
  dropZone.addEventListener(eventName, (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer !== null) {
      event.dataTransfer.dropEffect = "copy";
    }
    dropZone.dataset.active = "true";
  });
}

for (const eventName of ["dragleave", "drop"] as const) {
  dropZone.addEventListener(eventName, (event: DragEvent) => {
    event.preventDefault();
    dropZone.dataset.active = "false";
  });
}

dropZone.addEventListener("drop", (event: DragEvent) => {
  const files = event.dataTransfer?.files;
  if (files === undefined || files.length !== 1) {
    setStatus("Drop exactly one .gb file.", "error");
    return;
  }
  const file = files.item(0);
  if (file !== null) {
    queueInspection(file);
  }
});

window.addEventListener("resize", updateCanvasScale);
window.addEventListener("pagehide", () => {
  if (activeGameBoy !== null) {
    queueBatteryFlush(activeGameBoy);
    activeGameBoy.apu.setSampleCallback(undefined);
  }
  void browserAudio.suspend().catch(() => undefined);
});
document.addEventListener("visibilitychange", () => {
  const gameBoy = activeGameBoy;
  if (document.visibilityState === "hidden") {
    if (gameBoy !== null) {
      queueBatteryFlush(gameBoy);
      gameBoy.apu.setSampleCallback(undefined);
    }
    void browserAudio.suspend().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown browser audio error.";
      audioStatus.textContent = `Sound could not suspend cleanly: ${message}`;
    });
    return;
  }
  void browserAudio.resume().then(
    () => {
      if (activeGameBoy === gameBoy && gameBoy !== null && browserAudio.enabled) {
        gameBoy.apu.setSampleCallback(browserAudio.onNativeSample);
      }
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown browser audio error.";
      audioStatus.textContent = `Sound could not resume: ${message}`;
    },
  );
});
