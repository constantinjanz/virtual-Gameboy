import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { GameBoy } from "../../src/core/gameboy";

const CPU_INSTRS_PATH = "tests/roms/vendor/gb-test-roms/cpu_instrs/cpu_instrs.gb";
const INSTR_TIMING_PATH = "tests/roms/vendor/gb-test-roms/instr_timing/instr_timing.gb";
const SP_HL_PATH = "tests/roms/vendor/gb-test-roms/cpu_instrs/individual/03-op sp,hl.gb";
const HAVE_BLARGG_ROMS = existsSync(CPU_INSTRS_PATH) && existsSync(INSTR_TIMING_PATH);
const CPU_INSTRS_EXPECTED_OUTPUT =
  "cpu_instrs\n\n" +
  Array.from({ length: 11 }, (_, index) => `${String(index + 1).padStart(2, "0")}:ok  `).join("") +
  "\n\nPassed all tests\n";

describe.skipIf(!HAVE_BLARGG_ROMS)("Blargg CPU ROMs", () => {
  it(
    "cpu_instrs reports every group and passes",
    { timeout: 120_000 },
    () => {
      const result = runSerialRom(CPU_INSTRS_PATH, 75_000_000);

      expect(result.output).not.toContain("Failed");
      expect(result.output).toBe(CPU_INSTRS_EXPECTED_OUTPUT);
    },
  );

  it(
    "instr_timing passes",
    { timeout: 120_000 },
    () => {
      const result = runSerialRom(INSTR_TIMING_PATH, 30_000_000);

      expect(result.output).not.toContain("Failed");
      expect(result.output).toBe("instr_timing\n\n\nPassed\n");
    },
  );

  it("individual SP/HL group passes", { timeout: 120_000 }, () => {
    const result = runSerialRom(SP_HL_PATH, 30_000_000);

    expect(result.output).not.toContain("Failed");
    expect(result.output).toMatch(/Passed\n$/u);
  });
});

interface SerialRomResult {
  readonly output: string;
  readonly mCycles: number;
}

function runSerialRom(path: string, maximumMCycles: number): SerialRomResult {
  let output = "";
  const tracePcs = new Uint16Array(64);
  const traceOpcodes = new Uint8Array(64);
  let traceIndex = 0;
  let traceCount = 0;
  const gameBoy = GameBoy.fromRom(readFileSync(path), {
    onSerialByte: (value) => {
      output += String.fromCharCode(value);
    },
  });

  while (
    gameBoy.cpu.totalMCycles < maximumMCycles &&
    !serialRunFinished(output)
  ) {
    const instructionPc = gameBoy.cpu.pc;
    tracePcs[traceIndex] = instructionPc;
    traceOpcodes[traceIndex] = gameBoy.mmu.peek(instructionPc);
    traceIndex = (traceIndex + 1) % tracePcs.length;
    traceCount = Math.min(traceCount + 1, tracePcs.length);
    gameBoy.stepInstruction();
    if (gameBoy.cpu.stopped) {
      throw new Error(
        `${path} entered STOP at PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}. ` +
          `Recent instructions: ${formatTrace(tracePcs, traceOpcodes, traceIndex, traceCount)}. Serial output:\n${output}`,
      );
    }
    if (gameBoy.cpu.locked) {
      throw new Error(
        `${path} entered CPU lock-up at PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}. ` +
          `Recent instructions: ${formatTrace(tracePcs, traceOpcodes, traceIndex, traceCount)}. Serial output:\n${output}`,
      );
    }
  }

  if (!serialRunFinished(output)) {
    throw new Error(
      `${path} exceeded ${String(maximumMCycles)} M-cycles at PC=$${gameBoy.cpu.pc.toString(16).padStart(4, "0")}. Serial output:\n${output}`,
    );
  }
  return { output, mCycles: gameBoy.cpu.totalMCycles };
}

function serialRunFinished(output: string): boolean {
  return output.includes("Failed") || /Passed(?: all tests)?\n$/u.test(output);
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
    entries.push(
      `$${(pcs[index] ?? 0).toString(16).padStart(4, "0")}:$${(opcodes[index] ?? 0).toString(16).padStart(2, "0")}`,
    );
  }
  return entries.join(" ");
}
