import { describe, expect, it } from "vitest";

import {
  DOTS_PER_FRAME,
  DOTS_PER_SCANLINE,
  Ppu,
  PPU_REGISTER,
  PPU_WIDTH,
} from "../../src/core/ppu";

describe("Ppu timing and registers", () => {
  it("preserves the documented handoff registers then follows exact mode boundaries", () => {
    const ppu = new Ppu();

    expect(ppu.readRegister(PPU_REGISTER.LCDC)).toBe(0x91);
    expect(ppu.readRegister(PPU_REGISTER.STAT)).toBe(0x85);
    expect(ppu.readRegister(PPU_REGISTER.LY)).toBe(0);

    ppu.tickDots(79);
    expect([ppu.mode, ppu.lineDot]).toEqual([2, 79]);
    ppu.tickDots(1);
    expect([ppu.mode, ppu.lineDot]).toEqual([3, 80]);
    ppu.tickDots(171);
    expect([ppu.mode, ppu.lineDot]).toEqual([3, 251]);
    ppu.tickDots(1);
    expect([ppu.mode, ppu.lineDot]).toEqual([0, 252]);
    ppu.tickDots(204);
    expect([ppu.mode, ppu.ly, ppu.lineDot]).toEqual([2, 1, 0]);
  });

  it("adds object-fetch stalls only while object rendering is enabled", () => {
    const disabled = new Ppu();
    writeSprite(disabled, 0, 16, 0, 0, 0);
    disabled.tickDots(252);
    expect([disabled.mode, disabled.lineDot]).toEqual([0, 252]);

    const enabled = new Ppu();
    enabled.writeRegister(PPU_REGISTER.LCDC, 0x93);
    writeSprite(enabled, 0, 16, 0, 0, 0);
    enabled.tickDots(252);
    expect([enabled.mode, enabled.lineDot]).toEqual([3, 252]);
    enabled.tickDots(11);
    expect([enabled.mode, enabled.lineDot]).toEqual([0, 263]);
  });

  it("enters VBlank at LY 144 and wraps after exactly 70224 dots", () => {
    let vblankRequests = 0;
    const ppu = new Ppu({
      requestVBlankInterrupt: () => {
        vblankRequests += 1;
      },
    });

    ppu.tickDots(DOTS_PER_SCANLINE * 144);
    expect([ppu.mode, ppu.ly, ppu.lineDot]).toEqual([1, 144, 0]);
    expect(vblankRequests).toBe(1);
    ppu.tickDots(DOTS_PER_FRAME - DOTS_PER_SCANLINE * 144);

    expect([ppu.mode, ppu.ly, ppu.lineDot, ppu.frameCounter]).toEqual([2, 0, 0, 1]);
  });

  it("updates coincidence immediately and requests STAT only on low-to-high edges", () => {
    let statRequests = 0;
    const ppu = new Ppu({
      requestStatInterrupt: () => {
        statRequests += 1;
      },
    });
    ppu.tickDots(80);
    ppu.writeRegister(PPU_REGISTER.LYC, 1);
    ppu.writeRegister(PPU_REGISTER.STAT, 0x40);
    expect(statRequests).toBe(0);

    ppu.writeRegister(PPU_REGISTER.LYC, 0);
    expect(ppu.readRegister(PPU_REGISTER.STAT) & 0x04).toBe(0x04);
    expect(statRequests).toBe(1);
    ppu.writeRegister(PPU_REGISTER.LYC, 0);
    expect(statRequests).toBe(1);
    ppu.writeRegister(PPU_REGISTER.LYC, 1);
    ppu.writeRegister(PPU_REGISTER.LYC, 0);
    expect(statRequests).toBe(2);
  });

  it("blocks a Mode 1 STAT edge while the shared Mode 0 line remains high", () => {
    let statRequests = 0;
    const ppu = new Ppu({
      requestStatInterrupt: () => {
        statRequests += 1;
      },
    });
    ppu.tickDots(143 * DOTS_PER_SCANLINE + 80);
    ppu.writeRegister(PPU_REGISTER.STAT, 0x18);
    tickUntil(ppu, () => ppu.mode === 0 && ppu.ly === 143);
    expect(statRequests).toBe(1);
    tickUntil(ppu, () => ppu.mode === 1 && ppu.ly === 144);
    expect(statRequests).toBe(1);
  });

  it("holds the DMG spurious STAT-write value for one M-cycle", () => {
    let statRequests = 0;
    const ppu = new Ppu({
      requestStatInterrupt: () => {
        statRequests += 1;
      },
    });
    ppu.tickDots(1);

    ppu.writeRegister(PPU_REGISTER.STAT, 0x00);

    expect(statRequests).toBe(1);
    expect(ppu.readRegister(PPU_REGISTER.STAT) & 0x78).toBe(0x78);
    ppu.tickDots(3);
    expect(ppu.readRegister(PPU_REGISTER.STAT) & 0x78).toBe(0x78);
    ppu.tickDots(1);
    expect(ppu.readRegister(PPU_REGISTER.STAT) & 0x78).toBe(0x00);
  });

  it("keeps transient STAT enables active across a mode transition", () => {
    let statRequests = 0;
    const ppu = new Ppu({
      requestStatInterrupt: () => {
        statRequests += 1;
      },
    });
    ppu.writeRegister(PPU_REGISTER.LYC, 1);
    ppu.tickDots(250);
    expect(ppu.mode).toBe(3);

    ppu.writeRegister(PPU_REGISTER.STAT, 0x00);
    expect(statRequests).toBe(0);
    ppu.tickDots(2);

    expect(ppu.mode).toBe(0);
    expect(statRequests).toBe(1);
    ppu.tickDots(2);
    expect(ppu.readRegister(PPU_REGISTER.STAT) & 0x78).toBe(0x00);
  });

  it("ignores LY writes and masks STAT writes to interrupt selects", () => {
    const ppu = new Ppu();

    ppu.writeRegister(PPU_REGISTER.LY, 0x77);
    ppu.writeRegister(PPU_REGISTER.STAT, 0xff);

    expect(ppu.readRegister(PPU_REGISTER.LY)).toBe(0);
    expect(ppu.readRegister(PPU_REGISTER.STAT) & 0x78).toBe(0x78);
  });

  it("disables timing, restores memory access, and blanks the framebuffer", () => {
    const ppu = new Ppu();
    ppu.writeVram(0x8000, 0x12, false);
    ppu.tickDots(80);
    expect(ppu.readVram(0x8000, true)).toBe(0xff);
    ppu.framebuffer[0] = 3;

    ppu.writeRegister(PPU_REGISTER.LCDC, 0x11);

    expect([ppu.mode, ppu.ly, ppu.lineDot]).toEqual([0, 0, 0]);
    expect(ppu.readVram(0x8000, true)).toBe(0x12);
    expect(ppu.framebuffer[0]).toBe(0);
    ppu.tickDots(100);
    expect(ppu.lineDot).toBe(0);
  });
});

describe("Ppu scanline renderer", () => {
  it("renders unsigned BG tiles and applies BGP", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.BGP, 0xe4);
    ppu.writeVram(0x9800, 1, false);
    writeTileRow(ppu, 1, 0, 0x80, 0x00);

    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(1);
    expect(ppu.framebuffer[1]).toBe(0);
  });

  it("renders signed tile numbers relative to $9000", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x81);
    ppu.writeRegister(PPU_REGISTER.BGP, 0xe4);
    ppu.writeVram(0x9800, 0xff, false);
    ppu.writeVram(0x8ff0, 0x00, false);
    ppu.writeVram(0x8ff1, 0x80, false);

    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(2);
  });

  it("maps raw color zero through BGP when BG/window are disabled", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x90);
    ppu.writeRegister(PPU_REGISTER.BGP, 0x03);

    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(3);
  });

  it("pauses the window line counter while WX is off-screen", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0xb9);
    ppu.writeRegister(PPU_REGISTER.BGP, 0xe4);
    ppu.writeRegister(PPU_REGISTER.WY, 0);
    ppu.writeRegister(PPU_REGISTER.WX, 7);
    ppu.writeVram(0x9800, 0, false);
    ppu.writeVram(0x9c00, 1, false);
    writeTileRow(ppu, 0, 0, 0x80, 0x00);
    writeTileRow(ppu, 0, 1, 0x00, 0x80);

    renderCurrentLine(ppu);
    expect(ppu.framebuffer[0]).toBe(1);
    advanceToNextLine(ppu);
    ppu.writeRegister(PPU_REGISTER.WX, 167);
    renderCurrentLine(ppu);
    advanceToNextLine(ppu);
    ppu.writeRegister(PPU_REGISTER.WX, 7);
    renderCurrentLine(ppu);

    expect(ppu.framebuffer[2 * PPU_WIDTH]).toBe(2);
  });

  it("uses smaller X before OAM order for overlapping DMG sprites", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x93);
    ppu.writeRegister(PPU_REGISTER.OBP0, 0xe4);
    writeSolidTile(ppu, 1, 1);
    writeSolidTile(ppu, 2, 2);
    writeSprite(ppu, 0, 16, 14, 2, 0);
    writeSprite(ppu, 1, 16, 12, 1, 0);

    renderCurrentLine(ppu);

    expect(ppu.framebuffer[6]).toBe(1);
  });

  it("lets a high-priority behind-BG sprite mask a lower sprite", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x93);
    ppu.writeRegister(PPU_REGISTER.BGP, 0xe4);
    ppu.writeRegister(PPU_REGISTER.OBP0, 0xe4);
    ppu.writeVram(0x9800, 1, false);
    writeSolidTile(ppu, 1, 1);
    writeSolidTile(ppu, 2, 2);
    writeSolidTile(ppu, 3, 3);
    writeSprite(ppu, 0, 16, 8, 2, 0x80);
    writeSprite(ppu, 1, 16, 8, 3, 0x00);

    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(1);
  });

  it("counts off-screen-X sprites toward the ten-object scanline limit", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x93);
    ppu.writeRegister(PPU_REGISTER.OBP0, 0xe4);
    writeSolidTile(ppu, 1, 3);
    for (let sprite = 0; sprite < 10; sprite += 1) {
      writeSprite(ppu, sprite, 16, 0, 1, 0);
    }
    writeSprite(ppu, 10, 16, 8, 1, 0);

    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(0);
  });

  it("scans OAM entries sequentially when DMA covers only part of Mode 2", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x93);
    ppu.writeRegister(PPU_REGISTER.OBP0, 0xe4);
    writeSolidTile(ppu, 1, 1);
    writeSolidTile(ppu, 2, 2);
    writeSprite(ppu, 0, 16, 8, 1, 0);
    writeSprite(ppu, 1, 16, 8, 2, 0);

    ppu.setOamDmaState(0);
    ppu.tickDots(2);
    ppu.setOamDmaState(null);
    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(2);
  });

  it("uses the current DMA word for a Mode 3 object fetch", () => {
    const ppu = new Ppu();
    ppu.writeRegister(PPU_REGISTER.LCDC, 0x93);
    ppu.writeRegister(PPU_REGISTER.OBP0, 0xe4);
    writeSolidTile(ppu, 1, 1);
    writeSolidTile(ppu, 2, 2);
    writeSprite(ppu, 0, 16, 8, 1, 0);
    ppu.tickDots(80);

    ppu.writeOamDmaByte(4, 2);
    ppu.writeOamDmaByte(5, 0);
    ppu.setOamDmaState(4);
    ppu.tickDots(12);
    ppu.setOamDmaState(null);
    renderCurrentLine(ppu);

    expect(ppu.framebuffer[0]).toBe(2);
  });
});

function renderCurrentLine(ppu: Ppu): void {
  tickUntil(ppu, () => ppu.mode === 0);
}

function advanceToNextLine(ppu: Ppu): void {
  const currentLine = ppu.ly;
  tickUntil(ppu, () => ppu.ly !== currentLine && ppu.lineDot === 0);
}

function tickUntil(ppu: Ppu, predicate: () => boolean): void {
  for (let dots = 0; dots <= DOTS_PER_FRAME; dots += 1) {
    if (predicate()) {
      return;
    }
    ppu.tickDots(1);
  }
  throw new Error("PPU condition was not reached within one frame.");
}

function writeTileRow(ppu: Ppu, tile: number, row: number, low: number, high: number): void {
  const address = 0x8000 + tile * 16 + row * 2;
  ppu.writeVram(address, low, false);
  ppu.writeVram(address + 1, high, false);
}

function writeSolidTile(ppu: Ppu, tile: number, colorId: number): void {
  const low = (colorId & 0x01) === 0 ? 0x00 : 0xff;
  const high = (colorId & 0x02) === 0 ? 0x00 : 0xff;
  for (let row = 0; row < 8; row += 1) {
    writeTileRow(ppu, tile, row, low, high);
  }
}

function writeSprite(
  ppu: Ppu,
  index: number,
  y: number,
  x: number,
  tile: number,
  attributes: number,
): void {
  const address = 0xfe00 + index * 4;
  ppu.writeOam(address, y, false);
  ppu.writeOam(address + 1, x, false);
  ppu.writeOam(address + 2, tile, false);
  ppu.writeOam(address + 3, attributes, false);
}
