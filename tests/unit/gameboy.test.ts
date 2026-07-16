import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

function makeRom(program: readonly number[] = [0x00]): Uint8Array {
  const rom = new Uint8Array(32 * 1024);
  rom.set(program, 0x100);
  for (let address = 0x134; address <= 0x14c; address += 1) {
    const value = rom[address];
    if (value === undefined) {
      throw new Error("Fake ROM header is truncated.");
    }
    rom[0x14d] = ((rom[0x14d] ?? 0) - value - 1) & 0xff;
  }
  return rom;
}

describe("GameBoy", () => {
  it("wires a cartridge, MMU, and post-boot CPU without browser dependencies", () => {
    const gameBoy = GameBoy.fromRom(makeRom());

    expect(gameBoy.cpu.pc).toBe(0x100);
    expect(gameBoy.stepInstruction()).toBe(1);
    expect(gameBoy.cpu.pc).toBe(0x101);
    expect(gameBoy.mmu.mCycles).toBe(1);
  });

  it("resets and freezes DIV in STOP, then resumes it after an explicit wake", () => {
    const gameBoy = GameBoy.fromRom(makeRom([0x10, 0x00, ...new Array<number>(64).fill(0x00)]));
    gameBoy.mmu.poke(0xff05, 0x20);
    gameBoy.mmu.poke(0xff07, 0x07);

    expect(gameBoy.stepInstruction()).toBe(1);
    expect(gameBoy.cpu.stopped).toBe(true);
    expect(gameBoy.mmu.peek(0xff04)).toBe(0x00);
    expect(gameBoy.mmu.peek(0xff05)).toBe(0x21);
    expect(gameBoy.stepInstruction()).toBe(0);
    expect(gameBoy.mmu.peek(0xff04)).toBe(0x00);

    gameBoy.cpu.wakeFromStop();
    for (let instruction = 0; instruction < 64; instruction += 1) {
      gameBoy.stepInstruction();
    }
    expect(gameBoy.mmu.peek(0xff04)).toBe(0x01);
  });

  it("runs an exact 70224-dot PPU frame for one-M-cycle instructions", () => {
    const gameBoy = GameBoy.fromRom(makeRom());

    const framebuffer = gameBoy.runFrame();

    expect(framebuffer).toBe(gameBoy.ppu.framebuffer);
    expect(framebuffer).toHaveLength(160 * 144);
    expect(gameBoy.ppu.frameCounter).toBe(1);
    expect(gameBoy.mmu.mCycles).toBe(70_224 / 4);
  });

  it("returns from runFrame without advancing clocks while stopped", () => {
    const gameBoy = GameBoy.fromRom(makeRom([0x10, 0x00]));
    gameBoy.stepInstruction();
    const frame = gameBoy.ppu.frameCounter;

    expect(gameBoy.runFrame()).toBe(gameBoy.ppu.framebuffer);
    expect(gameBoy.ppu.frameCounter).toBe(frame);
  });
});
