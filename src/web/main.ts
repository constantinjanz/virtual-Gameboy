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
import {
  DISPLAY_PALETTES,
  nextDisplayPalette,
  paintPaletteIndices,
} from "./display";
import type { DisplayPaletteName } from "./display";
import {
  accumulateEmulationTime,
  EmulationTelemetry,
  maximumCatchUpFrames,
  nextEmulationSpeed,
} from "./emulation-state";
import type { EmulationSpeed } from "./emulation-state";
import { attachKeyboardInput } from "./input";
import type { KeyboardInput } from "./input";
import { attachPointerInput } from "./pointer-input";
import { registerOfflineWorker } from "./pwa";
import { BatteryPersistence } from "./save-persistence";
import { IndexedDbBatterySaveStore } from "./saves";
import "./styles.css";

type StatusKind = "neutral" | "success" | "warning" | "error";

const HEADER_MINIMUM_BYTES = 0x150;
const MAXIMUM_ROM_BYTES = 8 * 1024 * 1024;
const DMG_CLOCK_HZ = 4_194_304;
const FRAME_DURATION_MS = 1000 / (DMG_CLOCK_HZ / DOTS_PER_FRAME);
const BATTERY_FLUSH_INTERVAL_MS = 1_000;
const MAXIMUM_CANVAS_SCALE = 8;

let latestInspectionId = 0;
let activeGameBoy: GameBoy | null = null;
let activeFileName: string | null = null;
let keyboardInput: KeyboardInput | null = null;
let animationFrameId: number | null = null;
let previousAnimationTimestamp: number | null = null;
let accumulatedFrameTimeMs = 0;
let previousBatteryFlushTimestamp = 0;
let inspectionQueue: Promise<void> = Promise.resolve();
let hostPaused = false;
let emulationSpeed: EmulationSpeed = 1;
let displayPalette: DisplayPaletteName = "classic";
let overlayVisible = true;
let screenEffectsVisible = true;
let resetCounter = 0;

const batteryPersistence = new BatteryPersistence(new IndexedDbBatterySaveStore(indexedDB));
const browserAudio = new BrowserAudio();
const telemetry = new EmulationTelemetry(FRAME_DURATION_MS);

const app = document.querySelector<HTMLElement>("#app");
if (app === null) {
  throw new Error("Application root #app was not found.");
}

app.innerHTML = `
  <section class="shell">
    <header class="hero">
      <h1>Virtual Game Boy</h1>
      <p class="intro">Your ROM, your browser, no upload.</p>
    </header>

    <div class="stage">
    <div class="cartridge-bay">
      <div class="cartridge" id="drop-zone" data-active="false">
        <span class="cartridge-grip" aria-hidden="true"></span>
        <div class="cartridge-label">
          <p class="drop-title">Drop a <strong>.gb</strong> file</p>
          <p class="drop-note">Never leaves this device.</p>
          <label class="file-label">
            Choose ROM
            <input id="rom-input" type="file" accept=".gb" />
          </label>
        </div>
      </div>
    </div>

    <div class="console" id="console">
      <div class="gb-device" id="gb-device">
        <span class="gb-grooves" aria-hidden="true"></span>
        <span class="gb-power-mark" aria-hidden="true">◀ OFF &middot; ON</span>
        <span class="gb-dial gb-dial-contrast" aria-hidden="true"></span>
        <span class="gb-dial gb-dial-volume" aria-hidden="true"></span>

        <div class="gb-bezel">
          <div class="gb-band" aria-hidden="true">
            <span class="gb-band-rules"></span>
            <span class="gb-band-caption">DOT MATRIX WITH STEREO SOUND</span>
            <span class="gb-band-rules"></span>
          </div>
          <div class="gb-battery" aria-hidden="true">
            <span class="gb-led"></span>
            <span class="gb-battery-label">BATTERY</span>
          </div>
          <div class="gb-screen-slot" id="gb-screen-slot">
          <div class="gb-glass" id="gb-glass">
            <section class="screen-panel" id="screen-panel" hidden>
              <div class="display-stage">
                <canvas
                  id="screen"
                  width="160"
                  height="144"
                  role="img"
                  aria-label="Game Boy display"
                ></canvas>
                <output class="performance-overlay" id="performance-overlay" aria-live="off">
                  <span id="overlay-fps">--.- fps</span>
                  <span id="overlay-speed">---%</span>
                </output>
              </div>
            </section>
          </div>
          </div>
        </div>

        <p class="gb-brand" aria-hidden="true">
          <span class="gb-brand-nintendo">Nintendo</span><span class="gb-brand-gameboy">GAME BOY</span><span class="gb-brand-tm">TM</span>
        </p>

        <div class="gb-dpad" role="group" aria-label="Directional pad">
          <span class="gb-dpad-cross" aria-hidden="true"></span>
          <button class="gb-arm gb-arm-up" type="button" data-button="up" aria-label="D-pad up"></button>
          <button class="gb-arm gb-arm-right" type="button" data-button="right" aria-label="D-pad right"></button>
          <button class="gb-arm gb-arm-down" type="button" data-button="down" aria-label="D-pad down"></button>
          <button class="gb-arm gb-arm-left" type="button" data-button="left" aria-label="D-pad left"></button>
          <span class="gb-dpad-dimple" aria-hidden="true"></span>
        </div>

        <div class="gb-ab" role="group" aria-label="B and A buttons">
          <span class="gb-ab-recess" aria-hidden="true"></span>
          <button class="gb-round gb-round-b" type="button" data-button="b" aria-label="B button"></button>
          <button class="gb-round gb-round-a" type="button" data-button="a" aria-label="A button"></button>
          <span class="gb-round-label gb-round-label-b" aria-hidden="true">B</span>
          <span class="gb-round-label gb-round-label-a" aria-hidden="true">A</span>
        </div>

        <div class="gb-menu" role="group" aria-label="Select and Start buttons">
          <button class="gb-pill gb-pill-select" type="button" data-button="select" aria-label="Select button"></button>
          <button class="gb-pill gb-pill-start" type="button" data-button="start" aria-label="Start button"></button>
          <span class="gb-pill-label gb-pill-label-select" aria-hidden="true">SELECT</span>
          <span class="gb-pill-label gb-pill-label-start" aria-hidden="true">START</span>
        </div>

        <span class="gb-speaker" aria-hidden="true">
          <i></i><i></i><i></i><i></i><i></i><i></i>
        </span>
        <span class="gb-jack" aria-hidden="true"></span>
      </div>

      <div class="emulator-toolbar" role="toolbar" aria-label="Emulator controls">
        <button class="control-button control-button-primary" id="pause-toggle" type="button">Pause</button>
        <button class="control-button" id="reset-game" type="button">Reset</button>
        <button class="control-button" id="speed-toggle" type="button">Speed 1×</button>
        <button class="control-button" id="palette-toggle" type="button">Palette: green</button>
        <button class="control-button" id="overlay-toggle" type="button" aria-pressed="true">Overlay: on</button>
        <button class="control-button" id="screen-fx-toggle" type="button" aria-pressed="true">Screen FX: on</button>
        <button class="control-button" id="fullscreen-toggle" type="button">Fullscreen</button>
      </div>
    </div>
    </div>

    <div class="audio-controls" aria-label="Audio controls">
      <button class="pill-button" id="audio-enable" type="button">Enable sound</button>
      <span id="audio-status">Sound is off until enabled.</span>
    </div>

    <p class="keymap">
      D-pad: arrows &middot; B/A: Z/X &middot; Start: Enter &middot; Select: Shift
    </p>

    <p class="status" id="status" data-kind="neutral" role="status" aria-live="polite">
      Waiting for a ROM.
    </p>
    <section class="details" id="details" hidden aria-live="polite"></section>
    <footer class="footer">
      <span>No analytics. No uploads. Saves stay in IndexedDB.</span>
      <span id="pwa-status" data-state="loading">Checking offline support…</span>
    </footer>
  </section>
`;

const dropZone = requireElement<HTMLElement>("#drop-zone");
const romInput = requireElement<HTMLInputElement>("#rom-input");
const audioEnable = requireElement<HTMLButtonElement>("#audio-enable");
const audioStatus = requireElement<HTMLElement>("#audio-status");
const pauseToggle = requireElement<HTMLButtonElement>("#pause-toggle");
const resetGame = requireElement<HTMLButtonElement>("#reset-game");
const speedToggle = requireElement<HTMLButtonElement>("#speed-toggle");
const paletteToggle = requireElement<HTMLButtonElement>("#palette-toggle");
const overlayToggle = requireElement<HTMLButtonElement>("#overlay-toggle");
const screenFxToggle = requireElement<HTMLButtonElement>("#screen-fx-toggle");
const fullscreenToggle = requireElement<HTMLButtonElement>("#fullscreen-toggle");
const performanceOverlay = requireElement<HTMLOutputElement>("#performance-overlay");
const overlayFps = requireElement<HTMLElement>("#overlay-fps");
const overlaySpeed = requireElement<HTMLElement>("#overlay-speed");
const pwaStatus = requireElement<HTMLElement>("#pwa-status");
const status = requireElement<HTMLElement>("#status");
const details = requireElement<HTMLElement>("#details");
const consoleElement = requireElement<HTMLElement>("#console");
const device = requireElement<HTMLElement>("#gb-device");
const screenSlot = requireElement<HTMLElement>("#gb-screen-slot");
const screenPanel = requireElement<HTMLElement>("#screen-panel");
const screen = requireElement<HTMLCanvasElement>("#screen");
const screenContext = requireCanvasContext(screen);
screenContext.imageSmoothingEnabled = false;
const screenImage = screenContext.createImageData(PPU_WIDTH, PPU_HEIGHT);

/**
 * The keyboard and the on-screen controls are independent sources for the same
 * joypad, so each keeps its own bitmask and the machine always receives their
 * union. Tracking them separately stops a keyboard release from clearing a
 * button that a thumb is still holding, and vice versa.
 */
let keyboardState = 0;
let pointerState = 0;

const pointerInput = attachPointerInput(device, (pressedButtons) => {
  pointerState = pressedButtons;
  emitJoypadState();
});

function emitJoypadState(): void {
  const gameBoy = activeGameBoy;
  if (gameBoy !== null) {
    handleJoypadState(gameBoy, keyboardState | pointerState);
  }
}

function releaseAllInput(): void {
  keyboardInput?.releaseAll();
  pointerInput.releaseAll();
}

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
  hostPaused = false;
  browserAudio.reset();
  syncAudioSink();
  keyboardInput = attachKeyboardInput(window, (pressedButtons) => {
    keyboardState = pressedButtons;
    emitJoypadState();
  });
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = FRAME_DURATION_MS;
  previousBatteryFlushTimestamp = performance.now();
  screenPanel.hidden = false;
  telemetry.reset(performance.now(), gameBoy.ppu.frameCounter);
  updateCanvasScale();
  screen.dataset.frameCounter = gameBoy.ppu.frameCounter.toString();
  screen.dataset.resetCounter = resetCounter.toString();
  renderFramebuffer(gameBoy.ppu.framebuffer);
  updateControlState();
  resumeAudioForPolicy();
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
  pointerInput.releaseAll();
  keyboardState = 0;
  pointerState = 0;
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = 0;
  hostPaused = false;
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  if (document.fullscreenElement === consoleElement) {
    await document.exitFullscreen().catch(() => undefined);
  }
  screenPanel.hidden = true;
  updateCanvasScale();
  updateControlState();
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

function pauseEmulation(): void {
  const gameBoy = activeGameBoy;
  if (gameBoy === null || hostPaused) {
    return;
  }
  hostPaused = true;
  releaseAllInput();
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = 0;
  gameBoy.apu.setSampleCallback(undefined);
  queueBatteryFlush(gameBoy);
  setOverlayMessage("Paused", `Speed ${emulationSpeed.toString()}×`);
  updateControlState();
  refreshAudioStatus();
  void browserAudio.suspend().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown browser audio error.";
    audioStatus.textContent = `Sound could not pause cleanly: ${message}`;
  });
  setStatus(`${activeFileName ?? "ROM"} paused.`, "neutral");
}

function resumeEmulation(): void {
  const gameBoy = activeGameBoy;
  if (gameBoy === null || !hostPaused) {
    return;
  }
  hostPaused = false;
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = FRAME_DURATION_MS;
  telemetry.reset(performance.now(), gameBoy.ppu.frameCounter);
  updateControlState();
  refreshAudioStatus();
  resumeAudioForPolicy();
  setStatus(`${activeFileName ?? "ROM"} resumed.`, "success");
  animationFrameId = requestAnimationFrame(animate);
}

function resetActiveGame(): void {
  const previous = activeGameBoy;
  if (previous === null) {
    return;
  }
  releaseAllInput();
  queueBatteryFlush(previous);
  previous.apu.setSampleCallback(undefined);
  previous.cartridge.resetMapper();
  const replacement = new GameBoy(previous.cartridge);
  activeGameBoy = replacement;
  hostPaused = false;
  resetCounter += 1;
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId);
  }
  animationFrameId = null;
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = FRAME_DURATION_MS;
  browserAudio.reset();
  telemetry.reset(performance.now(), replacement.ppu.frameCounter);
  screen.dataset.frameCounter = replacement.ppu.frameCounter.toString();
  screen.dataset.resetCounter = resetCounter.toString();
  renderFramebuffer(replacement.ppu.framebuffer);
  updateControlState();
  refreshAudioStatus();
  resumeAudioForPolicy();
  setStatus(`${activeFileName ?? "ROM"} reset to the DMG power-up state.`, "success");
  animationFrameId = requestAnimationFrame(animate);
}

function audioPlaybackAllowed(): boolean {
  return (
    activeGameBoy !== null &&
    !hostPaused &&
    emulationSpeed === 1 &&
    document.visibilityState === "visible"
  );
}

function syncAudioSink(): void {
  const gameBoy = activeGameBoy;
  if (gameBoy === null || hostPaused) {
    return;
  }
  gameBoy.apu.setSampleCallback(
    audioPlaybackAllowed() && browserAudio.enabled
      ? browserAudio.onNativeSample
      : undefined,
  );
}

function resumeAudioForPolicy(): void {
  if (!audioPlaybackAllowed()) {
    syncAudioSink();
    void browserAudio.suspend().catch(() => undefined);
    return;
  }
  void browserAudio.resume().then(
    () => {
      syncAudioSink();
      refreshAudioStatus();
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown browser audio error.";
      audioStatus.textContent = `Sound could not resume: ${message}`;
    },
  );
}

function refreshAudioStatus(): void {
  if (browserAudio.failed) {
    audioStatus.textContent = "AudioWorklet stopped unexpectedly. Sound can be retried.";
    return;
  }
  if (activeGameBoy !== null && emulationSpeed > 1) {
    audioStatus.textContent = `Sound is muted at ${emulationSpeed.toString()}× speed.`;
    return;
  }
  if (activeGameBoy !== null && hostPaused) {
    audioStatus.textContent = "Sound is paused with emulation.";
    return;
  }
  if (!browserAudio.enabled) {
    audioStatus.textContent = "Sound is off until enabled.";
    return;
  }
  audioStatus.textContent =
    browserAudio.mode === "shared"
      ? "AudioWorklet is using a shared ring buffer."
      : "AudioWorklet is using the compatible message-buffer path.";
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
    const elapsedMilliseconds = timestamp - previousAnimationTimestamp;
    const audioAdjustment =
      emulationSpeed === 1
        ? browserAudio.speedMultiplier(Math.min(elapsedMilliseconds, 100))
        : 1;
    accumulatedFrameTimeMs = accumulateEmulationTime(
      accumulatedFrameTimeMs,
      elapsedMilliseconds * audioAdjustment,
      emulationSpeed,
      FRAME_DURATION_MS,
    );
  }
  previousAnimationTimestamp = timestamp;

  let framesRun = 0;
  try {
    while (
      accumulatedFrameTimeMs >= FRAME_DURATION_MS &&
      framesRun < maximumCatchUpFrames(emulationSpeed)
    ) {
      const frameBefore = gameBoy.ppu.frameCounter;
      gameBoy.runFrame();
      if (gameBoy.ppu.frameCounter === frameBefore) {
        queueBatteryFlush(gameBoy);
        setStatus("Emulation entered STOP. Press a selected control to resume.", "warning");
        setOverlayMessage("STOP", "Waiting for input");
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
    pointerInput.releaseAll();
    keyboardState = 0;
    pointerState = 0;
    hostPaused = false;
    screenPanel.hidden = true;
    browserAudio.reset();
    updateControlState();
    updateCanvasScale();
    refreshAudioStatus();
    return;
  }

  if (framesRun > 0) {
    screen.dataset.frameCounter = gameBoy.ppu.frameCounter.toString();
    renderFramebuffer(gameBoy.ppu.framebuffer);
  }
  const metrics = telemetry.update(timestamp, gameBoy.ppu.frameCounter);
  if (metrics !== null) {
    overlayFps.textContent = `${metrics.framesPerSecond.toFixed(1)} fps`;
    overlaySpeed.textContent = `${metrics.speedPercent.toFixed(0)}%`;
    performanceOverlay.dataset.fps = metrics.framesPerSecond.toFixed(1);
    performanceOverlay.dataset.speedPercent = metrics.speedPercent.toFixed(0);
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
    hostPaused ||
    !wasStopped ||
    gameBoy.cpu.stopped ||
    animationFrameId !== null
  ) {
    return;
  }

  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = FRAME_DURATION_MS;
  telemetry.reset(performance.now(), gameBoy.ppu.frameCounter);
  setStatus(`${activeFileName ?? "ROM"} resumed after joypad input.`, "success");
  animationFrameId = requestAnimationFrame(animate);
}

function renderFramebuffer(framebuffer: Uint8Array): void {
  paintPaletteIndices(framebuffer, screenImage.data, DISPLAY_PALETTES[displayPalette]);
  screenContext.putImageData(screenImage, 0, 0);
}

/**
 * Fits the framebuffer to the LCD at an integer multiple.
 *
 * The measured element is the screen slot: an invisible, device-proportional box
 * marking the largest area the active pixels may occupy. The glass itself is
 * then sized from the resulting multiple, so it always hugs the picture with a
 * constant unlit border rather than stranding it in the middle of an oversized
 * window. Measuring the slot rather than the glass is what keeps that from
 * being a feedback loop.
 *
 * The multiple is published as `--integer-scale` so the glass and the pixel-grid
 * overlay can both derive from it.
 */
function updateCanvasScale(): void {
  const bounds = screenSlot.getBoundingClientRect();
  const horizontalScale = Math.floor(bounds.width / PPU_WIDTH);
  const verticalScale = Math.floor(bounds.height / PPU_HEIGHT);
  const scale = Math.max(
    1,
    Math.min(MAXIMUM_CANVAS_SCALE, horizontalScale, verticalScale),
  );
  screen.style.width = `${String(PPU_WIDTH * scale)}px`;
  screen.style.height = `${String(PPU_HEIGHT * scale)}px`;
  screen.dataset.integerScale = scale.toString();
  device.style.setProperty("--integer-scale", scale.toString());
}

function setOverlayMessage(primary: string, secondary: string): void {
  overlayFps.textContent = primary;
  overlaySpeed.textContent = secondary;
  delete performanceOverlay.dataset.fps;
  delete performanceOverlay.dataset.speedPercent;
}

function updateControlState(): void {
  const loaded = activeGameBoy !== null;
  pauseToggle.disabled = !loaded;
  resetGame.disabled = !loaded;
  speedToggle.disabled = !loaded;
  paletteToggle.disabled = !loaded;
  overlayToggle.disabled = !loaded;
  fullscreenToggle.disabled = !loaded || !document.fullscreenEnabled;
  pauseToggle.textContent = hostPaused ? "Resume" : "Pause";
  speedToggle.textContent = `Speed ${emulationSpeed.toString()}×`;
  paletteToggle.textContent =
    displayPalette === "classic" ? "Palette: green" : "Palette: gray";
  overlayToggle.textContent = overlayVisible ? "Overlay: on" : "Overlay: off";
  overlayToggle.setAttribute("aria-pressed", overlayVisible.toString());
  screenFxToggle.textContent = screenEffectsVisible ? "Screen FX: on" : "Screen FX: off";
  screenFxToggle.setAttribute("aria-pressed", screenEffectsVisible.toString());
  fullscreenToggle.textContent =
    document.fullscreenElement === consoleElement ? "Exit fullscreen" : "Fullscreen";
  performanceOverlay.hidden = !overlayVisible;
  device.dataset.screenFx = screenEffectsVisible.toString();
  screenPanel.dataset.paused = hostPaused.toString();
  screenPanel.dataset.speed = emulationSpeed.toString();
  screenPanel.dataset.palette = displayPalette;
  screenPanel.dataset.overlay = overlayVisible.toString();
  screenPanel.dataset.fullscreen = (document.fullscreenElement === consoleElement).toString();
}

pauseToggle.addEventListener("click", () => {
  if (hostPaused) {
    resumeEmulation();
  } else {
    pauseEmulation();
  }
});

resetGame.addEventListener("click", resetActiveGame);

speedToggle.addEventListener("click", () => {
  const gameBoy = activeGameBoy;
  if (gameBoy === null) {
    return;
  }
  emulationSpeed = nextEmulationSpeed(emulationSpeed);
  previousAnimationTimestamp = null;
  accumulatedFrameTimeMs = hostPaused ? 0 : FRAME_DURATION_MS;
  telemetry.reset(performance.now(), gameBoy.ppu.frameCounter);
  browserAudio.reset();
  syncAudioSink();
  updateControlState();
  refreshAudioStatus();
  resumeAudioForPolicy();
  setStatus(
    `Speed set to ${emulationSpeed.toString()}×.${emulationSpeed === 1 ? "" : " Sound is muted during fast-forward."}`,
    "neutral",
  );
});

paletteToggle.addEventListener("click", () => {
  displayPalette = nextDisplayPalette(displayPalette);
  const gameBoy = activeGameBoy;
  if (gameBoy !== null) {
    renderFramebuffer(gameBoy.ppu.framebuffer);
  }
  updateControlState();
});

overlayToggle.addEventListener("click", () => {
  overlayVisible = !overlayVisible;
  updateControlState();
});

screenFxToggle.addEventListener("click", () => {
  screenEffectsVisible = !screenEffectsVisible;
  updateControlState();
});

fullscreenToggle.addEventListener("click", () => {
  const operation =
    document.fullscreenElement === consoleElement
      ? document.exitFullscreen()
      : consoleElement.requestFullscreen();
  void operation.catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Fullscreen request failed.";
    setStatus(`Fullscreen could not change: ${message}`, "warning");
  });
});

document.addEventListener("fullscreenchange", () => {
  updateControlState();
  updateCanvasScale();
});

document.addEventListener("fullscreenerror", () => {
  setStatus("The browser refused fullscreen mode.", "warning");
});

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
      audioEnable.textContent = "Sound enabled";
      syncAudioSink();
      refreshAudioStatus();
      resumeAudioForPolicy();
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
  if (activeGameBoy === gameBoy) {
    resumeAudioForPolicy();
  }
});

// The glass is sized from the device, which is sized from the viewport, so the
// scale has to be recomputed whenever that chain settles: at startup, on
// resize, and after fullscreen transitions. Observing the glass covers the
// cases a resize listener misses, such as a late font or scrollbar reflow. The
// canvas never feeds back into the glass box, so this cannot loop.
new ResizeObserver(() => {
  updateCanvasScale();
}).observe(screenSlot);

updateControlState();
updateCanvasScale();
void registerOfflineWorker().then((result) => {
  pwaStatus.dataset.state = result.state;
  pwaStatus.textContent = result.message;
});
