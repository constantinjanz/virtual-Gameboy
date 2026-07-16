import {
  CartridgeError,
  createCartridge,
  parseCartridgeHeader,
} from "../core/cartridge";
import type {
  CartridgeHeader,
  CartridgeSizeDescriptor,
} from "../core/types";
import "./styles.css";

type StatusKind = "neutral" | "success" | "warning" | "error";

const HEADER_MINIMUM_BYTES = 0x150;
const MAXIMUM_ROM_BYTES = 8 * 1024 * 1024;
let latestInspectionId = 0;

const app = document.querySelector<HTMLElement>("#app");
if (app === null) {
  throw new Error("Application root #app was not found.");
}

app.innerHTML = `
  <section class="shell">
    <p class="eyebrow">Milestone 1 · Cartridge inspector</p>
    <h1>Virtual Game Boy</h1>
    <p class="intro">
      Drop a Game Boy ROM to inspect its cartridge header locally. The file never
      leaves this browser.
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
    <p class="status" id="status" data-kind="neutral" role="status" aria-live="polite">
      Waiting for a ROM.
    </p>
    <section class="details" id="details" hidden aria-live="polite"></section>
  </section>
`;

const dropZone = requireElement<HTMLElement>("#drop-zone");
const romInput = requireElement<HTMLInputElement>("#rom-input");
const status = requireElement<HTMLElement>("#status");
const details = requireElement<HTMLElement>("#details");

function requireElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (element === null) {
    throw new Error(`Required element ${selector} was not found.`);
  }
  return element;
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
  return `${descriptor.name} · ${descriptor.banks.toString()} ${bankLabel} (${code}${provenance})`;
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
    `${hexadecimal(header.headerChecksum.stored)} stored · ${hexadecimal(header.headerChecksum.computed)} computed · ${header.headerChecksum.valid ? "valid" : "invalid"}`,
  );

  details.replaceChildren(heading, list);
  details.hidden = false;
}

function cartridgeStatus(rom: Uint8Array, header: CartridgeHeader): void {
  if (!header.headerChecksum.valid) {
    setStatus("Header inspected, but its checksum is invalid. Cartridge creation was refused.", "error");
    return;
  }

  try {
    createCartridge(rom);
    setStatus("Header checksum passed. The ROM-only cartridge mapping is ready.", "success");
  } catch (error: unknown) {
    if (error instanceof CartridgeError && error.code === "UNSUPPORTED_CARTRIDGE_TYPE") {
      setStatus(`Header checksum passed. ${header.cartridgeType.name} is not implemented yet.`, "warning");
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown cartridge error.";
    setStatus(`Header inspected, but the cartridge could not be created: ${message}`, "error");
  }
}

async function inspectFile(file: File): Promise<void> {
  const inspectionId = ++latestInspectionId;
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
    setStatus(
      `${file.name} is larger than the documented 8 MiB Game Boy ROM limit.`,
      "error",
    );
    return;
  }

  setStatus(`Reading ${file.name}…`, "neutral");
  try {
    const rom = new Uint8Array(await file.arrayBuffer());
    if (inspectionId !== latestInspectionId) {
      return;
    }
    const header = parseCartridgeHeader(rom);
    renderHeader(file.name, header);
    cartridgeStatus(rom, header);
  } catch (error: unknown) {
    if (inspectionId !== latestInspectionId) {
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown file error.";
    setStatus(`Could not inspect ${file.name}: ${message}`, "error");
  }
}

romInput.addEventListener("change", () => {
  const file = romInput.files?.item(0);
  if (file !== null && file !== undefined) {
    void inspectFile(file);
  }
});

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
    void inspectFile(file);
  }
});
