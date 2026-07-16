import { describe, expect, it } from "vitest";

import { createCartridge } from "../../src/core/cartridge";
import { JOYPAD_BUTTON } from "../../src/core/joypad";
import { Mmu } from "../../src/core/mmu";

const ROM_SIZE = 32 * 1024;

function makeCartridge() {
  const rom = new Uint8Array(ROM_SIZE);
  rom[0x0000] = 0x11;
  rom[0x3fff] = 0x22;
  rom[0x4000] = 0x33;
  rom[0x7fff] = 0x44;
  for (let address = 0x134; address <= 0x14c; address += 1) {
    rom[0x14d] = ((rom[0x14d] ?? 0) - (rom[address] ?? 0) - 1) & 0xff;
  }
  return createCartridge(rom);
}

function makeMmu(): Mmu {
  return new Mmu(makeCartridge());
}

describe("Mmu memory map", () => {
  it("maps both ROM banks and external cartridge RAM window", () => {
    const mmu = makeMmu();

    expect(mmu.peek(0x0000)).toBe(0x11);
    expect(mmu.peek(0x3fff)).toBe(0x22);
    expect(mmu.peek(0x4000)).toBe(0x33);
    expect(mmu.peek(0x7fff)).toBe(0x44);
    expect(mmu.peek(0xa000)).toBe(0xff);
    expect(mmu.peek(0xbfff)).toBe(0xff);
  });

  it.each([
    [0x8000, 0x12],
    [0x9fff, 0x23],
    [0xc000, 0x34],
    [0xdfff, 0x45],
    [0xfe00, 0x56],
    [0xfe9f, 0x67],
    [0xff50, 0x89],
    [0xff80, 0x9a],
    [0xfffe, 0xab],
  ])("round-trips writable memory boundary $%s", (address, value) => {
    const mmu = makeMmu();

    mmu.poke(address, value);

    expect(mmu.peek(address)).toBe(value);
  });

  it("zero-fills RAM that has no deterministic hardware power-up value", () => {
    const mmu = makeMmu();

    expect(mmu.peek(0x8000)).toBe(0);
    expect(mmu.peek(0x9fff)).toBe(0);
    expect(mmu.peek(0xc000)).toBe(0);
    expect(mmu.peek(0xdfff)).toBe(0);
    expect(mmu.peek(0xfe00)).toBe(0);
    expect(mmu.peek(0xfe9f)).toBe(0);
    expect(mmu.peek(0xff80)).toBe(0);
    expect(mmu.peek(0xfffe)).toBe(0);
  });

  it("mirrors C000-DDFF bidirectionally through E000-FDFF", () => {
    const mmu = makeMmu();

    mmu.poke(0xc000, 0x12);
    mmu.poke(0xddff, 0x34);
    expect(mmu.peek(0xe000)).toBe(0x12);
    expect(mmu.peek(0xfdff)).toBe(0x34);

    mmu.poke(0xe000, 0x56);
    mmu.poke(0xfdff, 0x78);
    expect(mmu.peek(0xc000)).toBe(0x56);
    expect(mmu.peek(0xddff)).toBe(0x78);
  });

  it("does not alias the non-echoed DE00-DFFF WRAM tail", () => {
    const mmu = makeMmu();

    mmu.poke(0xde00, 0x91);
    mmu.poke(0xdfff, 0x82);

    expect(mmu.peek(0xfc00)).toBe(0);
    expect(mmu.peek(0xfdff)).toBe(0);
    expect(mmu.peek(0xde00)).toBe(0x91);
    expect(mmu.peek(0xdfff)).toBe(0x82);
  });

  it("returns FF and ignores writes throughout the unusable range", () => {
    const mmu = makeMmu();

    mmu.poke(0xfea0, 0x12);
    mmu.poke(0xfeff, 0x34);

    expect(mmu.peek(0xfea0)).toBe(0xff);
    expect(mmu.peek(0xfeff)).toBe(0xff);
  });

  it.each([0xff03, 0xff08, 0xff0e, 0xff27, 0xff2f, 0xff4d, 0xff4f, 0xff51, 0xff70, 0xff7f])(
    "returns open bus and ignores writes for unmapped or CGB-only I/O $%s",
    (address) => {
      const mmu = makeMmu();

      mmu.poke(address, 0x12);

      expect(mmu.peek(address)).toBe(0xff);
    },
  );

  it("ignores writes to the ROM-only cartridge windows", () => {
    const mmu = makeMmu();

    mmu.poke(0x0000, 0xff);
    mmu.poke(0x7fff, 0xff);
    mmu.poke(0xa000, 0x55);

    expect(mmu.peek(0x0000)).toBe(0x11);
    expect(mmu.peek(0x7fff)).toBe(0x44);
    expect(mmu.peek(0xa000)).toBe(0xff);
  });
});

describe("Mmu post-boot registers", () => {
  it.each([
    [0xff00, 0xcf],
    [0xff01, 0x00],
    [0xff02, 0x7e],
    [0xff04, 0xab],
    [0xff05, 0x00],
    [0xff06, 0x00],
    [0xff07, 0xf8],
    [0xff0f, 0xe1],
    [0xff10, 0x80],
    [0xff11, 0xbf],
    [0xff12, 0xf3],
    [0xff13, 0xff],
    [0xff14, 0xbf],
    [0xff16, 0x3f],
    [0xff17, 0x00],
    [0xff18, 0xff],
    [0xff19, 0xbf],
    [0xff1a, 0x7f],
    [0xff1b, 0xff],
    [0xff1c, 0x9f],
    [0xff1d, 0xff],
    [0xff1e, 0xbf],
    [0xff20, 0xff],
    [0xff21, 0x00],
    [0xff22, 0x00],
    [0xff23, 0xbf],
    [0xff24, 0x77],
    [0xff25, 0xf3],
    [0xff26, 0xf1],
    [0xff40, 0x91],
    [0xff41, 0x85],
    [0xff42, 0x00],
    [0xff43, 0x00],
    [0xff44, 0x00],
    [0xff45, 0x00],
    [0xff46, 0xff],
    [0xff47, 0xfc],
    [0xff48, 0x00],
    [0xff49, 0x00],
    [0xff4a, 0x00],
    [0xff4b, 0x00],
    [0xffff, 0x00],
  ])("starts register $%s at its deterministic DMG hand-off value", (address, value) => {
    expect(makeMmu().peek(address)).toBe(value);
  });

  it("keeps IF upper bits high and stores only the five interrupt flags", () => {
    const mmu = makeMmu();

    mmu.poke(0xff0f, 0x00);
    expect(mmu.peek(0xff0f)).toBe(0xe0);

    mmu.poke(0xff0f, 0xff);
    expect(mmu.peek(0xff0f)).toBe(0xff);

    mmu.poke(0xff0f, 0xa5);
    expect(mmu.peek(0xff0f)).toBe(0xe5);
  });

  it("round-trips all eight IE bits independently from IF", () => {
    const mmu = makeMmu();

    mmu.poke(0xffff, 0xa5);
    mmu.poke(0xff0f, 0x12);

    expect(mmu.peek(0xffff)).toBe(0xa5);
    expect(mmu.peek(0xff0f)).toBe(0xf2);
  });
});

describe("Mmu joypad integration", () => {
  it("owns FF00, preserves bus timing, and requests joypad IF", () => {
    const mmu = makeMmu();
    mmu.poke(0xff0f, 0x00);
    mmu.poke(0xff00, 0x20);
    const cyclesBeforeRead = mmu.mCycles;

    expect(mmu.joypad.setButton(JOYPAD_BUTTON.RIGHT, true)).toBe(true);
    expect(mmu.peek(0xff00)).toBe(0xee);
    expect(mmu.peek(0xff0f) & 0x10).toBe(0x10);
    expect(mmu.read(0xff00)).toBe(0xee);
    expect(mmu.mCycles).toBe(cyclesBeforeRead + 1);
  });

  it("keeps external input live while DMA blocks the CPU FF00 bus access", () => {
    const mmu = makeMmu();
    mmu.poke(0xff0f, 0x00);
    mmu.poke(0xff00, 0x20);
    mmu.poke(0xff46, 0xc0);

    mmu.joypad.setButton(JOYPAD_BUTTON.RIGHT, true);

    expect(mmu.peek(0xff00)).toBe(0xee);
    expect(mmu.peek(0xff0f) & 0x10).toBe(0x10);
    expect(mmu.read(0xff00)).toBe(0xff);
  });

  it("times selector writes and preserves existing IF bits when they expose a held key", () => {
    const mmu = makeMmu();
    mmu.poke(0xff00, 0x30);
    mmu.poke(0xff0f, 0x01);
    mmu.joypad.setButton(JOYPAD_BUTTON.A, true);
    const cyclesBeforeWrite = mmu.mCycles;

    mmu.write(0xff00, 0x10);

    expect(mmu.mCycles).toBe(cyclesBeforeWrite + 1);
    expect(mmu.peek(0xff00)).toBe(0xde);
    expect(mmu.peek(0xff0f) & 0x1f).toBe(0x11);
  });
});

describe("Mmu serial test hook", () => {
  it("observes the debug byte but completes an internal-clock transfer after 1024 M-cycles", () => {
    const bytes: number[] = [];
    const mmu = new Mmu(makeCartridge(), { onSerialByte: (value) => bytes.push(value) });

    mmu.poke(0xff01, 0x50);
    mmu.poke(0xff02, 0x81);

    expect(bytes).toEqual([0x50]);
    expect(mmu.peek(0xff02)).toBe(0xff);
    expect(mmu.peek(0xff0f) & 0x08).toBe(0x00);
    mmu.tick(1023);
    expect(mmu.peek(0xff02) & 0x80).toBe(0x80);
    mmu.tick();
    expect(mmu.peek(0xff02)).toBe(0x7f);
    expect(mmu.peek(0xff0f) & 0x08).toBe(0x08);
  });
});

describe("Mmu timer integration", () => {
  it("advances the divider on bus accesses and internal CPU cycles", () => {
    const mmu = makeMmu();

    expect(mmu.peek(0xff04)).toBe(0xab);
    mmu.tick(12);
    expect(mmu.peek(0xff04)).toBe(0xab);
    mmu.read(0xc000);
    expect(mmu.peek(0xff04)).toBe(0xac);
  });

  it("routes timer register writes, delayed reload, and IF requests", () => {
    const mmu = makeMmu();
    mmu.poke(0xff04, 0x00);
    mmu.poke(0xff05, 0xff);
    mmu.poke(0xff06, 0x42);
    mmu.poke(0xff07, 0x05);
    mmu.poke(0xff0f, 0x00);

    mmu.tick(4);
    expect(mmu.peek(0xff05)).toBe(0x00);
    expect(mmu.peek(0xff0f) & 0x04).toBe(0x00);
    mmu.tick();
    expect(mmu.peek(0xff05)).toBe(0x42);
    expect(mmu.peek(0xff0f) & 0x04).toBe(0x04);
  });

  it("applies the DIV-write falling-edge increment through mapped I/O", () => {
    const mmu = makeMmu();
    mmu.poke(0xff05, 0x20);
    mmu.poke(0xff07, 0x05);

    mmu.poke(0xff04, 0xff);

    expect(mmu.peek(0xff04)).toBe(0x00);
    expect(mmu.peek(0xff05)).toBe(0x21);
  });

  it("resets DIV on STOP entry without advancing an M-cycle", () => {
    const mmu = makeMmu();
    mmu.poke(0xff05, 0x20);
    mmu.poke(0xff07, 0x05);

    mmu.enterStop();

    expect(mmu.peek(0xff04)).toBe(0x00);
    expect(mmu.peek(0xff05)).toBe(0x21);
    expect(mmu.mCycles).toBe(0);
  });

  it("lets a TIMA write in overflow cycle A cancel reload and IF", () => {
    const mmu = makeMmu();
    mmu.poke(0xff04, 0x00);
    mmu.poke(0xff05, 0xff);
    mmu.poke(0xff06, 0x42);
    mmu.poke(0xff07, 0x05);
    mmu.poke(0xff0f, 0x00);
    mmu.tick(3);

    mmu.write(0xff05, 0x55);
    mmu.tick();

    expect(mmu.peek(0xff05)).toBe(0x55);
    expect(mmu.peek(0xff0f) & 0x04).toBe(0x00);
  });

  it("ignores a TIMA write in reload cycle B and asserts IF", () => {
    const mmu = makeMmu();
    mmu.poke(0xff04, 0x00);
    mmu.poke(0xff05, 0xff);
    mmu.poke(0xff06, 0x42);
    mmu.poke(0xff07, 0x05);
    mmu.poke(0xff0f, 0x00);
    mmu.tick(4);

    mmu.write(0xff05, 0x55);

    expect(mmu.peek(0xff05)).toBe(0x42);
    expect(mmu.peek(0xff0f) & 0x04).toBe(0x04);
  });

  it("copies a TMA write into TIMA in reload cycle B", () => {
    const mmu = makeMmu();
    mmu.poke(0xff04, 0x00);
    mmu.poke(0xff05, 0xff);
    mmu.poke(0xff06, 0x42);
    mmu.poke(0xff07, 0x05);
    mmu.tick(4);

    mmu.write(0xff06, 0x77);

    expect(mmu.peek(0xff05)).toBe(0x77);
    expect(mmu.peek(0xff06)).toBe(0x77);
  });

  it.each([
    [0xff04, 0x00],
    [0xff07, 0x00],
  ])("does not cancel a pending reload when writing timer control $%s", (address, value) => {
    const mmu = makeMmu();
    mmu.poke(0xff04, 0x00);
    mmu.poke(0xff05, 0xff);
    mmu.poke(0xff06, 0x42);
    mmu.poke(0xff07, 0x05);
    mmu.poke(0xff0f, 0x00);
    mmu.tick(3);

    mmu.write(address, value);
    expect(mmu.peek(0xff05)).toBe(0x00);
    expect(mmu.peek(0xff0f) & 0x04).toBe(0x00);
    mmu.tick();

    expect(mmu.peek(0xff05)).toBe(0x42);
    expect(mmu.peek(0xff0f) & 0x04).toBe(0x04);
  });
});

describe("Mmu PPU bus arbitration", () => {
  it("blocks CPU VRAM in Mode 3 and OAM in Modes 2 and 3 while peek/poke remain raw", () => {
    const mmu = makeMmu();
    mmu.poke(0x8000, 0x12);
    mmu.poke(0xfe00, 0x34);

    expect(mmu.read(0xfe00)).toBe(0xff);
    expect(mmu.peek(0xfe00)).toBe(0x34);
    mmu.tick(19);
    expect(mmu.ppu.mode).toBe(3);
    expect(mmu.read(0x8000)).toBe(0xff);
    expect(mmu.read(0xfe00)).toBe(0xff);
    mmu.write(0x8000, 0x56);
    mmu.write(0xfe00, 0x78);
    expect(mmu.peek(0x8000)).toBe(0x12);
    expect(mmu.peek(0xfe00)).toBe(0x34);

    mmu.tick(39);
    expect(mmu.ppu.mode).toBe(0);
    expect(mmu.read(0x8000)).toBe(0x12);
    expect(mmu.read(0xfe00)).toBe(0x34);
  });

  it("restores CPU VRAM and OAM access immediately when LCD is disabled", () => {
    const mmu = makeMmu();
    mmu.tick(20);
    expect(mmu.ppu.mode).toBe(3);

    mmu.poke(0xff40, 0x11);
    mmu.write(0x8000, 0x12);
    mmu.write(0xfe00, 0x34);

    expect(mmu.read(0x8000)).toBe(0x12);
    expect(mmu.read(0xfe00)).toBe(0x34);
  });
});

describe("Mmu OAM DMA", () => {
  it("copies one byte per M-cycle and completes exactly on cycle 160", () => {
    const mmu = makeMmu();
    for (let index = 0; index < 160; index += 1) {
      mmu.poke(0xc000 + index, index + 1);
    }

    mmu.poke(0xff46, 0xc0);
    expect(mmu.oamDmaActive).toBe(true);
    expect(mmu.peek(0xfe00)).toBe(0x00);
    mmu.tick(159);
    expect(mmu.peek(0xfe00)).toBe(0x01);
    expect(mmu.peek(0xfe9e)).toBe(0x9f);
    expect(mmu.peek(0xfe9f)).toBe(0x00);
    expect(mmu.oamDmaActive).toBe(true);

    mmu.tick();

    expect(mmu.peek(0xfe9f)).toBe(0xa0);
    expect(mmu.oamDmaActive).toBe(false);
    expect([mmu.ppu.ly, mmu.ppu.lineDot]).toEqual([1, 184]);
  });

  it("allows only HRAM and keeps the final DMA M-cycle blocked", () => {
    const mmu = makeMmu();
    mmu.poke(0xc000, 0x5a);
    mmu.poke(0xff80, 0x7b);
    mmu.poke(0xff46, 0xc0);

    expect(mmu.read(0xff80)).toBe(0x7b);
    mmu.write(0xff80, 0x8c);
    mmu.write(0xc000, 0xaa);
    expect(mmu.peek(0xff80)).toBe(0x8c);
    expect(mmu.peek(0xc000)).toBe(0x5a);
    mmu.tick(156);
    expect(mmu.oamDmaActive).toBe(true);

    expect(mmu.read(0xc000)).toBe(0xff);
    expect(mmu.oamDmaActive).toBe(false);
    expect(mmu.read(0xc000)).toBe(0x5a);
  });

  it("stores the source page in FF46", () => {
    const mmu = makeMmu();

    mmu.poke(0xff46, 0x12);

    expect(mmu.peek(0xff46)).toBe(0x12);
  });
});

describe("Mmu serial transfer", () => {
  it("completes an internal-clock transfer after 1024 M-cycles and requests the interrupt", () => {
    const mmu = makeMmu();
    mmu.poke(0xff0f, 0x01);
    mmu.poke(0xff01, 0x5a);

    mmu.write(0xff02, 0x81);

    expect(mmu.peek(0xff01)).toBe(0x5a);
    expect(mmu.peek(0xff02)).toBe(0xff);
    expect(mmu.peek(0xff0f)).toBe(0xe1);
    mmu.tick(1024);
    expect(mmu.peek(0xff02)).toBe(0x7f);
    expect(mmu.peek(0xff0f)).toBe(0xe9);
  });

  it("does not complete an external-clock or non-started transfer", () => {
    const externalClock = makeMmu();
    externalClock.poke(0xff0f, 0);
    externalClock.poke(0xff02, 0x80);
    expect(externalClock.peek(0xff02)).toBe(0xfe);
    expect(externalClock.peek(0xff0f)).toBe(0xe0);

    const notStarted = makeMmu();
    notStarted.poke(0xff0f, 0);
    notStarted.poke(0xff02, 0x01);
    expect(notStarted.peek(0xff02)).toBe(0x7f);
    expect(notStarted.peek(0xff0f)).toBe(0xe0);
  });
});

describe("Mmu M-cycle accounting and validation", () => {
  it("charges one M-cycle for read/write and none for peek/poke", () => {
    const mmu = makeMmu();

    expect(mmu.mCycles).toBe(0);
    mmu.peek(0xc000);
    mmu.poke(0xc000, 0x12);
    expect(mmu.mCycles).toBe(0);
    expect(mmu.read(0xc000)).toBe(0x12);
    expect(mmu.mCycles).toBe(1);
    mmu.write(0xc000, 0x34);
    expect(mmu.mCycles).toBe(2);
  });

  it("accounts for explicit internal cycles", () => {
    const mmu = makeMmu();

    mmu.tick();
    mmu.tick(4);

    expect(mmu.mCycles).toBe(5);
  });

  it.each([-1, 0x10000, 1.5, Number.NaN])("rejects invalid address %s without charging a cycle", (address) => {
    const mmu = makeMmu();

    expect(() => mmu.read(address)).toThrow(RangeError);
    expect(() => mmu.write(address, 0)).toThrow(RangeError);
    expect(() => mmu.peek(address)).toThrow(RangeError);
    expect(() => mmu.poke(address, 0)).toThrow(RangeError);
    expect(mmu.mCycles).toBe(0);
  });

  it.each([-1, 0x100, 1.5, Number.NaN])("rejects invalid byte %s without charging a cycle", (value) => {
    const mmu = makeMmu();

    expect(() => mmu.write(0xc000, value)).toThrow(RangeError);
    expect(() => mmu.poke(0xc000, value)).toThrow(RangeError);
    expect(mmu.mCycles).toBe(0);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid explicit M-cycle count %s",
    (cycles) => {
      const mmu = makeMmu();

      expect(() => mmu.tick(cycles)).toThrow(RangeError);
      expect(mmu.mCycles).toBe(0);
    },
  );
});
