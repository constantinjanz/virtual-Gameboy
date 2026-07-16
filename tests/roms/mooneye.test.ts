import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

const TIMER_ROM_DIRECTORY = "tests/roms/mooneye/acceptance/timer";
const MBC1_ROM_DIRECTORY = "tests/roms/mooneye/emulator-only/mbc1";
const TIMER_MAX_INSTRUCTIONS = 2_000_000;
// Upstream marks bits_ramg with a 360-frame skip because it exhaustively probes
// all register addresses and values; the other MBC1 ROMs finish much sooner.
const MBC1_MAX_INSTRUCTIONS = 8_000_000;
const MBC1_HOST_TIMEOUT_MS = 15_000;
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

const MBC1_ROMS = [
  "bits_bank1.gb",
  "bits_bank2.gb",
  "bits_mode.gb",
  "bits_ramg.gb",
  "multicart_rom_8Mb.gb",
  "ram_64kb.gb",
  "ram_256kb.gb",
  "rom_512kb.gb",
  "rom_1Mb.gb",
  "rom_2Mb.gb",
  "rom_4Mb.gb",
  "rom_8Mb.gb",
  "rom_16Mb.gb",
] as const;

describe("Mooneye timer acceptance ROMs", () => {
  it.each(TIMER_ROMS)("%s reaches the pass fingerprint", (fileName) => {
    runMooneyeRom(TIMER_ROM_DIRECTORY, fileName, TIMER_MAX_INSTRUCTIONS);
  });
});

describe("Mooneye MBC1 emulator-only ROMs", () => {
  it.each(MBC1_ROMS)(
    "%s reaches the pass fingerprint",
    (fileName) => {
      runMooneyeRom(MBC1_ROM_DIRECTORY, fileName, MBC1_MAX_INSTRUCTIONS);
    },
    MBC1_HOST_TIMEOUT_MS,
  );
});

function runMooneyeRom(directory: string, fileName: string, maxInstructions: number): void {
  const rom = new Uint8Array(readFileSync(`${directory}/${fileName}`));
  const serialBytes: number[] = [];
  const gameBoy = GameBoy.fromRom(rom, {
    onSerialByte: (value) => serialBytes.push(value),
  });

  // Mooneye permits $FF for SC when no external serial test runner is
  // connected. PPU/LY timing remains production behavior in this harness.
  // Mooneye README, "Running the tests".
  gameBoy.mmu.poke(0xff02, 0xff);
  let timerVectorState: string | undefined;
  const tracePcs = new Uint16Array(64);
  const traceOpcodes = new Uint8Array(64);
  let traceIndex = 0;
  let traceCount = 0;

  for (let instruction = 0; instruction < maxInstructions; instruction += 1) {
    tracePcs[traceIndex] = gameBoy.cpu.pc;
    traceOpcodes[traceIndex] = gameBoy.mmu.peek(gameBoy.cpu.pc);
    traceIndex = (traceIndex + 1) % tracePcs.length;
    traceCount = Math.min(traceCount + 1, tracePcs.length);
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

  const serialOutput = serialBytes.map((value) => String.fromCharCode(value)).join("");
  throw new Error(
    `${fileName} did not reach a terminal fingerprint in ${maxInstructions.toString()} instructions. ` +
      `CPU: ${formatCpuState(gameBoy)}. Recent instructions: ${formatTrace(tracePcs, traceOpcodes, traceIndex, traceCount)}. ` +
      `Serial output: ${JSON.stringify(serialOutput)}`,
  );
}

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

function formatTrace(
  pcs: Uint16Array,
  opcodes: Uint8Array,
  nextIndex: number,
  count: number,
): string {
  const entries: string[] = [];
  const start = (nextIndex - count + pcs.length) % pcs.length;
  for (let offset = 0; offset < count; offset += 1) {
    const index = (start + offset) % pcs.length;
    const pc = pcs[index];
    const opcode = opcodes[index];
    entries.push(
      `$${(pc ?? 0).toString(16).toUpperCase().padStart(4, "0")}:$${(opcode ?? 0).toString(16).toUpperCase().padStart(2, "0")}`,
    );
  }
  return entries.join(" ");
}
