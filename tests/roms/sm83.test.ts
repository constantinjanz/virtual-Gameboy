import { describe, it } from "vitest";

import { Cpu } from "../../src/core/cpu";
import type { CpuBus } from "../../src/core/types";

type PinState = "---" | "-wm" | "r-m";

interface FixtureState {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
  readonly h: number;
  readonly l: number;
  readonly pc: number;
  readonly sp: number;
  readonly ime: boolean;
  readonly ram: readonly (readonly [address: number, value: number])[];
}

interface FixtureCycle {
  readonly address: number | null;
  readonly value: number | null;
  readonly pins: PinState;
}

interface FixtureCase {
  readonly name: string;
  readonly initial: FixtureState;
  readonly final: FixtureState;
  readonly cycles: readonly FixtureCycle[];
}

interface ActualCycle {
  readonly address: number | null;
  readonly value: number | null;
  readonly pins: PinState;
}

class SingleStepBus implements CpuBus {
  readonly #memory = new Uint8Array(0x10000);
  readonly #dirty = new Uint8Array(0x10000);
  readonly #dirtyAddresses: number[] = [];
  public readonly cycles: ActualCycle[] = [];

  public reset(ram: FixtureState["ram"]): void {
    for (const address of this.#dirtyAddresses) {
      this.#memory[address] = 0;
      this.#dirty[address] = 0;
    }
    this.#dirtyAddresses.length = 0;
    this.cycles.length = 0;
    for (const [address, value] of ram) {
      this.set(address, value);
    }
  }

  public read(address: number): number {
    const value = this.peek(address);
    this.cycles.push({ address, value, pins: "r-m" });
    return value;
  }

  public write(address: number, value: number): void {
    this.set(address, value);
    this.cycles.push({ address, value, pins: "-wm" });
  }

  public peek(address: number): number {
    const value = this.#memory[address];
    if (value === undefined) {
      throw new RangeError(`SingleStep bus address out of range: ${String(address)}.`);
    }
    return value;
  }

  public poke(address: number, value: number): void {
    this.set(address, value);
  }

  public tick(mCycles = 1): void {
    for (let cycle = 0; cycle < mCycles; cycle += 1) {
      this.cycles.push({ address: null, value: null, pins: "---" });
    }
  }

  public enterStop(): void {
    // SingleStepTests do not model the external system counter.
  }

  private set(address: number, value: number): void {
    if (this.#memory[address] === undefined) {
      throw new RangeError(`SingleStep bus address out of range: ${String(address)}.`);
    }
    if (this.#dirty[address] === 0) {
      this.#dirty[address] = 1;
      this.#dirtyAddresses.push(address);
    }
    this.#memory[address] = value;
  }
}

const FIXTURE_MODULES = import.meta.glob<string>("../fixtures/sm83/v1/*.json", {
  import: "default",
  query: "?raw",
});
const FIXTURE_FILES = Object.keys(FIXTURE_MODULES)
  .sort((left, right) => left.localeCompare(right));
const UPSTREAM_LOW_POWER_MODEL_FILES = new Set(["10.json", "76.json"]);

describe("SingleStepTests SM83 v1", () => {
  if (FIXTURE_FILES.length !== 500) {
    it("has the complete pinned fixture corpus", () => {
      throw new Error(
        `Expected 500 SM83 JSON files, found ${String(FIXTURE_FILES.length)}. ` +
          "Initialize the tests/fixtures/sm83 submodule at the pinned revision.",
      );
    });
    return;
  }

  for (const fixturePath of FIXTURE_FILES) {
    const fileName = fixturePath.slice(fixturePath.lastIndexOf("/") + 1);
    it(fileName.slice(0, -5), async () => {
      const loadFixture = FIXTURE_MODULES[fixturePath];
      if (loadFixture === undefined) {
        throw new Error(`Missing fixture loader for ${fixturePath}.`);
      }
      const cases = parseFixtureFile(await loadFixture(), fixturePath);
      const bus = new SingleStepBus();

      for (const fixture of cases) {
        bus.reset(fixture.initial.ram);
        const cpu = new Cpu(bus);
        cpu.loadState({
          ...fixture.initial,
          halted: false,
          stopped: false,
          locked: false,
        });

        cpu.step();
        if (UPSTREAM_LOW_POWER_MODEL_FILES.has(fileName)) {
          assertLowPowerCase(cpu, bus, fixture, fileName);
        } else {
          assertCase(cpu, bus, fixture, fileName);
        }
      }
    });
  }
});

function assertLowPowerCase(
  cpu: Cpu,
  bus: SingleStepBus,
  fixture: FixtureCase,
  fileName: string,
): void {
  const isStop = fileName === "10.json";
  const actual = cpu.snapshot();
  const sharedRegisterNames = ["a", "b", "c", "d", "e", "f", "h", "l", "sp", "ime"] as const;
  for (const register of sharedRegisterNames) {
    if (actual[register] !== fixture.final[register]) {
      fail(fileName, fixture.name, `${register}: expected ${hex(fixture.final[register])}, received ${hex(actual[register])}`);
    }
  }

  const upstreamPc = (fixture.initial.pc + 1) & 0xffff;
  if (fixture.final.pc !== upstreamPc || fixture.cycles.length !== 3) {
    fail(fileName, fixture.name, "upstream low-power model changed; re-audit this compatibility assertion");
  }
  const expectedPc = (fixture.initial.pc + (isStop ? 2 : 1)) & 0xffff;
  if (actual.pc !== expectedPc) {
    fail(fileName, fixture.name, `hardware PC: expected ${hex(expectedPc)}, received ${hex(actual.pc)}`);
  }
  if (actual.stopped !== isStop || actual.halted === isStop || actual.locked) {
    fail(
      fileName,
      fixture.name,
      `low-power state: expected halted=${String(!isStop)}, stopped=${String(isStop)}; ` +
        `received halted=${String(actual.halted)}, stopped=${String(actual.stopped)}, locked=${String(actual.locked)}`,
    );
  }

  for (const [address, expected] of fixture.final.ram) {
    const actualValue = bus.peek(address);
    if (actualValue !== expected) {
      fail(fileName, fixture.name, `memory ${hex(address)}: expected ${hex(expected)}, received ${hex(actualValue)}`);
    }
  }

  const fetch = fixture.cycles[0];
  const upstreamIdleOne = fixture.cycles[1];
  const upstreamIdleTwo = fixture.cycles[2];
  const actualFetch = bus.cycles[0];
  if (
    fetch === undefined ||
    upstreamIdleOne?.pins !== "---" ||
    upstreamIdleTwo?.pins !== "---" ||
    actualFetch === undefined ||
    bus.cycles.length !== 1 ||
    actualFetch.pins !== "r-m" ||
    actualFetch.address !== fetch.address ||
    actualFetch.value !== fetch.value
  ) {
    fail(
      fileName,
      fixture.name,
      `expected one hardware fetch and the known two upstream-only idles; upstream ${formatCycles(fixture.cycles)}, ` +
        `hardware ${formatCycles(bus.cycles)}`,
    );
  }
}

function assertCase(
  cpu: Cpu,
  bus: SingleStepBus,
  fixture: FixtureCase,
  fileName: string,
): void {
  const actual = cpu.snapshot();
  const registerNames = ["a", "b", "c", "d", "e", "f", "h", "l", "pc", "sp", "ime"] as const;
  for (const register of registerNames) {
    if (actual[register] !== fixture.final[register]) {
      fail(fileName, fixture.name, `${register}: expected ${hex(fixture.final[register])}, received ${hex(actual[register])}`);
    }
  }

  for (const [address, expected] of fixture.final.ram) {
    const actualValue = bus.peek(address);
    if (actualValue !== expected) {
      fail(fileName, fixture.name, `memory ${hex(address)}: expected ${hex(expected)}, received ${hex(actualValue)}`);
    }
  }

  if (bus.cycles.length !== fixture.cycles.length) {
    fail(
      fileName,
      fixture.name,
      `cycles: expected ${String(fixture.cycles.length)}, received ${String(bus.cycles.length)}; ` +
        `expected ${formatCycles(fixture.cycles)}, received ${formatCycles(bus.cycles)}`,
    );
  }
  for (let index = 0; index < fixture.cycles.length; index += 1) {
    const expected = fixture.cycles[index];
    const cycle = bus.cycles[index];
    if (expected === undefined || cycle === undefined) {
      fail(fileName, fixture.name, `missing cycle ${String(index)}`);
    }
    if (cycle.pins !== expected.pins) {
      fail(fileName, fixture.name, `cycle ${String(index)} pins: expected ${expected.pins}, received ${cycle.pins}`);
    }
    if (
      expected.pins !== "---" &&
      (cycle.address !== expected.address || cycle.value !== expected.value)
    ) {
      fail(
        fileName,
        fixture.name,
        `cycle ${String(index)}: expected ${formatCycle(expected)}, received ${formatCycle(cycle)}`,
      );
    }
  }
}

function parseFixtureFile(contents: string, path: string): readonly FixtureCase[] {
  const parsed: unknown = JSON.parse(contents);
  if (!Array.isArray(parsed)) {
    throw new TypeError(`SM83 fixture ${path} must contain an array.`);
  }
  return parsed.map((entry, index) => parseFixtureCase(entry, `${path}[${String(index)}]`));
}

function parseFixtureCase(value: unknown, path: string): FixtureCase {
  const record = requireRecord(value, path);
  return {
    name: requireString(record["name"], `${path}.name`),
    initial: parseFixtureState(record["initial"], `${path}.initial`),
    final: parseFixtureState(record["final"], `${path}.final`),
    cycles: requireArray(record["cycles"], `${path}.cycles`).map((cycle, index) =>
      parseFixtureCycle(cycle, `${path}.cycles[${String(index)}]`),
    ),
  };
}

function parseFixtureState(value: unknown, path: string): FixtureState {
  const record = requireRecord(value, path);
  return {
    a: requireByte(record["a"], `${path}.a`),
    b: requireByte(record["b"], `${path}.b`),
    c: requireByte(record["c"], `${path}.c`),
    d: requireByte(record["d"], `${path}.d`),
    e: requireByte(record["e"], `${path}.e`),
    f: requireByte(record["f"], `${path}.f`),
    h: requireByte(record["h"], `${path}.h`),
    l: requireByte(record["l"], `${path}.l`),
    pc: requireWord(record["pc"], `${path}.pc`),
    sp: requireWord(record["sp"], `${path}.sp`),
    ime: requireBit(record["ime"], `${path}.ime`) === 1,
    ram: requireArray(record["ram"], `${path}.ram`).map((pair, index) =>
      parseRamPair(pair, `${path}.ram[${String(index)}]`),
    ),
  };
}

function parseRamPair(value: unknown, path: string): readonly [number, number] {
  const pair = requireArray(value, path);
  if (pair.length !== 2) {
    throw new TypeError(`${path} must be an address/value pair.`);
  }
  return [requireWord(pair[0], `${path}[0]`), requireByte(pair[1], `${path}[1]`)];
}

function parseFixtureCycle(value: unknown, path: string): FixtureCycle {
  const tuple = requireArray(value, path);
  if (tuple.length !== 3) {
    throw new TypeError(`${path} must be an address/value/pins tuple.`);
  }
  const pins = tuple[2];
  if (pins !== "---" && pins !== "-wm" && pins !== "r-m") {
    throw new TypeError(`${path}[2] has unknown pins ${String(pins)}.`);
  }
  return {
    address: requireNullableWord(tuple[0], `${path}[0]`),
    value: requireNullableByte(tuple[1], `${path}[1]`),
    pins,
  };
}

function requireRecord(value: unknown, path: string): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object.`);
  }
  return value as Readonly<Record<string, unknown>>;
}

function requireArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${path} must be an array.`);
  }
  return value;
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${path} must be a string.`);
  }
  return value;
}

function requireBit(value: unknown, path: string): number {
  const bit = requireInteger(value, path);
  if (bit !== 0 && bit !== 1) {
    throw new RangeError(`${path} must be zero or one.`);
  }
  return bit;
}

function requireByte(value: unknown, path: string): number {
  return requireBoundedInteger(value, path, 0xff);
}

function requireWord(value: unknown, path: string): number {
  return requireBoundedInteger(value, path, 0xffff);
}

function requireNullableByte(value: unknown, path: string): number | null {
  return value === null ? null : requireByte(value, path);
}

function requireNullableWord(value: unknown, path: string): number | null {
  return value === null ? null : requireWord(value, path);
}

function requireBoundedInteger(value: unknown, path: string, maximum: number): number {
  const integer = requireInteger(value, path);
  if (integer < 0 || integer > maximum) {
    throw new RangeError(`${path} is outside 0-${String(maximum)}.`);
  }
  return integer;
}

function requireInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`${path} must be an integer.`);
  }
  return value;
}

function fail(fileName: string, testName: string, detail: string): never {
  throw new Error(`${fileName} / ${testName}: ${detail}`);
}

function hex(value: number | boolean): string {
  return typeof value === "boolean" ? String(value) : `$${value.toString(16).toUpperCase().padStart(value > 0xff ? 4 : 2, "0")}`;
}

function formatCycles(cycles: readonly (FixtureCycle | ActualCycle)[]): string {
  return `[${cycles.map((cycle) => formatCycle(cycle)).join(", ")}]`;
}

function formatCycle(cycle: FixtureCycle | ActualCycle): string {
  return `${cycle.pins}(${cycle.address === null ? "-" : hex(cycle.address)},${cycle.value === null ? "-" : hex(cycle.value)})`;
}
