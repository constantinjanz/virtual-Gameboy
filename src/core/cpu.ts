import type { CpuBus, CpuState } from "./types";

const FLAG_Z = 0x80;
const FLAG_N = 0x40;
const FLAG_H = 0x20;
const FLAG_C = 0x10;
const INTERRUPT_FLAG_ADDRESS = 0xff0f;
const INTERRUPT_ENABLE_ADDRESS = 0xffff;

const INVALID_OPCODES = new Set<number>([
  0xd3,
  0xdb,
  0xdd,
  0xe3,
  0xe4,
  0xeb,
  0xec,
  0xed,
  0xf4,
  0xfc,
  0xfd,
]);

const INTERRUPT_VECTORS = [0x40, 0x48, 0x50, 0x58, 0x60] as const;

export class Cpu {
  readonly #bus: CpuBus;
  #flags = 0;
  #imeEnablePending = false;
  #imeMaturesAfterInstruction = false;
  #cancelImeMaturation = false;
  #haltBug = false;
  #instructionMCycles = 0;

  public a = 0;
  public b = 0;
  public c = 0;
  public d = 0;
  public e = 0;
  public h = 0;
  public l = 0;
  public sp = 0;
  public pc = 0;
  public ime = false;
  public halted = false;
  public stopped = false;
  public locked = false;
  public totalMCycles = 0;

  public constructor(bus: CpuBus) {
    this.#bus = bus;
    this.resetDmg(0);
  }

  public get f(): number {
    return this.#flags;
  }

  public resetDmg(headerChecksum: number): void {
    this.a = 0x01;
    this.b = 0x00;
    this.c = 0x13;
    this.d = 0x00;
    this.e = 0xd8;
    this.h = 0x01;
    this.l = 0x4d;
    // HW-NOTE: On DMG, Z is set after boot. H and C are set when the stored
    // header checksum is non-zero. Pan Docs, "Power-Up Sequence - CPU registers".
    this.#flags = FLAG_Z | (headerChecksum === 0 ? 0 : FLAG_H | FLAG_C);
    this.sp = 0xfffe;
    this.pc = 0x0100;
    this.ime = false;
    this.halted = false;
    this.stopped = false;
    this.locked = false;
    this.#imeEnablePending = false;
    this.#imeMaturesAfterInstruction = false;
    this.#cancelImeMaturation = false;
    this.#haltBug = false;
    this.#instructionMCycles = 0;
    this.totalMCycles = 0;
  }

  public loadState(state: CpuState): void {
    this.a = state.a & 0xff;
    this.b = state.b & 0xff;
    this.c = state.c & 0xff;
    this.d = state.d & 0xff;
    this.e = state.e & 0xff;
    this.#flags = state.f & 0xf0;
    this.h = state.h & 0xff;
    this.l = state.l & 0xff;
    this.sp = state.sp & 0xffff;
    this.pc = state.pc & 0xffff;
    this.ime = state.ime;
    this.halted = state.halted;
    this.stopped = state.stopped;
    this.locked = state.locked;
    this.#imeEnablePending = false;
    this.#imeMaturesAfterInstruction = false;
    this.#cancelImeMaturation = false;
    this.#haltBug = false;
    this.#instructionMCycles = 0;
    this.totalMCycles = 0;
  }

  public snapshot(): CpuState {
    return {
      a: this.a,
      b: this.b,
      c: this.c,
      d: this.d,
      e: this.e,
      f: this.f,
      h: this.h,
      l: this.l,
      sp: this.sp,
      pc: this.pc,
      ime: this.ime,
      halted: this.halted,
      stopped: this.stopped,
      locked: this.locked,
    };
  }

  public wakeFromStop(): void {
    this.stopped = false;
  }

  public step(): number {
    this.#instructionMCycles = 0;

    if (this.stopped) {
      // HW-NOTE: DMG STOP halts the system clock, including DIV. No emulated
      // cycles elapse until an external wake source is supplied. Pan Docs,
      // "Timer Obscure Behaviour - System counter" and "Stopping".
      return 0;
    }

    if (this.locked) {
      this.idle();
      return this.#instructionMCycles;
    }

    const pending = this.pendingInterrupts();
    if (this.halted) {
      if (pending === 0) {
        this.idle();
        return this.#instructionMCycles;
      }
      this.halted = false;
      if (this.ime) {
        this.serviceInterrupt(pending);
        return this.#instructionMCycles;
      }
    } else if (this.ime && pending !== 0) {
      this.serviceInterrupt(pending);
      return this.#instructionMCycles;
    }

    this.#imeMaturesAfterInstruction = this.#imeEnablePending;
    this.#imeEnablePending = false;
    this.#cancelImeMaturation = false;

    const opcode = this.read(this.pc);
    const fetchPending = this.pendingInterrupts();
    if (this.ime && fetchPending !== 0) {
      // HW-NOTE: An interrupt that becomes pending during the opcode-fetch
      // M-cycle suppresses that opcode before PC advances. The discarded fetch
      // supplies the first of the two interrupt wait states, keeping dispatch
      // at five M-cycles total. Pan Docs, "Interrupts - Interrupt handling";
      // hardware timing is exercised by Mooneye timer/rapid_toggle.
      this.serviceInterrupt(fetchPending, 1);
      return this.#instructionMCycles;
    }
    if (this.#haltBug) {
      this.#haltBug = false;
    } else {
      this.pc = (this.pc + 1) & 0xffff;
    }
    this.executeBase(opcode);

    if (this.#imeMaturesAfterInstruction && !this.#cancelImeMaturation) {
      this.ime = true;
    }
    this.#imeMaturesAfterInstruction = false;
    return this.#instructionMCycles;
  }

  private pendingInterrupts(): number {
    return (
      this.#bus.peek(INTERRUPT_ENABLE_ADDRESS) &
      this.#bus.peek(INTERRUPT_FLAG_ADDRESS) &
      0x1f
    );
  }

  private serviceInterrupt(pending: number, waitStates = 2): void {
    let interruptIndex = 0;
    while ((pending & (1 << interruptIndex)) === 0) {
      interruptIndex += 1;
    }
    const vector = INTERRUPT_VECTORS[interruptIndex];
    if (vector === undefined) {
      throw new Error(`Invalid interrupt index ${interruptIndex.toString()}.`);
    }

    this.ime = false;
    this.#imeEnablePending = false;
    this.#imeMaturesAfterInstruction = false;
    this.#cancelImeMaturation = false;
    const interruptFlags = this.#bus.peek(INTERRUPT_FLAG_ADDRESS);
    this.#bus.poke(INTERRUPT_FLAG_ADDRESS, interruptFlags & ~(1 << interruptIndex));

    // HW-NOTE: Dispatch is two wait-state M-cycles, two stack writes, then one
    // internal vector cycle. A discarded fetch may already have supplied the
    // first wait state. Pan Docs, "Interrupts - Interrupt handling".
    for (let waitState = 0; waitState < waitStates; waitState += 1) {
      this.idle();
    }
    this.pushWithoutIdle(this.pc);
    this.idle();
    this.pc = vector;
  }

  private executeBase(opcode: number): void {
    if (INVALID_OPCODES.has(opcode)) {
      // HW-NOTE: These eleven opcodes hard-lock the SM83 until power-off.
      // Pan Docs, "CPU Instruction Set - Invalid opcodes".
      this.locked = true;
      return;
    }

    const x = opcode >>> 6;
    const y = (opcode >>> 3) & 0x07;
    const z = opcode & 0x07;
    const p = y >>> 1;
    const q = y & 0x01;

    if (x === 0) {
      this.executeBlockZero(y, z, p, q);
      return;
    }
    if (x === 1) {
      if (y === 6 && z === 6) {
        this.executeHalt();
        return;
      }
      this.writeR8(y, this.readR8(z));
      return;
    }
    if (x === 2) {
      this.executeAlu(y, this.readR8(z));
      return;
    }
    this.executeBlockThree(y, z, p, q);
  }

  private executeBlockZero(y: number, z: number, p: number, q: number): void {
    switch (z) {
      case 0:
        this.executeBlockZeroZ0(y);
        return;
      case 1:
        if (q === 0) {
          this.setR16(p, this.fetch16());
        } else {
          this.idle();
          this.addHl(this.getR16(p));
        }
        return;
      case 2:
        this.executeIndirectAccumulator(p, q);
        return;
      case 3: {
        const value = this.getR16(p);
        this.idle();
        this.setR16(p, q === 0 ? value + 1 : value - 1);
        return;
      }
      case 4: {
        const value = this.readR8(y);
        this.writeR8(y, this.increment8(value));
        return;
      }
      case 5: {
        const value = this.readR8(y);
        this.writeR8(y, this.decrement8(value));
        return;
      }
      case 6:
        this.writeR8(y, this.fetch8());
        return;
      case 7:
        this.executeAccumulatorControl(y);
        return;
      default:
        throw new Error(`Unreachable block-zero z=${z.toString()}.`);
    }
  }

  private executeBlockZeroZ0(y: number): void {
    if (y === 0) {
      return;
    }
    if (y === 1) {
      const address = this.fetch16();
      this.write(address, this.sp & 0xff);
      this.write((address + 1) & 0xffff, this.sp >>> 8);
      return;
    }
    if (y === 2) {
      // HW-NOTE: STOP has contradictory one-byte/two-byte documentation. For
      // test-suite compatibility this DMG stub skips the padding byte without
      // another bus cycle and then waits for an explicit wake.
      // Pan Docs, "CPU Instruction Set" and gb-opcodes "STOP errata".
      this.pc = (this.pc + 1) & 0xffff;
      this.#bus.enterStop();
      this.stopped = true;
      return;
    }

    const offset = this.signed8(this.fetch8());
    if (y === 3 || this.condition(y - 4)) {
      this.idle();
      this.pc = (this.pc + offset) & 0xffff;
    }
  }

  private executeIndirectAccumulator(p: number, q: number): void {
    const address = p === 0 ? this.bc() : p === 1 ? this.de() : this.hl();
    if (q === 0) {
      this.write(address, this.a);
    } else {
      this.a = this.read(address);
    }
    if (p === 2) {
      this.setHl(address + 1);
    } else if (p === 3) {
      this.setHl(address - 1);
    }
  }

  private executeAccumulatorControl(y: number): void {
    switch (y) {
      case 0: {
        const carry = (this.a & 0x80) !== 0;
        this.a = ((this.a << 1) | (carry ? 1 : 0)) & 0xff;
        this.setFlags(false, false, false, carry);
        return;
      }
      case 1: {
        const carry = (this.a & 0x01) !== 0;
        this.a = ((this.a >>> 1) | (carry ? 0x80 : 0)) & 0xff;
        this.setFlags(false, false, false, carry);
        return;
      }
      case 2: {
        const carryIn = this.flag(FLAG_C) ? 1 : 0;
        const carryOut = (this.a & 0x80) !== 0;
        this.a = ((this.a << 1) | carryIn) & 0xff;
        this.setFlags(false, false, false, carryOut);
        return;
      }
      case 3: {
        const carryIn = this.flag(FLAG_C) ? 0x80 : 0;
        const carryOut = (this.a & 0x01) !== 0;
        this.a = ((this.a >>> 1) | carryIn) & 0xff;
        this.setFlags(false, false, false, carryOut);
        return;
      }
      case 4:
        this.decimalAdjustAccumulator();
        return;
      case 5:
        this.a ^= 0xff;
        this.#flags = (this.#flags & (FLAG_Z | FLAG_C)) | FLAG_N | FLAG_H;
        return;
      case 6:
        this.#flags = (this.#flags & FLAG_Z) | FLAG_C;
        return;
      case 7:
        this.#flags =
          (this.#flags & FLAG_Z) | (this.flag(FLAG_C) ? 0 : FLAG_C);
        return;
      default:
        throw new Error(`Unreachable accumulator control y=${y.toString()}.`);
    }
  }

  private executeBlockThree(y: number, z: number, p: number, q: number): void {
    switch (z) {
      case 0:
        this.executeBlockThreeZ0(y);
        return;
      case 1:
        this.executeBlockThreeZ1(p, q);
        return;
      case 2:
        this.executeBlockThreeZ2(y);
        return;
      case 3:
        this.executeBlockThreeZ3(y);
        return;
      case 4:
        if (this.condition(y)) {
          const address = this.fetch16();
          this.idle();
          this.pushWithoutIdle(this.pc);
          this.pc = address;
        } else {
          this.fetch16();
        }
        return;
      case 5:
        if (q === 0) {
          this.idle();
          this.pushWithoutIdle(this.getR16Stack(p));
          return;
        }
        if (p === 0) {
          const address = this.fetch16();
          this.idle();
          this.pushWithoutIdle(this.pc);
          this.pc = address;
          return;
        }
        this.locked = true;
        return;
      case 6:
        this.executeAlu(y, this.fetch8());
        return;
      case 7:
        this.idle();
        this.pushWithoutIdle(this.pc);
        this.pc = y * 8;
        return;
      default:
        throw new Error(`Unreachable block-three z=${z.toString()}.`);
    }
  }

  private executeBlockThreeZ0(y: number): void {
    if (y <= 3) {
      this.idle();
      if (this.condition(y)) {
        const address = this.pop16();
        this.idle();
        this.pc = address;
      }
      return;
    }
    if (y === 4) {
      this.write(0xff00 | this.fetch8(), this.a);
      return;
    }
    if (y === 5) {
      const offsetByte = this.fetch8();
      const originalSp = this.sp;
      this.idle();
      this.idle();
      this.sp = (originalSp + this.signed8(offsetByte)) & 0xffff;
      this.setFlags(
        false,
        false,
        (originalSp & 0x0f) + (offsetByte & 0x0f) > 0x0f,
        (originalSp & 0xff) + offsetByte > 0xff,
      );
      return;
    }
    if (y === 6) {
      this.a = this.read(0xff00 | this.fetch8());
      return;
    }

    const offsetByte = this.fetch8();
    const originalSp = this.sp;
    this.idle();
    this.setHl(originalSp + this.signed8(offsetByte));
    this.setFlags(
      false,
      false,
      (originalSp & 0x0f) + (offsetByte & 0x0f) > 0x0f,
      (originalSp & 0xff) + offsetByte > 0xff,
    );
  }

  private executeBlockThreeZ1(p: number, q: number): void {
    if (q === 0) {
      this.setR16Stack(p, this.pop16());
      return;
    }
    if (p === 0 || p === 1) {
      const address = this.pop16();
      this.idle();
      this.pc = address;
      if (p === 1) {
        this.ime = true;
        this.#imeEnablePending = false;
      }
      return;
    }
    if (p === 2) {
      this.pc = this.hl();
      return;
    }
    this.idle();
    this.sp = this.hl();
  }

  private executeBlockThreeZ2(y: number): void {
    if (y <= 3) {
      const address = this.fetch16();
      if (this.condition(y)) {
        this.idle();
        this.pc = address;
      }
      return;
    }
    if (y === 4) {
      this.write(0xff00 | this.c, this.a);
      return;
    }
    if (y === 5) {
      this.write(this.fetch16(), this.a);
      return;
    }
    if (y === 6) {
      this.a = this.read(0xff00 | this.c);
      return;
    }
    this.a = this.read(this.fetch16());
  }

  private executeBlockThreeZ3(y: number): void {
    if (y === 0) {
      const address = this.fetch16();
      this.idle();
      this.pc = address;
      return;
    }
    if (y === 1) {
      this.executeCb(this.fetch8());
      return;
    }
    if (y === 6) {
      this.ime = false;
      this.#imeEnablePending = false;
      this.#cancelImeMaturation = true;
      return;
    }
    if (y === 7) {
      this.#imeEnablePending = true;
      return;
    }
    this.locked = true;
  }

  private executeCb(opcode: number): void {
    const x = opcode >>> 6;
    const y = (opcode >>> 3) & 0x07;
    const z = opcode & 0x07;
    const value = this.readR8(z);

    if (x === 0) {
      this.writeR8(z, this.rotateShift(y, value));
      return;
    }
    if (x === 1) {
      this.#flags =
        (this.#flags & FLAG_C) |
        ((value & (1 << y)) === 0 ? FLAG_Z : 0) |
        FLAG_H;
      return;
    }
    if (x === 2) {
      this.writeR8(z, value & ~(1 << y));
      return;
    }
    this.writeR8(z, value | (1 << y));
  }

  private rotateShift(operation: number, value: number): number {
    let result = 0;
    let carry = false;
    switch (operation) {
      case 0:
        carry = (value & 0x80) !== 0;
        result = ((value << 1) | (carry ? 1 : 0)) & 0xff;
        break;
      case 1:
        carry = (value & 0x01) !== 0;
        result = ((value >>> 1) | (carry ? 0x80 : 0)) & 0xff;
        break;
      case 2: {
        const carryIn = this.flag(FLAG_C) ? 1 : 0;
        carry = (value & 0x80) !== 0;
        result = ((value << 1) | carryIn) & 0xff;
        break;
      }
      case 3: {
        const carryIn = this.flag(FLAG_C) ? 0x80 : 0;
        carry = (value & 0x01) !== 0;
        result = ((value >>> 1) | carryIn) & 0xff;
        break;
      }
      case 4:
        carry = (value & 0x80) !== 0;
        result = (value << 1) & 0xff;
        break;
      case 5:
        carry = (value & 0x01) !== 0;
        result = ((value >>> 1) | (value & 0x80)) & 0xff;
        break;
      case 6:
        result = ((value << 4) | (value >>> 4)) & 0xff;
        carry = false;
        break;
      case 7:
        carry = (value & 0x01) !== 0;
        result = value >>> 1;
        break;
      default:
        throw new Error(`Invalid rotate/shift operation ${operation.toString()}.`);
    }
    this.setFlags(result === 0, false, false, carry);
    return result;
  }

  private executeHalt(): void {
    const pending = this.pendingInterrupts();
    if (!this.ime && pending !== 0) {
      // HW-NOTE: A pending interrupt with IME clear triggers the HALT bug. If
      // a preceding EI matures here, its interrupt return address is the HALT
      // opcode itself. Pan Docs, "HALT bug".
      if (this.#imeMaturesAfterInstruction) {
        this.pc = (this.pc - 1) & 0xffff;
        this.#haltBug = false;
      } else {
        this.#haltBug = true;
      }
      return;
    }
    this.halted = true;
  }

  private executeAlu(operation: number, value: number): void {
    const carry = this.flag(FLAG_C) ? 1 : 0;
    switch (operation) {
      case 0:
        this.addA(value, 0);
        return;
      case 1:
        this.addA(value, carry);
        return;
      case 2:
        this.subtractA(value, 0, true);
        return;
      case 3:
        this.subtractA(value, carry, true);
        return;
      case 4:
        this.a &= value;
        this.setFlags(this.a === 0, false, true, false);
        return;
      case 5:
        this.a ^= value;
        this.setFlags(this.a === 0, false, false, false);
        return;
      case 6:
        this.a |= value;
        this.setFlags(this.a === 0, false, false, false);
        return;
      case 7:
        this.subtractA(value, 0, false);
        return;
      default:
        throw new Error(`Invalid ALU operation ${operation.toString()}.`);
    }
  }

  private addA(value: number, carry: number): void {
    const original = this.a;
    const sum = original + value + carry;
    this.a = sum & 0xff;
    this.setFlags(
      this.a === 0,
      false,
      (original & 0x0f) + (value & 0x0f) + carry > 0x0f,
      sum > 0xff,
    );
  }

  private subtractA(value: number, carry: number, store: boolean): void {
    const original = this.a;
    const difference = original - value - carry;
    const result = difference & 0xff;
    this.setFlags(
      result === 0,
      true,
      (original & 0x0f) < (value & 0x0f) + carry,
      original < value + carry,
    );
    if (store) {
      this.a = result;
    }
  }

  private increment8(value: number): number {
    const result = (value + 1) & 0xff;
    this.#flags =
      (this.#flags & FLAG_C) |
      (result === 0 ? FLAG_Z : 0) |
      ((value & 0x0f) === 0x0f ? FLAG_H : 0);
    return result;
  }

  private decrement8(value: number): number {
    const result = (value - 1) & 0xff;
    this.#flags =
      (this.#flags & FLAG_C) |
      (result === 0 ? FLAG_Z : 0) |
      FLAG_N |
      ((value & 0x0f) === 0 ? FLAG_H : 0);
    return result;
  }

  private addHl(value: number): void {
    const original = this.hl();
    const sum = original + value;
    this.setHl(sum);
    this.#flags =
      (this.#flags & FLAG_Z) |
      ((original & 0x0fff) + (value & 0x0fff) > 0x0fff ? FLAG_H : 0) |
      (sum > 0xffff ? FLAG_C : 0);
  }

  private decimalAdjustAccumulator(): void {
    const subtract = this.flag(FLAG_N);
    let carry = this.flag(FLAG_C);
    let adjustment = 0;

    if (subtract) {
      if (this.flag(FLAG_H)) {
        adjustment |= 0x06;
      }
      if (carry) {
        adjustment |= 0x60;
      }
      this.a = (this.a - adjustment) & 0xff;
    } else {
      if (this.flag(FLAG_H) || (this.a & 0x0f) > 0x09) {
        adjustment |= 0x06;
      }
      if (carry || this.a > 0x99) {
        adjustment |= 0x60;
        carry = true;
      } else {
        carry = false;
      }
      this.a = (this.a + adjustment) & 0xff;
    }

    this.setFlags(this.a === 0, subtract, false, carry);
  }

  private condition(index: number): boolean {
    switch (index) {
      case 0:
        return !this.flag(FLAG_Z);
      case 1:
        return this.flag(FLAG_Z);
      case 2:
        return !this.flag(FLAG_C);
      case 3:
        return this.flag(FLAG_C);
      default:
        return false;
    }
  }

  private readR8(index: number): number {
    switch (index) {
      case 0:
        return this.b;
      case 1:
        return this.c;
      case 2:
        return this.d;
      case 3:
        return this.e;
      case 4:
        return this.h;
      case 5:
        return this.l;
      case 6:
        return this.read(this.hl());
      case 7:
        return this.a;
      default:
        throw new Error(`Invalid 8-bit register index ${index.toString()}.`);
    }
  }

  private writeR8(index: number, value: number): void {
    const byte = value & 0xff;
    switch (index) {
      case 0:
        this.b = byte;
        return;
      case 1:
        this.c = byte;
        return;
      case 2:
        this.d = byte;
        return;
      case 3:
        this.e = byte;
        return;
      case 4:
        this.h = byte;
        return;
      case 5:
        this.l = byte;
        return;
      case 6:
        this.write(this.hl(), byte);
        return;
      case 7:
        this.a = byte;
        return;
      default:
        throw new Error(`Invalid 8-bit register index ${index.toString()}.`);
    }
  }

  private getR16(index: number): number {
    switch (index) {
      case 0:
        return this.bc();
      case 1:
        return this.de();
      case 2:
        return this.hl();
      case 3:
        return this.sp;
      default:
        throw new Error(`Invalid 16-bit register index ${index.toString()}.`);
    }
  }

  private setR16(index: number, value: number): void {
    const word = value & 0xffff;
    switch (index) {
      case 0:
        this.b = word >>> 8;
        this.c = word & 0xff;
        return;
      case 1:
        this.d = word >>> 8;
        this.e = word & 0xff;
        return;
      case 2:
        this.setHl(word);
        return;
      case 3:
        this.sp = word;
        return;
      default:
        throw new Error(`Invalid 16-bit register index ${index.toString()}.`);
    }
  }

  private getR16Stack(index: number): number {
    if (index === 3) {
      return (this.a << 8) | this.f;
    }
    return this.getR16(index);
  }

  private setR16Stack(index: number, value: number): void {
    if (index === 3) {
      this.a = (value >>> 8) & 0xff;
      this.#flags = value & 0xf0;
      return;
    }
    this.setR16(index, value);
  }

  private bc(): number {
    return (this.b << 8) | this.c;
  }

  private de(): number {
    return (this.d << 8) | this.e;
  }

  private hl(): number {
    return (this.h << 8) | this.l;
  }

  private setHl(value: number): void {
    const word = value & 0xffff;
    this.h = word >>> 8;
    this.l = word & 0xff;
  }

  private fetch8(): number {
    const value = this.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return value;
  }

  private fetch16(): number {
    const low = this.fetch8();
    const high = this.fetch8();
    return low | (high << 8);
  }

  private pop16(): number {
    const low = this.read(this.sp);
    this.sp = (this.sp + 1) & 0xffff;
    const high = this.read(this.sp);
    this.sp = (this.sp + 1) & 0xffff;
    return low | (high << 8);
  }

  private pushWithoutIdle(value: number): void {
    this.sp = (this.sp - 1) & 0xffff;
    this.write(this.sp, value >>> 8);
    this.sp = (this.sp - 1) & 0xffff;
    this.write(this.sp, value & 0xff);
  }

  private read(address: number): number {
    const value = this.#bus.read(address & 0xffff);
    this.#instructionMCycles += 1;
    this.totalMCycles += 1;
    return value;
  }

  private write(address: number, value: number): void {
    this.#bus.write(address & 0xffff, value & 0xff);
    this.#instructionMCycles += 1;
    this.totalMCycles += 1;
  }

  private idle(): void {
    this.#bus.tick(1);
    this.#instructionMCycles += 1;
    this.totalMCycles += 1;
  }

  private flag(flag: number): boolean {
    return (this.#flags & flag) !== 0;
  }

  private setFlags(zero: boolean, subtract: boolean, halfCarry: boolean, carry: boolean): void {
    this.#flags =
      (zero ? FLAG_Z : 0) |
      (subtract ? FLAG_N : 0) |
      (halfCarry ? FLAG_H : 0) |
      (carry ? FLAG_C : 0);
  }

  private signed8(value: number): number {
    return value < 0x80 ? value : value - 0x100;
  }
}
