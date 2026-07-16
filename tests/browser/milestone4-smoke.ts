const ROM_URL = "/tests/roms/dmg-acid2/dmg-acid2.gb";
const EXPECTED_ROM_BYTES = 32 * 1024;
const FRAME_COUNT_TO_MEASURE = 60;
const MINIMUM_ACCEPTABLE_FPS = 58;

const result = requireElement<HTMLOutputElement>("#smoke-result");

void runSmoke();

async function runSmoke(): Promise<void> {
  try {
    const response = await fetch(ROM_URL);
    if (!response.ok) {
      throw new Error(`ROM fixture request failed with HTTP ${response.status.toString()}.`);
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== EXPECTED_ROM_BYTES) {
      throw new Error(`ROM fixture was ${bytes.byteLength.toString()} bytes.`);
    }

    const input = requireElement<HTMLInputElement>("#rom-input");
    const dropZone = requireElement<HTMLElement>("#drop-zone");
    const status = requireElement<HTMLElement>("#status");
    const screenPanel = requireElement<HTMLElement>("#screen-panel");
    const screen = requireElement<HTMLCanvasElement>("#screen");

    const inputFile = new File([bytes], "dmg-acid2-input.gb", {
      type: "application/octet-stream",
    });
    const inputTransfer = new DataTransfer();
    inputTransfer.items.add(inputFile);
    input.files = inputTransfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForSuccessfulLoad(status, inputFile.name);
    assertDisplayGeometry(screenPanel, screen);

    const droppedFile = new File([bytes], "dmg-acid2-dropped.gb", {
      type: "application/octet-stream",
    });
    const dropTransfer = new DataTransfer();
    dropTransfer.items.add(droppedFile);
    dropZone.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dropTransfer,
      }),
    );
    await waitForSuccessfulLoad(status, droppedFile.name);
    const measuredFps = await measureEmulatedCadence(screen);
    assertDisplayGeometry(screenPanel, screen);
    assertCanvasHasMultipleShades(screen);

    result.dataset.state = "passed";
    result.textContent =
      `Passed: file input, drag/drop, live 160x144 canvas, integer scaling, multi-shade output, and ${measuredFps.toFixed(1)} measured fps.`;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown browser-smoke failure.";
    result.dataset.state = "failed";
    result.textContent = `Failed: ${message}`;
  }
}

function requireElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (element === null) {
    throw new Error(`Required element ${selector} was not found.`);
  }
  return element;
}

async function waitForSuccessfulLoad(status: HTMLElement, fileName: string): Promise<void> {
  const timeoutAt = performance.now() + 5_000;
  while (performance.now() < timeoutAt) {
    if (status.dataset.kind === "success" && status.textContent?.includes(fileName) === true) {
      return;
    }
    await waitForAnimationFrames(1);
  }
  throw new Error(`Timed out loading ${fileName}: ${status.textContent ?? "no status"}`);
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
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas did not expose a 2D context.");
  }
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const firstRed = pixels[0];
  if (firstRed === undefined) {
    throw new Error("Canvas pixel buffer was empty.");
  }
  for (let offset = 4; offset < pixels.length; offset += 4) {
    if (pixels[offset] !== firstRed) {
      return;
    }
  }
  throw new Error("Canvas remained a single shade after the cadence sample.");
}

async function measureEmulatedCadence(canvas: HTMLCanvasElement): Promise<number> {
  const startingFrame = readFrameCounter(canvas);
  const startedAt = performance.now();
  const timeoutAt = startedAt + 2_500;
  let currentFrame = startingFrame;
  while (currentFrame - startingFrame < FRAME_COUNT_TO_MEASURE && performance.now() < timeoutAt) {
    await waitForAnimationFrames(1);
    currentFrame = readFrameCounter(canvas);
  }
  const frames = currentFrame - startingFrame;
  const elapsedSeconds = (performance.now() - startedAt) / 1_000;
  const fps = frames / elapsedSeconds;
  if (frames < FRAME_COUNT_TO_MEASURE) {
    throw new Error(`Only ${frames.toString()} emulated frames completed during the cadence sample.`);
  }
  if (fps < MINIMUM_ACCEPTABLE_FPS) {
    throw new Error(`Emulation cadence was ${fps.toFixed(1)} fps.`);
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

function waitForAnimationFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let remaining = count;
    const advance = (): void => {
      remaining -= 1;
      if (remaining === 0) {
        resolve();
        return;
      }
      requestAnimationFrame(advance);
    };
    requestAnimationFrame(advance);
  });
}

export {};
