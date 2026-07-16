import { describe, expect, it } from "vitest";

import { Cpu } from "../../src/core/cpu";
import type { CpuBus, CpuState } from "../../src/core/types";

interface BusCycle {
  readonly kind: "idle" | "read" | "write";
  readonly address?: number;
  readonly value?: number;
}

class TestBus implements CpuBus {
  public readonly memory = new Uint8Array(0x10000);
  public readonly cycles: BusCycle[] = [];
  public stopEntries = 0;
  public onRead: ((address: number) => void) | undefined;

  public read(address: number): number {
    const value = this.peek(address);
    this.cycles.push({ kind: "read", address, value });
    this.onRead?.(address);
    return value;
  }

  public write(address: number, value: number): void {
    this.poke(address, value);
    this.cycles.push({ kind: "write", address, value });
  }

  public peek(address: number): number {
    const value = this.memory[address];
    if (value === undefined) {
      throw new RangeError(`Test bus address is out of range: ${String(address)}.`);
    }
    return value;
  }

  public poke(address: number, value: number): void {
    if (this.memory[address] === undefined) {
      throw new RangeError(`Test bus address is out of range: ${String(address)}.`);
    }
    this.memory[address] = value;
  }

  public tick(mCycles = 1): void {
    for (let cycle = 0; cycle < mCycles; cycle += 1) {
      this.cycles.push({ kind: "idle" });
    }
  }

  public enterStop(): void {
    this.stopEntries += 1;
  }
}

const EMPTY_STATE: CpuState = {
  a: 0,
  b: 0,
  c: 0,
  d: 0,
  e: 0,
  f: 0,
  h: 0,
  l: 0,
  sp: 0xfffe,
  pc: 0,
  ime: false,
  halted: false,
  stopped: false,
  locked: false,
};

function setup(program: readonly number[], state: Partial<CpuState> = {}): {
  readonly bus: TestBus;
  readonly cpu: Cpu;
} {
  const bus = new TestBus();
  bus.memory.set(program);
  const cpu = new Cpu(bus);
  cpu.loadState({ ...EMPTY_STATE, ...state });
  return { bus, cpu };
}

describe("Cpu power-up state", () => {
  it("initializes the documented DMG register state", () => {
    const cpu = new Cpu(new TestBus());

    expect(cpu.snapshot()).toEqual({
      a: 0x01,
      b: 0x00,
      c: 0x13,
      d: 0x00,
      e: 0xd8,
      f: 0x80,
      h: 0x01,
      l: 0x4d,
      sp: 0xfffe,
      pc: 0x0100,
      ime: false,
      halted: false,
      stopped: false,
      locked: false,
    });
  });

  it("derives post-boot H and C from a non-zero header checksum", () => {
    const cpu = new Cpu(new TestBus());

    cpu.resetDmg(0x42);

    expect(cpu.f).toBe(0xb0);
  });
});

describe("Cpu instruction execution", () => {
  it("executes register, memory, and immediate loads at their bus timings", () => {
    const { bus, cpu } = setup(
      [0x06, 0x12, 0x70, 0x46],
      { h: 0xc0, l: 0x00 },
    );

    expect(cpu.step()).toBe(2); // LD B,$12
    expect(cpu.b).toBe(0x12);
    expect(cpu.step()).toBe(2); // LD [HL],B
    expect(bus.peek(0xc000)).toBe(0x12);
    expect(cpu.step()).toBe(2); // LD B,[HL]
    expect(cpu.b).toBe(0x12);
    expect(cpu.totalMCycles).toBe(6);
  });

  it("sets all arithmetic flags, preserves carry for INC, and makes CP non-destructive", () => {
    const { cpu } = setup(
      [0xc6, 0x01, 0x04, 0xfe, 0x10],
      { a: 0xff, b: 0x0f, f: 0x10 },
    );

    cpu.step(); // ADD A,$01
    expect([cpu.a, cpu.f]).toEqual([0x00, 0xb0]);
    cpu.step(); // INC B
    expect([cpu.b, cpu.f]).toEqual([0x10, 0x30]);
    cpu.step(); // CP $10
    expect([cpu.a, cpu.f]).toEqual([0x00, 0x50]);
  });

  it("performs BCD adjustment after addition and subtraction", () => {
    const addition = setup([0xc6, 0x38, 0x27], { a: 0x45 });
    addition.cpu.step();
    addition.cpu.step();
    expect([addition.cpu.a, addition.cpu.f]).toEqual([0x83, 0x00]);

    const subtraction = setup([0xd6, 0x06, 0x27], { a: 0x15 });
    subtraction.cpu.step();
    subtraction.cpu.step();
    expect([subtraction.cpu.a, subtraction.cpu.f]).toEqual([0x09, 0x40]);
  });

  it("executes CB register and (HL) operations with distinct timings", () => {
    const { bus, cpu } = setup(
      [0xcb, 0x00, 0xcb, 0x46, 0xcb, 0x86, 0xcb, 0xc6],
      { b: 0x80, h: 0xc0, l: 0x00, f: 0x10 },
    );
    bus.poke(0xc000, 0x01);

    expect(cpu.step()).toBe(2);
    expect([cpu.b, cpu.f]).toEqual([0x01, 0x10]);
    expect(cpu.step()).toBe(3);
    expect(cpu.f).toBe(0x30);
    expect(cpu.step()).toBe(4);
    expect(bus.peek(0xc000)).toBe(0x00);
    expect(cpu.step()).toBe(4);
    expect(bus.peek(0xc000)).toBe(0x01);
  });

  it("uses little-endian immediates and high-byte-first stack writes for CALL", () => {
    const { bus, cpu } = setup([0xcd, 0x34, 0x12], { sp: 0xfffe });

    expect(cpu.step()).toBe(6);

    expect(cpu.pc).toBe(0x1234);
    expect(cpu.sp).toBe(0xfffc);
    expect(bus.peek(0xfffc)).toBe(0x03);
    expect(bus.peek(0xfffd)).toBe(0x00);
    expect(bus.cycles).toEqual([
      { kind: "read", address: 0x0000, value: 0xcd },
      { kind: "read", address: 0x0001, value: 0x34 },
      { kind: "read", address: 0x0002, value: 0x12 },
      { kind: "idle" },
      { kind: "write", address: 0xfffd, value: 0x00 },
      { kind: "write", address: 0xfffc, value: 0x03 },
    ]);
  });

  it("charges the taken and untaken conditional timings", () => {
    const untaken = setup([0x20, 0x7f], { f: 0x80 });
    expect(untaken.cpu.step()).toBe(2);
    expect(untaken.cpu.pc).toBe(2);

    const taken = setup([0x20, 0xfe], { f: 0x00 });
    expect(taken.cpu.step()).toBe(3);
    expect(taken.cpu.pc).toBe(0);
  });
});

describe("Cpu interrupts and low-power states", () => {
  it("enables IME after the instruction following EI and dispatches in five M-cycles", () => {
    const { bus, cpu } = setup([0xfb, 0x00, 0x00], { sp: 0xfffe });
    bus.poke(0xffff, 0x1f);
    bus.poke(0xff0f, 0x15);

    expect(cpu.step()).toBe(1);
    expect(cpu.ime).toBe(false);
    expect(cpu.step()).toBe(1);
    expect(cpu.ime).toBe(true);
    expect(cpu.step()).toBe(5);

    expect(cpu.pc).toBe(0x40);
    expect(cpu.sp).toBe(0xfffc);
    expect(bus.peek(0xff0f) & 0x1f).toBe(0x14);
    expect(bus.peek(0xfffc)).toBe(0x02);
    expect(bus.peek(0xfffd)).toBe(0x00);
  });

  it("lets DI cancel a pending EI maturation", () => {
    const { cpu } = setup([0xfb, 0xf3, 0x00]);

    cpu.step();
    cpu.step();
    cpu.step();

    expect(cpu.ime).toBe(false);
    expect(cpu.pc).toBe(3);
  });

  it("reproduces the HALT bug when an interrupt is pending with IME clear", () => {
    const { bus, cpu } = setup([0x76, 0x3e, 0x12]);
    bus.poke(0xffff, 0x01);
    bus.poke(0xff0f, 0x01);

    expect(cpu.step()).toBe(1);
    expect(cpu.halted).toBe(false);
    expect(cpu.step()).toBe(2);

    expect(cpu.a).toBe(0x3e);
    expect(cpu.pc).toBe(2);
  });

  it("makes EI followed by HALT return to and re-execute the HALT opcode", () => {
    const { bus, cpu } = setup([0xfb, 0x76, 0x00], { sp: 0xfffe });
    bus.poke(0x0040, 0xd9); // RETI
    bus.poke(0xffff, 0x01);
    bus.poke(0xff0f, 0x01);

    cpu.step(); // EI
    cpu.step(); // HALT, with EI maturing
    expect([cpu.pc, cpu.ime, cpu.halted]).toEqual([0x0001, true, false]);
    cpu.step(); // interrupt dispatch
    expect([cpu.pc, cpu.sp]).toEqual([0x0040, 0xfffc]);
    cpu.step(); // RETI
    expect([cpu.pc, cpu.ime]).toEqual([0x0001, true]);
    cpu.step(); // HALT again, now with no pending interrupt
    expect([cpu.pc, cpu.halted]).toEqual([0x0002, true]);
  });

  it("idles while halted and wakes without dispatch when IME is clear", () => {
    const { bus, cpu } = setup([0x76, 0x00]);

    expect(cpu.step()).toBe(1);
    expect(cpu.halted).toBe(true);
    expect(cpu.step()).toBe(1);
    expect(cpu.pc).toBe(1);

    bus.poke(0xffff, 0x01);
    bus.poke(0xff0f, 0x01);
    expect(cpu.step()).toBe(1);
    expect(cpu.halted).toBe(false);
    expect(cpu.pc).toBe(2);
  });

  it("suppresses an opcode when an interrupt becomes pending during its fetch", () => {
    const { bus, cpu } = setup([0x00], { ime: true });
    bus.poke(0xffff, 0x04);
    bus.onRead = (address) => {
      if (address === 0x0000) {
        bus.poke(0xff0f, 0x04);
      }
    };

    expect(cpu.step()).toBe(5);

    expect(cpu.pc).toBe(0x0050);
    expect(cpu.sp).toBe(0xfffc);
    expect(bus.peek(0xff0f) & 0x04).toBe(0);
    expect(bus.cycles.map(({ kind }) => kind)).toEqual([
      "read",
      "idle",
      "write",
      "write",
      "idle",
    ]);
  });

  it("implements deterministic STOP wake and invalid-opcode lock behavior", () => {
    const stopped = setup([0x10, 0x00, 0x00]);
    expect(stopped.cpu.step()).toBe(1);
    expect(stopped.cpu.stopped).toBe(true);
    expect(stopped.cpu.pc).toBe(2);
    expect(stopped.bus.stopEntries).toBe(1);
    expect(stopped.cpu.step()).toBe(0);
    expect(stopped.bus.stopEntries).toBe(1);
    stopped.cpu.wakeFromStop();
    expect(stopped.cpu.step()).toBe(1);
    expect(stopped.cpu.pc).toBe(3);

  });

  it.each([0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd])(
    "locks permanently on invalid opcode $%s",
    (opcode) => {
      const { cpu } = setup([opcode, 0x00]);

      expect(cpu.step()).toBe(1);
      expect(cpu.locked).toBe(true);
      expect(cpu.step()).toBe(1);
      expect(cpu.pc).toBe(1);
    },
  );
});
