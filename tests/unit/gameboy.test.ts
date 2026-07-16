import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

function makeRom(): Uint8Array {
  const rom = new Uint8Array(32 * 1024);
  rom[0x100] = 0x00;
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
});
