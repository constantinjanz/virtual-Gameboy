const ROM_ONLY_SIZE = 32 * 1024;

function requireElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (element === null) {
    throw new Error(`Smoke-test element ${selector} was not found.`);
  }
  return element;
}

function makeFakeRom(fileName: string): File {
  const rom = new Uint8Array(ROM_ONLY_SIZE);
  const title = "SMOKE TEST";
  for (let index = 0; index < title.length; index += 1) {
    rom[0x134 + index] = title.charCodeAt(index);
  }
  rom[0x147] = 0x00;
  rom[0x148] = 0x00;
  rom[0x149] = 0x00;

  let checksum = 0;
  for (let address = 0x134; address <= 0x14c; address += 1) {
    const value = rom[address];
    if (value === undefined) {
      throw new Error("Fake smoke-test ROM is missing a header byte.");
    }
    checksum = (checksum - value - 1) & 0xff;
  }
  rom[0x14d] = checksum;
  return new File([rom], fileName, { type: "application/octet-stream" });
}

function transferFor(file: File): DataTransfer {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  return transfer;
}

const controls = requireElement<HTMLElement>("#smoke-controls");
const inputButton = document.createElement("button");
inputButton.type = "button";
inputButton.textContent = "Inject file-input ROM";
inputButton.dataset.testid = "inject-input";

const dropButton = document.createElement("button");
dropButton.type = "button";
dropButton.textContent = "Inject dropped ROM";
dropButton.dataset.testid = "inject-drop";

controls.append(inputButton, dropButton);

inputButton.addEventListener("click", () => {
  const input = requireElement<HTMLInputElement>("#rom-input");
  input.files = transferFor(makeFakeRom("file-input-smoke.gb")).files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});

dropButton.addEventListener("click", () => {
  const dropZone = requireElement<HTMLElement>("#drop-zone");
  dropZone.dispatchEvent(
    new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: transferFor(makeFakeRom("drop-smoke.gb")),
    }),
  );
});
