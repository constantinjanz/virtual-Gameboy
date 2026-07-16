import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

const TIMER_ROM_DIRECTORY = "tests/roms/mooneye/acceptance/timer";
const MAX_INSTRUCTIONS = 2_000_000;
const LD_B_B = 0x40;

const PASS_FINGERPRINT = [3, 5, 8, 13, 21, 34] as const;
const FAIL_FINGERPRINT = [0x42, 0x42, 0x42, 0x42, 0x42, 0x42] as const;

const TIMER_ROMS = [
  "div_write.gb",
  "rapid_toggle.gb",
  "tim00.gb",
  "tim00_div_trigger.gb",
  "tim01.gb",
  "tim01_div_trigger.gb",
  "tim10.gb",
  "tim10_div_trigger.gb",
  "tim11.gb",
  "tim11_div_trigger.gb",
  "tima_reload.gb",
  "tima_write_reloading.gb",
  "tma_write_reloading.gb",
] as const;

describe("Mooneye timer acceptance ROMs", () => {
  it.each(TIMER_ROMS)("%s reaches the pass fingerprint", (fileName) => {
    const rom = new Uint8Array(readFileSync(`${TIMER_ROM_DIRECTORY}/${fileName}`));
    const serialBytes: number[] = [];
    const gameBoy = GameBoy.fromRom(rom, {
      onSerialByte: (value) => serialBytes.push(value),
    });

    // HW-NOTE: Mooneye explicitly permits incomplete emulators to expose $FF
    // for LY and SC so its harness skips display and serial synchronization.
    // This is confined to the test setup until the PPU exists in Milestone 4.
    // Mooneye README, "Running the tests".
    gameBoy.mmu.poke(0xff44, 0xff);
    gameBoy.mmu.poke(0xff02, 0xff);
    let timerVectorState: string | undefined;

    for (let instruction = 0; instruction < MAX_INSTRUCTIONS; instruction += 1) {
      if (gameBoy.cpu.pc === 0x0050) {
        timerVectorState = formatCpuState(gameBoy);
      }
      if (gameBoy.mmu.peek(gameBoy.cpu.pc) === LD_B_B) {
        const fingerprint = readFingerprint(gameBoy);
        if (matchesFingerprint(fingerprint, PASS_FINGERPRINT)) {
          expect(fingerprint).toEqual(PASS_FINGERPRINT);
          return;
        }
        if (matchesFingerprint(fingerprint, FAIL_FINGERPRINT)) {
          const serialOutput = serialBytes.map((value) => String.fromCharCode(value)).join("");
          throw new Error(
            `${fileName} reported the Mooneye failure fingerprint. Timer vector: ${timerVectorState ?? "not reached"}. Serial output: ${JSON.stringify(serialOutput)}`,
          );
        }
      }
      gameBoy.stepInstruction();
    }

    throw new Error(`${fileName} did not reach a terminal fingerprint in ${MAX_INSTRUCTIONS.toString()} instructions.`);
  });
});

function readFingerprint(gameBoy: GameBoy): readonly number[] {
  return [
    gameBoy.cpu.b,
    gameBoy.cpu.c,
    gameBoy.cpu.d,
    gameBoy.cpu.e,
    gameBoy.cpu.h,
    gameBoy.cpu.l,
  ];
}

function matchesFingerprint(actual: readonly number[], expected: readonly number[]): boolean {
  return actual.every((value, index) => value === expected[index]);
}

function formatCpuState(gameBoy: GameBoy): string {
  const bc = (gameBoy.cpu.b << 8) | gameBoy.cpu.c;
  return `BC=$${bc.toString(16).toUpperCase().padStart(4, "0")}, M=${gameBoy.mmu.mCycles.toString()}`;
}
