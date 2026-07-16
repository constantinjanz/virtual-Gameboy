import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";
import { JOYPAD_BUTTON } from "../../src/core/joypad";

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

  it("resets and freezes DIV in STOP, then resumes on a selected joypad edge", () => {
    const gameBoy = GameBoy.fromRom(makeRom([0x10, 0x00, ...new Array<number>(64).fill(0x00)]));
    gameBoy.mmu.poke(0xff05, 0x20);
    gameBoy.mmu.poke(0xff07, 0x07);
    gameBoy.mmu.poke(0xff00, 0x20);

    expect(gameBoy.stepInstruction()).toBe(1);
    expect(gameBoy.cpu.stopped).toBe(true);
    expect(gameBoy.mmu.peek(0xff04)).toBe(0x00);
    expect(gameBoy.mmu.peek(0xff05)).toBe(0x21);
    expect(gameBoy.stepInstruction()).toBe(0);
    expect(gameBoy.mmu.peek(0xff04)).toBe(0x00);

    gameBoy.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    expect(gameBoy.cpu.stopped).toBe(false);
    expect(gameBoy.mmu.peek(0xff0f) & 0x10).toBe(0x10);
    for (let instruction = 0; instruction < 64; instruction += 1) {
      gameBoy.stepInstruction();
    }
    expect(gameBoy.mmu.peek(0xff04)).toBe(0x01);
  });

  it("does not wake STOP for an unselected press in the minimal DMG STOP model", () => {
    const unselected = GameBoy.fromRom(makeRom([0x10, 0x00, 0x00]));
    unselected.mmu.poke(0xff00, 0x30);
    unselected.stepInstruction();
    unselected.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    expect(unselected.cpu.stopped).toBe(true);
  });

  it("keeps the deterministic minimal STOP model edge-triggered for a pre-held key", () => {
    // HW-NOTE: The full DMG STOP-entry flowchart treats a pre-asserted wake
    // line differently. CPU STOP remains the documented minimal Milestone 2
    // model; this test prevents an accidental host-edge deadlock regression
    // while that broader CPU behavior is tracked in PROGRESS.md.
    const held = GameBoy.fromRom(makeRom([0x10, 0x00, 0x00]));
    held.mmu.poke(0xff00, 0x20);
    held.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    held.stepInstruction();
    held.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    expect(held.cpu.stopped).toBe(true);
    held.setJoypadButton(JOYPAD_BUTTON.RIGHT, false);
    expect(held.cpu.stopped).toBe(true);
    held.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    expect(held.cpu.stopped).toBe(false);
  });

  it("routes joypad IF through normal HALT wake rules", () => {
    const disabled = GameBoy.fromRom(makeRom([0x76, 0x00]));
    disabled.mmu.poke(0xff00, 0x20);
    disabled.stepInstruction();
    disabled.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    disabled.stepInstruction();
    expect(disabled.cpu.halted).toBe(true);

    const enabled = GameBoy.fromRom(makeRom([0x76, 0x00]));
    enabled.mmu.poke(0xff00, 0x20);
    enabled.mmu.poke(0xffff, 0x10);
    enabled.stepInstruction();
    enabled.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);
    enabled.stepInstruction();
    expect(enabled.cpu.halted).toBe(false);
    expect(enabled.cpu.pc).toBe(0x102);
  });

  it("dispatches a joypad interrupt after STOP wake when IE and IME allow it", () => {
    const gameBoy = GameBoy.fromRom(makeRom([0x10, 0x00, 0x00]));
    gameBoy.mmu.poke(0xff00, 0x20);
    gameBoy.mmu.poke(0xffff, 0x10);
    gameBoy.cpu.loadState({ ...gameBoy.cpu.snapshot(), ime: true });
    gameBoy.stepInstruction();

    gameBoy.setJoypadButton(JOYPAD_BUTTON.RIGHT, true);

    expect(gameBoy.stepInstruction()).toBe(5);
    expect(gameBoy.cpu.pc).toBe(0x0060);
    expect(gameBoy.cpu.sp).toBe(0xfffc);
    expect(gameBoy.mmu.peek(0xff0f) & 0x10).toBe(0);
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
