const result = requireElement<HTMLOutputElement>("#smoke-result");

void runSmoke();

async function runSmoke(): Promise<void> {
  try {
    const input = requireElement<HTMLInputElement>("#rom-input");
    const status = requireElement<HTMLElement>("#status");
    const panel = requireElement<HTMLElement>("#screen-panel");
    const screen = requireElement<HTMLCanvasElement>("#screen");
    const pause = requireElement<HTMLButtonElement>("#pause-toggle");
    const reset = requireElement<HTMLButtonElement>("#reset-game");
    const speed = requireElement<HTMLButtonElement>("#speed-toggle");
    const palette = requireElement<HTMLButtonElement>("#palette-toggle");
    const overlay = requireElement<HTMLButtonElement>("#overlay-toggle");
    const performanceOverlay = requireElement<HTMLOutputElement>("#performance-overlay");
    const audioStatus = requireElement<HTMLElement>("#audio-status");

    const file = new File([buildSmokeRom()], "milestone-8-smoke.gb", {
      type: "application/octet-stream",
    });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForStatus(status, "success", "is running locally");
    await waitForFrameAdvance(screen, readFrameCounter(screen), 3);

    pause.click();
    assertDataset(panel, "paused", "true");
    if (pause.textContent !== "Resume") {
      throw new Error("Pause control did not become Resume.");
    }
    const pausedFrame = readFrameCounter(screen);
    await delay(150);
    if (readFrameCounter(screen) !== pausedFrame) {
      throw new Error("Frame counter advanced while host-paused.");
    }
    pause.click();
    assertDataset(panel, "paused", "false");
    await waitForFrameAdvance(screen, pausedFrame, 2);

    const resetBefore = readResetCounter(screen);
    reset.click();
    await waitForStatus(status, "success", "reset to the DMG power-up state");
    if (readResetCounter(screen) !== resetBefore + 1) {
      throw new Error("Reset did not replace the active machine.");
    }

    speed.click();
    assertDataset(panel, "speed", "2");
    if (!audioStatus.textContent?.includes("muted at 2")) {
      throw new Error("2x speed did not report muted sound.");
    }
    speed.click();
    assertDataset(panel, "speed", "4");
    speed.click();
    assertDataset(panel, "speed", "1");

    const classicPixel = readFirstPixel(screen);
    palette.click();
    assertDataset(panel, "palette", "grayscale");
    const grayscalePixel = readFirstPixel(screen);
    if (
      classicPixel[0] === grayscalePixel[0] &&
      classicPixel[1] === grayscalePixel[1] &&
      classicPixel[2] === grayscalePixel[2]
    ) {
      throw new Error("Palette switch did not repaint the canvas.");
    }

    overlay.click();
    assertDataset(panel, "overlay", "false");
    if (!performanceOverlay.hidden || overlay.getAttribute("aria-pressed") !== "false") {
      throw new Error("Overlay control did not hide its output accessibly.");
    }
    overlay.click();
    if (performanceOverlay.hidden || overlay.getAttribute("aria-pressed") !== "true") {
      throw new Error("Overlay control did not restore its output.");
    }

    result.dataset.state = "passed";
    result.textContent =
      "Passed: load, pause/resume, reset, 1x/2x/4x policy, palette repaint, and overlay toggle.";
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown browser-smoke failure.";
    result.dataset.state = "failed";
    result.textContent = `Failed: ${message}`;
  }
}

function buildSmokeRom(): Uint8Array<ArrayBuffer> {
  const rom = new Uint8Array(32 * 1024);
  rom.set([
    0xf3, // DI
    0x18, 0xfd, // JR back to DI
  ], 0x0100);
  writeAscii(rom, 0x0134, "POLISH SMOKE");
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

function assertDataset(element: HTMLElement, key: string, expected: string): void {
  const actual = element.dataset[key];
  if (actual !== expected) {
    throw new Error(`${key} was ${actual ?? "missing"}; expected ${expected}.`);
  }
}

function readFrameCounter(canvas: HTMLCanvasElement): number {
  return readCounter(canvas, "frameCounter");
}

function readResetCounter(canvas: HTMLCanvasElement): number {
  return readCounter(canvas, "resetCounter");
}

function readCounter(canvas: HTMLCanvasElement, key: string): number {
  const value = Number(canvas.dataset[key]);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${key} was invalid: ${canvas.dataset[key] ?? "missing"}.`);
  }
  return value;
}

function readFirstPixel(canvas: HTMLCanvasElement): readonly [number, number, number] {
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas did not expose a 2D context.");
  }
  const data = context.getImageData(0, 0, 1, 1).data;
  return [data[0] ?? -1, data[1] ?? -1, data[2] ?? -1];
}

async function waitForStatus(status: HTMLElement, kind: string, text: string): Promise<void> {
  const timeoutAt = performance.now() + 5_000;
  while (performance.now() < timeoutAt) {
    if (status.dataset.kind === kind && status.textContent?.includes(text) === true) {
      return;
    }
    await delay(16);
  }
  throw new Error(`Timed out waiting for ${kind} status containing ${text}.`);
}

async function waitForFrameAdvance(
  canvas: HTMLCanvasElement,
  startingFrame: number,
  frameCount: number,
): Promise<void> {
  const timeoutAt = performance.now() + 2_500;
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

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export {};
