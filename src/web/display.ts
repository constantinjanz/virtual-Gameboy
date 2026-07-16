export type DisplayPaletteName = "classic" | "grayscale";

export type DisplayPalette = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

export const DISPLAY_PALETTE_NAMES: readonly DisplayPaletteName[] = [
  "classic",
  "grayscale",
];

export const DISPLAY_PALETTES: Readonly<Record<DisplayPaletteName, DisplayPalette>> = {
  classic: [
    [224, 248, 208],
    [136, 192, 112],
    [52, 104, 86],
    [8, 24, 32],
  ],
  grayscale: [
    [255, 255, 255],
    [170, 170, 170],
    [85, 85, 85],
    [0, 0, 0],
  ],
};

export function nextDisplayPalette(current: DisplayPaletteName): DisplayPaletteName {
  return current === "classic" ? "grayscale" : "classic";
}

export function paintPaletteIndices(
  framebuffer: Uint8Array,
  rgba: Uint8ClampedArray,
  palette: DisplayPalette,
): void {
  if (rgba.length !== framebuffer.length * 4) {
    throw new RangeError(
      `RGBA target has ${rgba.length.toString()} bytes; expected ${(framebuffer.length * 4).toString()}.`,
    );
  }
  for (let pixel = 0; pixel < framebuffer.length; pixel += 1) {
    const shade = framebuffer[pixel];
    const color = shade === undefined ? undefined : palette[shade];
    if (color === undefined) {
      throw new RangeError(`Framebuffer shade at pixel ${pixel.toString()} is invalid.`);
    }
    const output = pixel * 4;
    rgba[output] = color[0];
    rgba[output + 1] = color[1];
    rgba[output + 2] = color[2];
    rgba[output + 3] = 0xff;
  }
}
