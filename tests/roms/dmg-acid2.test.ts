import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

const ROM_PATH = "tests/roms/dmg-acid2/dmg-acid2.gb";
const CAPTURE_PC = 0x02d7;
const EXPECTED_FRAME_COUNTER = 9;
const MAXIMUM_M_CYCLES = 20_000_000;
const EXPECTED_FRAMEBUFFER_SHA256 =
  "f844ea760a6f1fe137f7f992c7ab1c72d34c7fcd3a807b4174a78eb04a32a458";

describe("dmg-acid2", () => {
  it("matches the canonical DMG framebuffer at the ten-frame breakpoint", { timeout: 120_000 }, () => {
    const gameBoy = GameBoy.fromRom(readFileSync(ROM_PATH));

    while (
      gameBoy.cpu.totalMCycles < MAXIMUM_M_CYCLES &&
      !(gameBoy.cpu.pc === CAPTURE_PC && gameBoy.cpu.b === 0)
    ) {
      gameBoy.stepInstruction();
      if (gameBoy.cpu.locked || gameBoy.cpu.stopped) {
        throw new Error(
          `dmg-acid2 halted unexpectedly at PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}.`,
        );
      }
    }

    if (gameBoy.cpu.pc !== CAPTURE_PC || gameBoy.cpu.b !== 0) {
      throw new Error(
        `dmg-acid2 did not reach PC=$02D7/B=0 within ${MAXIMUM_M_CYCLES.toString()} M-cycles. ` +
          `Last PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}, B=$${gameBoy.cpu.b.toString(16).padStart(2, "0")}.`,
      );
    }

    // The ROM reaches the breakpoint during the tenth VBlank, before LY 153
    // wraps the PPU's completed-frame counter from 9 to 10.
    expect(gameBoy.ppu.frameCounter).toBe(EXPECTED_FRAME_COUNTER);
    const actualHash = createHash("sha256").update(gameBoy.ppu.framebuffer).digest("hex");
    expect(actualHash).toBe(EXPECTED_FRAMEBUFFER_SHA256);
  });
});
