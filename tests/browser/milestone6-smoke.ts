import { parseCartridgeHeader } from "../../src/core/cartridge";
import { createBatterySaveKey } from "../../src/web/save-persistence";
import { IndexedDbBatterySaveStore } from "../../src/web/saves";

const result = requireElement<HTMLOutputElement>("#smoke-result");

void runSmoke();

async function runSmoke(): Promise<void> {
  const store = new IndexedDbBatterySaveStore(indexedDB);
  const directKey = "smoke:direct:indexeddb";
  const rom = buildBatteryRom();
  const saveKey = createBatterySaveKey(parseCartridgeHeader(rom));

  try {
    await verifyIndexedDbStore(store, directKey);
    await store.delete(saveKey);

    if (document.hidden) {
      markInconclusive(
        "IndexedDB round-trip passed, but the page is hidden; rerun visibly to verify the production animation-loop flush and restore flow.",
      );
      return;
    }

    const input = requireElement<HTMLInputElement>("#rom-input");
    const dropZone = requireElement<HTMLElement>("#drop-zone");
    const status = requireElement<HTMLElement>("#status");
    const screen = requireElement<HTMLCanvasElement>("#screen");
    const file = new File([rom], "battery-persistence-smoke.gb", {
      type: "application/octet-stream",
    });

    const inputTransfer = new DataTransfer();
    inputTransfer.items.add(file);
    input.files = inputTransfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForStatus(status, "success", "is running locally");
    if (status.textContent?.includes("Battery save restored.") === true) {
      throw new Error("A cleared battery-save key was unexpectedly restored.");
    }
    await waitForFrameAdvance(screen, readFrameCounter(screen), 2);
    if ((await store.load(saveKey)) !== null) {
      throw new Error("Battery RAM was stored before the final-flush path could be exercised.");
    }

    const dropTransfer = new DataTransfer();
    dropTransfer.items.add(file);
    dropZone.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dropTransfer,
      }),
    );
    await waitForStatus(status, "success", "Battery save restored.");
    await waitForFrameAdvance(screen, readFrameCounter(screen), 2);
    assertCanvasIsDark(screen);
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    await waitForSavedByte(store, saveKey, 0x43);

    const secondDropTransfer = new DataTransfer();
    secondDropTransfer.items.add(file);
    dropZone.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: secondDropTransfer,
      }),
    );
    await waitForStatus(status, "success", "Battery save restored.");
    await waitForFrameAdvance(screen, readFrameCounter(screen), 2);
    await waitForSavedByte(store, saveKey, 0x42);

    result.dataset.state = "passed";
    result.textContent =
      "Passed: IndexedDB clone isolation, awaited final flush on ROM replacement, drag/drop restore, restored RAM affecting execution, pagehide flush, and periodic dirty-RAM flush.";
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown browser-smoke failure.";
    result.dataset.state = "failed";
    result.textContent = `Failed: ${message}`;
  } finally {
    await Promise.allSettled([store.delete(directKey), store.delete(saveKey)]);
    store.close();
  }
}

async function verifyIndexedDbStore(
  store: IndexedDbBatterySaveStore,
  key: string,
): Promise<void> {
  await store.delete(key);
  if ((await store.load(key)) !== null) {
    throw new Error("Deleted IndexedDB key still returned a value.");
  }

  const original = new Uint8Array([1, 2, 3, 4]);
  await store.save(key, original);
  original[0] = 0xff;
  const firstLoad = await store.load(key);
  if (firstLoad === null || firstLoad[0] !== 1 || firstLoad[3] !== 4) {
    throw new Error("IndexedDB save did not isolate its input buffer.");
  }
  firstLoad[1] = 0xee;
  const secondLoad = await store.load(key);
  if (secondLoad === null || secondLoad[1] !== 2) {
    throw new Error("IndexedDB load did not return an isolated buffer.");
  }
}

function buildBatteryRom(): Uint8Array<ArrayBuffer> {
  const rom = new Uint8Array(64 * 1024);
  rom[0x0100] = 0xc3; // JP $0150
  rom[0x0101] = 0x50;
  rom[0x0102] = 0x01;
  rom.set(
    [
      0xf3, // DI
      0x3e, 0x0a, // LD A,$0A
      0xea, 0x00, 0x00, // LD ($0000),A: enable cartridge RAM
      0xfa, 0x00, 0xa0, // LD A,($A000)
      0xfe, 0x42, // CP $42
      0x28, 0x07, // JR Z,restored
      0x3e, 0x42, // LD A,$42
      0xea, 0x00, 0xa0, // LD ($A000),A
      0x18, 0xfe, // fresh: JR fresh
      0x3e, 0xff, // restored: LD A,$FF
      0xe0, 0x47, // LDH ($47),A: color zero becomes shade 3
      0x3e, 0x43, // LD A,$43
      0xea, 0x00, 0xa0, // LD ($A000),A: exercise periodic dirty flush
      0x18, 0xfe, // JR restored-loop
    ],
    0x0150,
  );
  writeAscii(rom, 0x0134, "BATTERY SMOKE");
  rom[0x0147] = 0x13; // MBC3 + RAM + battery
  rom[0x0148] = 0x01; // 64 KiB ROM
  rom[0x0149] = 0x02; // 8 KiB RAM
  rom[0x014d] = computeHeaderChecksum(rom);
  const globalChecksum = computeGlobalChecksum(rom);
  rom[0x014e] = globalChecksum >> 8;
  rom[0x014f] = globalChecksum & 0xff;
  return rom;
}

function computeHeaderChecksum(rom: Uint8Array): number {
  let checksum = 0;
  for (let address = 0x0134; address <= 0x014c; address += 1) {
    checksum = (checksum - (rom[address] ?? 0) - 1) & 0xff;
  }
  return checksum;
}

function computeGlobalChecksum(rom: Uint8Array): number {
  let checksum = 0;
  for (let address = 0; address < rom.length; address += 1) {
    if (address !== 0x014e && address !== 0x014f) {
      checksum = (checksum + (rom[address] ?? 0)) & 0xffff;
    }
  }
  return checksum;
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    target[offset + index] = text.charCodeAt(index);
  }
}

async function waitForSavedByte(
  store: IndexedDbBatterySaveStore,
  key: string,
  expected: number,
): Promise<void> {
  const timeoutAt = performance.now() + 5_000;
  while (performance.now() < timeoutAt) {
    const saved = await store.load(key);
    if (saved?.[0] === expected) {
      return;
    }
    await delay(50);
  }
  throw new Error(`Timed out waiting for battery byte $${expected.toString(16).toUpperCase()}.`);
}

async function waitForStatus(status: HTMLElement, kind: string, text: string): Promise<void> {
  const timeoutAt = performance.now() + 5_000;
  while (performance.now() < timeoutAt) {
    if (status.dataset.kind === kind && status.textContent?.includes(text) === true) {
      return;
    }
    await delay(16);
  }
  throw new Error(
    `Timed out waiting for ${kind} status containing ${text}: ${status.textContent ?? "no status"}`,
  );
}

async function waitForFrameAdvance(
  canvas: HTMLCanvasElement,
  startingFrame: number,
  frameCount: number,
): Promise<void> {
  const timeoutAt = performance.now() + 2_500;
  while (readFrameCounter(canvas) - startingFrame < frameCount && performance.now() < timeoutAt) {
    await delay(16);
  }
  if (readFrameCounter(canvas) - startingFrame < frameCount) {
    throw new Error(`Canvas did not advance by ${frameCount.toString()} frames.`);
  }
}

function assertCanvasIsDark(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas did not expose a 2D context.");
  }
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset] !== 8 || pixels[offset + 1] !== 24 || pixels[offset + 2] !== 32) {
      throw new Error("Restored RAM did not select the expected dark framebuffer.");
    }
  }
}

function readFrameCounter(canvas: HTMLCanvasElement): number {
  const value = Number(canvas.dataset.frameCounter);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Canvas frame counter was invalid: ${canvas.dataset.frameCounter ?? "missing"}.`);
  }
  return value;
}

function requireElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (element === null) {
    throw new Error(`Required element ${selector} was not found.`);
  }
  return element;
}

function markInconclusive(message: string): void {
  result.dataset.state = "inconclusive";
  result.textContent = `Inconclusive: ${message}`;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export {};
