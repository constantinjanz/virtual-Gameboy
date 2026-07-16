import { JOYPAD_BUTTON } from "../../src/core/joypad";
import { attachKeyboardInput } from "../../src/web/input";

const ACID2_ROM_URL = "/tests/roms/dmg-acid2/dmg-acid2.gb";
const EXPECTED_ACID2_BYTES = 32 * 1024;
const FRAME_COUNT_TO_MEASURE = 60;
const MINIMUM_ACCEPTABLE_FPS = 58;
const MAXIMUM_ACCEPTABLE_FPS = 62;

const result = requireElement<HTMLOutputElement>("#smoke-result");

void runSmoke();

async function runSmoke(): Promise<void> {
  try {
    await verifyKeyboardAdapter();
    if (document.hidden) {
      markInconclusive(
        "Keyboard adapter checks passed, but the page is hidden; rerun this smoke in a visible tab to verify animation and cadence.",
      );
      return;
    }

    const response = await fetch(ACID2_ROM_URL);
    if (!response.ok) {
      throw new Error(`ROM fixture request failed with HTTP ${response.status.toString()}.`);
    }
    const acid2Bytes = await response.arrayBuffer();
    if (acid2Bytes.byteLength !== EXPECTED_ACID2_BYTES) {
      throw new Error(`dmg-acid2 fixture was ${acid2Bytes.byteLength.toString()} bytes.`);
    }

    const input = requireElement<HTMLInputElement>("#rom-input");
    const dropZone = requireElement<HTMLElement>("#drop-zone");
    const status = requireElement<HTMLElement>("#status");
    const screenPanel = requireElement<HTMLElement>("#screen-panel");
    const screen = requireElement<HTMLCanvasElement>("#screen");

    const inputFile = new File([acid2Bytes], "dmg-acid2-input.gb", {
      type: "application/octet-stream",
    });
    const inputTransfer = new DataTransfer();
    inputTransfer.items.add(inputFile);
    input.files = inputTransfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForSuccessfulLoad(status, inputFile.name);
    input.focus();
    input.dispatchEvent(new Event("cancel"));
    if (document.activeElement === input) {
      throw new Error("Canceling the ROM chooser left gameplay focus on the file input.");
    }
    await waitForFrameAdvance(screen, readFrameCounter(screen), 8);
    assertDisplayGeometry(screenPanel, screen);
    assertCanvasHasMultipleShades(screen);

    const stopFile = new File([buildStopWakeRom()], "joypad-stop-smoke.gb", {
      type: "application/octet-stream",
    });
    const dropTransfer = new DataTransfer();
    dropTransfer.items.add(stopFile);
    dropZone.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dropTransfer,
      }),
    );
    await waitForStatus(status, "warning", "entered STOP");
    const stoppedFrame = readFrameCounter(screen);
    await delay(document.hidden ? 1_500 : 100);
    if (readFrameCounter(screen) !== stoppedFrame) {
      throw new Error("Frame counter advanced while the synthetic ROM was stopped.");
    }

    const keyDown = new KeyboardEvent("keydown", {
      code: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    if (window.dispatchEvent(keyDown)) {
      throw new Error("Mapped gameplay keydown was not captured.");
    }
    await waitForStatus(status, "success", "resumed after joypad input");
    await waitForFrameAdvance(screen, stoppedFrame, 2);
    assertCanvasIsDark(screen);

    const keyUp = new KeyboardEvent("keyup", {
      code: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    if (window.dispatchEvent(keyUp)) {
      throw new Error("Active gameplay keyup was not captured.");
    }

    const measuredFps = await measureEmulatedCadence(screen);
    assertDisplayGeometry(screenPanel, screen);

    if (measuredFps === null) {
      markInconclusive("The page became hidden before cadence could be sampled; rerun in a visible tab.");
      return;
    }
    result.dataset.state = "passed";
    result.textContent =
      `Passed: keyboard mapping/lifecycle, file input, drag/drop, STOP wake, visible post-input rendering, and ${measuredFps.toFixed(1)} measured fps.`;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown browser-smoke failure.";
    result.dataset.state = "failed";
    result.textContent = `Failed: ${message}`;
  }
}

async function verifyKeyboardAdapter(): Promise<void> {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.srcdoc = "<!doctype html><html><body></body></html>";
  const loaded = new Promise<void>((resolve) => {
    frame.addEventListener("load", () => resolve(), { once: true });
  });
  document.body.append(frame);
  await loaded;

  const frameWindow = frame.contentWindow;
  if (frameWindow === null) {
    throw new Error("Keyboard smoke iframe did not expose a window.");
  }

  const states: number[] = [];
  const keyboard = attachKeyboardInput(frameWindow, (state) => states.push(state));
  const dispatch = (
    type: "keydown" | "keyup",
    code: string,
    init: KeyboardEventInit = {},
    target: EventTarget = frameWindow,
  ): boolean =>
    target.dispatchEvent(
      new KeyboardEvent(type, {
        code,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );

  for (const [code, expected] of [
    ["ArrowRight", JOYPAD_BUTTON.RIGHT],
    ["ArrowLeft", JOYPAD_BUTTON.LEFT],
    ["ArrowUp", JOYPAD_BUTTON.UP],
    ["ArrowDown", JOYPAD_BUTTON.DOWN],
    ["KeyZ", JOYPAD_BUTTON.B],
    ["KeyX", JOYPAD_BUTTON.A],
    ["Enter", JOYPAD_BUTTON.START],
    ["ShiftLeft", JOYPAD_BUTTON.SELECT],
  ] as const) {
    assertCaptured(dispatch("keydown", code), `${code} mapping keydown`);
    assertState(keyboard.state, expected, `${code} mapping`);
    assertCaptured(dispatch("keyup", code), `${code} mapping keyup`);
    assertState(keyboard.state, 0, `${code} release`);
  }

  assertCaptured(dispatch("keydown", "ArrowRight"), "ArrowRight keydown");
  assertState(keyboard.state, JOYPAD_BUTTON.RIGHT, "ArrowRight mapping");
  const callbacksAfterRight = states.length;
  assertCaptured(dispatch("keydown", "ArrowRight", { repeat: true }), "repeat keydown");
  if (states.length !== callbacksAfterRight) {
    throw new Error("Repeated keydown emitted a duplicate joypad state.");
  }

  assertCaptured(dispatch("keydown", "ShiftLeft"), "left Shift keydown");
  assertCaptured(dispatch("keydown", "ShiftRight"), "right Shift keydown");
  assertState(
    keyboard.state,
    JOYPAD_BUTTON.RIGHT | JOYPAD_BUTTON.SELECT,
    "dual Shift mapping",
  );
  assertCaptured(dispatch("keyup", "ShiftLeft"), "left Shift keyup");
  assertState(
    keyboard.state,
    JOYPAD_BUTTON.RIGHT | JOYPAD_BUTTON.SELECT,
    "remaining Shift mapping",
  );
  assertCaptured(dispatch("keyup", "ShiftRight"), "right Shift keyup");
  assertCaptured(dispatch("keyup", "ArrowRight"), "ArrowRight keyup");
  assertState(keyboard.state, 0, "released keyboard state");

  if (!dispatch("keydown", "KeyQ")) {
    throw new Error("Unmapped keydown was captured.");
  }
  for (const modifier of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
  ] as const) {
    if (!dispatch("keydown", "KeyX", modifier)) {
      throw new Error("Modified gameplay keydown was captured.");
    }
  }
  if (!dispatch("keydown", "KeyX", { repeat: true })) {
    throw new Error("An untracked modified-key repeat was captured.");
  }
  assertState(keyboard.state, 0, "ignored keyboard state");

  const textInput = frameWindow.document.createElement("input");
  textInput.type = "text";
  frameWindow.document.body.append(textInput);
  if (!dispatch("keydown", "KeyX", {}, textInput)) {
    throw new Error("Gameplay key was captured inside a text input.");
  }

  const fileInput = frameWindow.document.createElement("input");
  fileInput.type = "file";
  frameWindow.document.body.append(fileInput);
  if (!dispatch("keydown", "Enter", {}, fileInput)) {
    throw new Error("Enter was captured while the ROM chooser had focus.");
  }
  assertState(keyboard.state, 0, "file-input protected state");

  assertCaptured(dispatch("keydown", "KeyZ"), "blur setup keydown");
  frameWindow.dispatchEvent(new Event("blur"));
  assertState(keyboard.state, 0, "blur release");

  assertCaptured(dispatch("keydown", "KeyZ"), "visibility setup keydown");
  Object.defineProperty(frameWindow.document, "visibilityState", {
    configurable: true,
    value: "hidden",
  });
  frameWindow.document.dispatchEvent(new Event("visibilitychange"));
  assertState(keyboard.state, 0, "visibility release");

  const callbacksBeforeDispose = states.length;
  keyboard.dispose();
  if (!dispatch("keydown", "ArrowDown")) {
    throw new Error("Disposed keyboard adapter still captured input.");
  }
  if (states.length !== callbacksBeforeDispose || keyboard.state !== 0) {
    throw new Error("Disposed keyboard adapter still changed state.");
  }
  frame.remove();
}

function buildStopWakeRom(): Uint8Array<ArrayBuffer> {
  const rom = new Uint8Array(32 * 1024);
  const program = [
    0xf3, // DI
    0x3e, 0x20, // LD A,$20: select direction keys
    0xe0, 0x00, // LDH ($00),A
    0x10, 0x00, // STOP padding byte
    0x3e, 0xff, // LD A,$FF
    0xe0, 0x47, // LDH ($47),A: map BG color zero to shade 3
    0x18, 0xfe, // JR to itself
  ];
  rom.set(program, 0x0100);
  writeAscii(rom, 0x0134, "INPUT STOP");
  rom[0x0147] = 0x00;
  rom[0x0148] = 0x00;
  rom[0x0149] = 0x00;

  let checksum = 0;
  for (let address = 0x0134; address <= 0x014c; address += 1) {
    checksum = (checksum - (rom[address] ?? 0) - 1) & 0xff;
  }
  rom[0x014d] = checksum;
  return rom;
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    target[offset + index] = text.charCodeAt(index);
  }
}

function requireElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (element === null) {
    throw new Error(`Required element ${selector} was not found.`);
  }
  return element;
}

function assertCaptured(dispatchResult: boolean, label: string): void {
  if (dispatchResult) {
    throw new Error(`${label} was not captured.`);
  }
}

function assertState(actual: number, expected: number, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label} was ${actual.toString()}, expected ${expected.toString()}.`);
  }
}

function markInconclusive(message: string): void {
  result.dataset.state = "inconclusive";
  result.textContent = `Inconclusive: ${message}`;
}

async function waitForSuccessfulLoad(status: HTMLElement, fileName: string): Promise<void> {
  await waitForStatus(status, "success", fileName);
}

async function waitForStatus(
  status: HTMLElement,
  kind: string,
  text: string,
): Promise<void> {
  const timeoutAt = performance.now() + (document.hidden ? 12_000 : 5_000);
  while (performance.now() < timeoutAt) {
    if (status.dataset.kind === kind && status.textContent?.includes(text) === true) {
      return;
    }
    await delay(16);
  }
  throw new Error(`Timed out waiting for ${kind} status containing ${text}: ${status.textContent ?? "no status"}`);
}

async function waitForFrameAdvance(
  canvas: HTMLCanvasElement,
  startingFrame: number,
  frameCount: number,
): Promise<void> {
  const timeoutAt = performance.now() + (document.hidden ? 12_000 : 2_500);
  while (
    readFrameCounter(canvas) - startingFrame < frameCount &&
    performance.now() < timeoutAt
  ) {
    await delay(16);
  }
  if (readFrameCounter(canvas) - startingFrame < frameCount) {
    throw new Error(`Canvas did not advance by ${frameCount.toString()} frames.`);
  }
}

function assertDisplayGeometry(panel: HTMLElement, canvas: HTMLCanvasElement): void {
  if (panel.hidden) {
    throw new Error("Display panel remained hidden after loading a ROM.");
  }
  if (canvas.width !== 160 || canvas.height !== 144) {
    throw new Error(`Canvas backing size was ${canvas.width.toString()}x${canvas.height.toString()}.`);
  }
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width % 160 !== 0 || bounds.height % 144 !== 0) {
    throw new Error(`Canvas CSS size was ${bounds.width.toString()}x${bounds.height.toString()}.`);
  }
}

function assertCanvasHasMultipleShades(canvas: HTMLCanvasElement): void {
  const pixels = readCanvasPixels(canvas);
  const firstRed = pixels[0];
  if (firstRed === undefined) {
    throw new Error("Canvas pixel buffer was empty.");
  }
  for (let offset = 4; offset < pixels.length; offset += 4) {
    if (pixels[offset] !== firstRed) {
      return;
    }
  }
  throw new Error("dmg-acid2 output remained a single shade.");
}

function assertCanvasIsDark(canvas: HTMLCanvasElement): void {
  const pixels = readCanvasPixels(canvas);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset] !== 8 || pixels[offset + 1] !== 24 || pixels[offset + 2] !== 32) {
      throw new Error("Synthetic ROM did not render the expected dark post-input frame.");
    }
  }
}

function readCanvasPixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas did not expose a 2D context.");
  }
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

async function measureEmulatedCadence(canvas: HTMLCanvasElement): Promise<number | null> {
  if (document.hidden) {
    return null;
  }
  const startingFrame = readFrameCounter(canvas);
  const startedAt = performance.now();
  const timeoutAt = startedAt + 2_500;
  while (
    readFrameCounter(canvas) - startingFrame < FRAME_COUNT_TO_MEASURE &&
    performance.now() < timeoutAt
  ) {
    await delay(16);
    if (document.hidden) {
      return null;
    }
  }
  const frames = readFrameCounter(canvas) - startingFrame;
  if (frames < FRAME_COUNT_TO_MEASURE) {
    throw new Error(`Only ${frames.toString()} frames completed during the cadence sample.`);
  }
  const elapsedSeconds = (performance.now() - startedAt) / 1_000;
  const fps = frames / elapsedSeconds;
  if (fps < MINIMUM_ACCEPTABLE_FPS) {
    throw new Error(`Emulation cadence was ${fps.toFixed(1)} fps.`);
  }
  if (fps > MAXIMUM_ACCEPTABLE_FPS) {
    throw new Error(`Emulation cadence was implausibly high at ${fps.toFixed(1)} fps.`);
  }
  return fps;
}

function readFrameCounter(canvas: HTMLCanvasElement): number {
  const value = Number(canvas.dataset.frameCounter);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Canvas frame counter was invalid: ${canvas.dataset.frameCounter ?? "missing"}.`);
  }
  return value;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export {};
