import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

const SOUND_DIRECTORY = "tests/roms/vendor/gb-test-roms/dmg_sound";
const AGGREGATE_ROM = `${SOUND_DIRECTORY}/dmg_sound.gb`;
const MAXIMUM_M_CYCLES = 100_000_000;
const SOUND_ROMS = [
  "01-registers.gb",
  "02-len ctr.gb",
  "03-trigger.gb",
  "04-sweep.gb",
  "05-sweep details.gb",
  "06-overflow on trigger.gb",
  "07-len sweep period sync.gb",
  "08-len ctr during power.gb",
  "09-wave read while on.gb",
  "10-wave trigger while on.gb",
  "11-regs after power.gb",
  "12-wave write while on.gb",
] as const;

describe.skipIf(!existsSync(AGGREGATE_ROM))("Blargg DMG sound ROMs", () => {
  it.each(SOUND_ROMS)(
    "%s passes",
    { timeout: 120_000 },
    (fileName) => {
      const result = runMemoryRom(`${SOUND_DIRECTORY}/rom_singles/${fileName}`);
      if (result.status !== 0) {
        throw new Error(
          `${fileName} reported status ${result.status.toString()}. Output:\n${result.output}`,
        );
      }
      expect(result.output).not.toContain("Failed");
      expect(result.output).toMatch(/Passed\n?$/u);
    },
  );

  it("aggregate dmg_sound passes all groups", { timeout: 120_000 }, () => {
    const result = runMemoryRom(AGGREGATE_ROM);
    expect(result.output).not.toContain("Failed");
    expect(result.output).toMatch(/Passed\n?$/u);
    expect(result.status).toBe(0);
  });
});

interface MemoryRomResult {
  readonly output: string;
  readonly status: number;
}

function runMemoryRom(path: string): MemoryRomResult {
  const gameBoy = GameBoy.fromRom(readFileSync(path));

  while (gameBoy.cpu.totalMCycles < MAXIMUM_M_CYCLES) {
    gameBoy.stepInstruction();
    if (hasSignature(gameBoy)) {
      const status = gameBoy.mmu.peek(0xa000);
      if (status !== 0x80 && status !== 0xff) {
        return { output: readMemoryOutput(gameBoy), status };
      }
    }
    if (gameBoy.cpu.stopped || gameBoy.cpu.locked) {
      throw new Error(
        `${path} stopped unexpectedly at PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}.`,
      );
    }
  }
  const output = hasSignature(gameBoy) ? readMemoryOutput(gameBoy) : "(no Blargg signature)";
  throw new Error(
    `${path} exceeded ${MAXIMUM_M_CYCLES.toString()} M-cycles at PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}. Output:\n${output}`,
  );
}

function hasSignature(gameBoy: GameBoy): boolean {
  return (
    gameBoy.mmu.peek(0xa001) === 0xde &&
    gameBoy.mmu.peek(0xa002) === 0xb0 &&
    gameBoy.mmu.peek(0xa003) === 0x61
  );
}

function readMemoryOutput(gameBoy: GameBoy): string {
  let output = "";
  for (let address = 0xa004; address <= 0xbfff; address += 1) {
    const value = gameBoy.mmu.peek(address);
    if (value === 0) {
      break;
    }
    output += String.fromCharCode(value);
  }
  return output;
}
