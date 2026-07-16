export const APU_REGISTER = {
  NR10: 0xff10,
  NR11: 0xff11,
  NR12: 0xff12,
  NR13: 0xff13,
  NR14: 0xff14,
  NR21: 0xff16,
  NR22: 0xff17,
  NR23: 0xff18,
  NR24: 0xff19,
  NR30: 0xff1a,
  NR31: 0xff1b,
  NR32: 0xff1c,
  NR33: 0xff1d,
  NR34: 0xff1e,
  NR41: 0xff20,
  NR42: 0xff21,
  NR43: 0xff22,
  NR44: 0xff23,
  NR50: 0xff24,
  NR51: 0xff25,
  NR52: 0xff26,
  WAVE_RAM_START: 0xff30,
  WAVE_RAM_END: 0xff3f,
} as const;

export type AudioSampleCallback = (left: number, right: number) => void;

export interface ApuOptions {
  readonly dividerCounter?: number;
  readonly onSample?: AudioSampleCallback | undefined;
}

const PERIOD_MASK = 0x07ff;
const PULSE_TIMER_MASK = 0x1fff;
const DMG_HPF_FACTOR_PER_M_CYCLE = 0.999958 ** 4;
const NOISE_DIVISORS: readonly number[] = [8, 16, 32, 48, 64, 80, 96, 112];
const DUTY_PATTERNS: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 1, 1, 1],
  [0, 1, 1, 1, 1, 1, 1, 0],
];
const WAVE_OUTPUT_SHIFTS: readonly number[] = [4, 0, 1, 2];

// HW-NOTE: DMG wave RAM after boot varies between physical units. This fixed
// representative dump is deterministic and matches the commonly documented
// DMG boot pattern. Pan Docs, "Power-Up Sequence" and "Audio Details".
const DMG_WAVE_RAM_BOOT = new Uint8Array([
  0x84, 0x40, 0x43, 0xaa, 0x2d, 0x78, 0x92, 0x3c,
  0x60, 0x59, 0x59, 0xb0, 0x34, 0xb8, 0x2e, 0xda,
]);

class PulseChannel {
  readonly #hasSweep: boolean;
  #active: boolean;
  #dacEnabled: boolean;
  #duty = 0;
  #period = 0;
  #periodTimer = 0;
  #dutyStep = 0;
  #dutyClockStarted: boolean;
  #firstTriggerSincePower: boolean;
  #forceFirstDutyZero = false;
  #lengthRemaining = 0;
  #lengthEnabled = false;
  #envelopeRegister: number;
  #envelopeVolume: number;
  #envelopeTimer = 8;
  #envelopeRunning = false;
  #sweepRegister = 0;
  #sweepShadow = 0;
  #sweepTimer = 8;
  #sweepEnabled = false;
  #sweepNegateUsed = false;

  public constructor(hasSweep: boolean, postBootActive: boolean) {
    this.#hasSweep = hasSweep;
    this.#active = postBootActive;
    this.#envelopeRegister = postBootActive ? 0xf3 : 0;
    this.#envelopeVolume = postBootActive ? 0x0f : 0;
    this.#dacEnabled = (this.#envelopeRegister & 0xf8) !== 0;
    this.#duty = postBootActive ? 2 : 0;
    this.#dutyClockStarted = postBootActive;
    this.#firstTriggerSincePower = !postBootActive;
  }

  public get active(): boolean {
    return this.#active;
  }

  public get dacEnabled(): boolean {
    return this.#dacEnabled;
  }

  public get duty(): number {
    return this.#duty;
  }

  public get envelopeRegister(): number {
    return this.#envelopeRegister;
  }

  public get period(): number {
    return this.#period;
  }

  public get lengthEnabled(): boolean {
    return this.#lengthEnabled;
  }

  public get sweepRegister(): number {
    return this.#sweepRegister;
  }

  public digitalOutput(): number {
    if (!this.#active || !this.#dacEnabled || this.#forceFirstDutyZero) {
      return 0;
    }
    const pattern = DUTY_PATTERNS[this.#duty];
    const bit = pattern?.[this.#dutyStep];
    if (bit === undefined) {
      throw new Error("Pulse duty state escaped its hardware range.");
    }
    return bit === 0 ? 0 : this.#envelopeVolume;
  }

  public tickTCycle(): void {
    if (!this.#dutyClockStarted) {
      return;
    }
    if (this.#periodTimer === PULSE_TIMER_MASK) {
      this.#periodTimer = this.#period << 2;
      this.#dutyStep = (this.#dutyStep + 1) & 0x07;
      this.#forceFirstDutyZero = false;
      return;
    }
    this.#periodTimer += 1;
  }

  public writeSweep(value: number): void {
    if (!this.#hasSweep) {
      return;
    }
    const oldSubtract = (this.#sweepRegister & 0x08) !== 0;
    const newSubtract = (value & 0x08) !== 0;
    this.#sweepRegister = value & 0x7f;

    // HW-NOTE: Clearing subtraction after a subtraction calculation disables
    // CH1. Pan Docs, "Audio Details - Obscure Behavior".
    if (oldSubtract && !newSubtract && this.#sweepNegateUsed) {
      this.#active = false;
    }
    // HW-NOTE: NR10 pace writes do not reload the private sweep timer. A zero
    // pace is treated as 8 when that timer expires. Pan Docs, "Sweep"; Blargg
    // dmg_sound 05, "Timer treats period 0 as 8".
  }

  public writeDutyAndLength(value: number, applyDuty: boolean): void {
    if (applyDuty) {
      this.#duty = value >>> 6;
    }
    this.#lengthRemaining = 64 - (value & 0x3f);
  }

  public writeEnvelope(value: number): void {
    const previous = this.#envelopeRegister;
    // HW-NOTE: DMG zombie-envelope behavior varies by unit. The portable
    // `$V8` -> `$08` increment is implemented; model-dependent combinations
    // are intentionally not guessed. Pan Docs, "Audio Details - Zombie mode".
    if (this.#active && (previous & 0x0f) === 0x08 && value === 0x08) {
      this.#envelopeVolume = (this.#envelopeVolume + 1) & 0x0f;
    }
    this.#envelopeRegister = value;
    this.#dacEnabled = (value & 0xf8) !== 0;
    if (!this.#dacEnabled) {
      this.#active = false;
    }
  }

  public writePeriodLow(value: number): void {
    this.#period = (this.#period & 0x0700) | value;
  }

  public writeControl(
    value: number,
    nextStepDoesNotClockLength: boolean,
    nextStepClocksEnvelope: boolean,
  ): void {
    const wasLengthEnabled = this.#lengthEnabled;
    this.#lengthEnabled = (value & 0x40) !== 0;
    this.#period = (this.#period & 0x00ff) | ((value & 0x07) << 8);

    if (
      !wasLengthEnabled &&
      this.#lengthEnabled &&
      nextStepDoesNotClockLength &&
      this.#lengthRemaining > 0
    ) {
      this.clockLength();
    }

    if ((value & 0x80) !== 0) {
      this.trigger(nextStepDoesNotClockLength, nextStepClocksEnvelope);
    }
  }

  public clockLength(): void {
    if (!this.#lengthEnabled || this.#lengthRemaining === 0) {
      return;
    }
    this.#lengthRemaining -= 1;
    if (this.#lengthRemaining === 0) {
      this.#active = false;
    }
  }

  public clockEnvelope(): void {
    this.#envelopeTimer -= 1;
    if (this.#envelopeTimer > 0) {
      return;
    }
    const pace = this.#envelopeRegister & 0x07;
    this.#envelopeTimer = pace === 0 ? 8 : pace;
    if (pace === 0 || !this.#envelopeRunning) {
      return;
    }
    const direction = (this.#envelopeRegister & 0x08) === 0 ? -1 : 1;
    const candidate = this.#envelopeVolume + direction;
    if (candidate < 0 || candidate > 0x0f) {
      this.#envelopeRunning = false;
      return;
    }
    this.#envelopeVolume = candidate;
  }

  public clockSweep(): void {
    if (!this.#hasSweep) {
      return;
    }
    this.#sweepTimer -= 1;
    if (this.#sweepTimer > 0) {
      return;
    }
    const pace = (this.#sweepRegister >>> 4) & 0x07;
    this.#sweepTimer = pace === 0 ? 8 : pace;
    if (!this.#sweepEnabled || pace === 0) {
      return;
    }

    const candidate = this.calculateSweep();
    if (candidate > PERIOD_MASK) {
      this.#active = false;
      return;
    }
    if ((this.#sweepRegister & 0x07) === 0) {
      return;
    }
    this.#sweepShadow = candidate;
    this.#period = candidate;
    if (this.calculateSweep() > PERIOD_MASK) {
      this.#active = false;
    }
  }

  public powerOff(): void {
    this.#active = false;
    this.#dacEnabled = false;
    this.#duty = 0;
    this.#period = 0;
    this.#periodTimer = 0;
    this.#dutyStep = 0;
    this.#dutyClockStarted = false;
    this.#firstTriggerSincePower = true;
    this.#forceFirstDutyZero = false;
    this.#lengthEnabled = false;
    this.#envelopeRegister = 0;
    this.#envelopeVolume = 0;
    this.#envelopeTimer = 8;
    this.#envelopeRunning = false;
    this.#sweepRegister = 0;
    this.#sweepShadow = 0;
    this.#sweepTimer = 8;
    this.#sweepEnabled = false;
    this.#sweepNegateUsed = false;
  }

  private trigger(
    nextStepDoesNotClockLength: boolean,
    nextStepClocksEnvelope: boolean,
  ): void {
    if (this.#lengthRemaining === 0) {
      this.#lengthRemaining =
        this.#lengthEnabled && nextStepDoesNotClockLength ? 63 : 64;
    }
    this.#active = this.#dacEnabled;
    // HW-NOTE: Pulse trigger preserves the frequency timer's low two bits and
    // never resets duty phase. Pan Docs, "Audio Details - Obscure Behavior".
    this.#periodTimer = (this.#period << 2) | (this.#periodTimer & 0x03);
    this.#dutyClockStarted = true;
    if (this.#firstTriggerSincePower) {
      this.#forceFirstDutyZero = true;
      this.#firstTriggerSincePower = false;
    }

    this.#envelopeVolume = this.#envelopeRegister >>> 4;
    const envelopePace = this.#envelopeRegister & 0x07;
    this.#envelopeTimer = (envelopePace === 0 ? 8 : envelopePace) +
      (nextStepClocksEnvelope ? 1 : 0);
    this.#envelopeRunning = true;

    if (this.#hasSweep) {
      this.#sweepShadow = this.#period;
      const pace = (this.#sweepRegister >>> 4) & 0x07;
      this.#sweepTimer = pace === 0 ? 8 : pace;
      const shift = this.#sweepRegister & 0x07;
      this.#sweepEnabled = pace !== 0 || shift !== 0;
      this.#sweepNegateUsed = false;
      if (shift !== 0 && this.calculateSweep() > PERIOD_MASK) {
        this.#active = false;
      }
    }
  }

  private calculateSweep(): number {
    const shift = this.#sweepRegister & 0x07;
    const delta = this.#sweepShadow >>> shift;
    if ((this.#sweepRegister & 0x08) !== 0) {
      this.#sweepNegateUsed = true;
      return this.#sweepShadow - delta;
    }
    return this.#sweepShadow + delta;
  }
}

class WaveChannel {
  #active = false;
  #dacEnabled = false;
  #lengthRemaining = 0;
  #lengthEnabled = false;
  #outputLevel = 0;
  #period = 0;
  #timerRemaining = 0;
  #position = 0;
  #sampleBuffer = 0;

  public get active(): boolean {
    return this.#active;
  }

  public get dacEnabled(): boolean {
    return this.#dacEnabled;
  }

  public get lengthEnabled(): boolean {
    return this.#lengthEnabled;
  }

  public get outputLevel(): number {
    return this.#outputLevel;
  }

  public get period(): number {
    return this.#period;
  }

  public digitalOutput(): number {
    if (!this.#active || !this.#dacEnabled) {
      return 0;
    }
    return this.#sampleBuffer >>> (WAVE_OUTPUT_SHIFTS[this.#outputLevel] ?? 4);
  }

  public tickTCycle(waveRam: Uint8Array): number | null {
    if (!this.#active) {
      return null;
    }
    this.#timerRemaining -= 1;
    if (this.#timerRemaining > 0) {
      return null;
    }
    this.#timerRemaining = this.periodDuration();
    this.#position = (this.#position + 1) & 0x1f;
    const byteIndex = this.#position >>> 1;
    const byte = readByte(waveRam, byteIndex);
    this.#sampleBuffer =
      (this.#position & 1) === 0 ? byte >>> 4 : byte & 0x0f;
    return byteIndex;
  }

  public byteFetchedAfter(tCycles: number): number | null {
    if (!this.#active || this.#timerRemaining !== tCycles) {
      return null;
    }
    return ((this.#position + 1) & 0x1f) >>> 1;
  }

  public writeDac(value: number): void {
    this.#dacEnabled = (value & 0x80) !== 0;
    if (!this.#dacEnabled) {
      this.#active = false;
    }
  }

  public writeLength(value: number): void {
    this.#lengthRemaining = 256 - value;
  }

  public writeOutputLevel(value: number): void {
    this.#outputLevel = (value >>> 5) & 0x03;
  }

  public writePeriodLow(value: number): void {
    this.#period = (this.#period & 0x0700) | value;
  }

  public writeControl(
    value: number,
    nextStepDoesNotClockLength: boolean,
    corruptWaveRam: () => void,
  ): void {
    const wasLengthEnabled = this.#lengthEnabled;
    this.#lengthEnabled = (value & 0x40) !== 0;
    this.#period = (this.#period & 0x00ff) | ((value & 0x07) << 8);
    if (
      !wasLengthEnabled &&
      this.#lengthEnabled &&
      nextStepDoesNotClockLength &&
      this.#lengthRemaining > 0
    ) {
      this.clockLength();
    }
    if ((value & 0x80) !== 0) {
      if (this.#active) {
        corruptWaveRam();
      }
      if (this.#lengthRemaining === 0) {
        this.#lengthRemaining =
          this.#lengthEnabled && nextStepDoesNotClockLength ? 255 : 256;
      }
      this.#active = this.#dacEnabled;
      // HW-NOTE: Pan Docs documents CH3's steady-state period but not the
      // DMG's measured six-T-cycle trigger startup delay. Without this delay,
      // accesses land on the opposite side of the one-fetch wave-RAM window.
      // Pan Docs, "Audio Details - Wave channel"; Blargg dmg_sound 09-12.
      this.#timerRemaining = this.periodDuration() + 6;
      this.#position = 0;
    }
  }

  public clockLength(): void {
    if (!this.#lengthEnabled || this.#lengthRemaining === 0) {
      return;
    }
    this.#lengthRemaining -= 1;
    if (this.#lengthRemaining === 0) {
      this.#active = false;
    }
  }

  public powerOff(): void {
    this.#active = false;
    this.#dacEnabled = false;
    this.#lengthEnabled = false;
    this.#outputLevel = 0;
    this.#period = 0;
    this.#timerRemaining = 0;
    this.#position = 0;
    this.#sampleBuffer = 0;
  }

  private periodDuration(): number {
    return 2 * (2048 - this.#period);
  }
}

class NoiseChannel {
  #active = false;
  #dacEnabled = false;
  #lengthRemaining = 0;
  #lengthEnabled = false;
  #envelopeRegister = 0;
  #envelopeVolume = 0;
  #envelopeTimer = 8;
  #envelopeRunning = false;
  #polynomialRegister = 0;
  #timerRemaining = 8;
  #lfsr = 0;

  public get active(): boolean {
    return this.#active;
  }

  public get dacEnabled(): boolean {
    return this.#dacEnabled;
  }

  public get lengthEnabled(): boolean {
    return this.#lengthEnabled;
  }

  public get envelopeRegister(): number {
    return this.#envelopeRegister;
  }

  public get polynomialRegister(): number {
    return this.#polynomialRegister;
  }

  public digitalOutput(): number {
    if (!this.#active || !this.#dacEnabled) {
      return 0;
    }
    return (this.#lfsr & 1) === 0 ? 0 : this.#envelopeVolume;
  }

  public tickTCycle(): void {
    if (!this.#active) {
      return;
    }
    const shift = this.#polynomialRegister >>> 4;
    if (shift >= 14) {
      return;
    }
    this.#timerRemaining -= 1;
    if (this.#timerRemaining > 0) {
      return;
    }
    this.#timerRemaining = this.periodDuration();
    const bit0 = this.#lfsr & 1;
    const bit1 = (this.#lfsr >>> 1) & 1;
    const feedback = bit0 === bit1 ? 1 : 0;
    this.#lfsr = (this.#lfsr >>> 1) | (feedback << 14);
    if ((this.#polynomialRegister & 0x08) !== 0) {
      this.#lfsr = (this.#lfsr & ~(1 << 6)) | (feedback << 6);
    }
  }

  public writeLength(value: number): void {
    this.#lengthRemaining = 64 - (value & 0x3f);
  }

  public writeEnvelope(value: number): void {
    const previous = this.#envelopeRegister;
    if (this.#active && (previous & 0x0f) === 0x08 && value === 0x08) {
      this.#envelopeVolume = (this.#envelopeVolume + 1) & 0x0f;
    }
    this.#envelopeRegister = value;
    this.#dacEnabled = (value & 0xf8) !== 0;
    if (!this.#dacEnabled) {
      this.#active = false;
    }
  }

  public writePolynomial(value: number): void {
    this.#polynomialRegister = value;
  }

  public writeControl(
    value: number,
    nextStepDoesNotClockLength: boolean,
    nextStepClocksEnvelope: boolean,
  ): void {
    const wasLengthEnabled = this.#lengthEnabled;
    this.#lengthEnabled = (value & 0x40) !== 0;
    if (
      !wasLengthEnabled &&
      this.#lengthEnabled &&
      nextStepDoesNotClockLength &&
      this.#lengthRemaining > 0
    ) {
      this.clockLength();
    }
    if ((value & 0x80) !== 0) {
      if (this.#lengthRemaining === 0) {
        this.#lengthRemaining =
          this.#lengthEnabled && nextStepDoesNotClockLength ? 63 : 64;
      }
      this.#active = this.#dacEnabled;
      this.#lfsr = 0;
      this.#timerRemaining = this.periodDuration();
      this.#envelopeVolume = this.#envelopeRegister >>> 4;
      const pace = this.#envelopeRegister & 0x07;
      this.#envelopeTimer = (pace === 0 ? 8 : pace) +
        (nextStepClocksEnvelope ? 1 : 0);
      this.#envelopeRunning = true;
    }
  }

  public clockLength(): void {
    if (!this.#lengthEnabled || this.#lengthRemaining === 0) {
      return;
    }
    this.#lengthRemaining -= 1;
    if (this.#lengthRemaining === 0) {
      this.#active = false;
    }
  }

  public clockEnvelope(): void {
    this.#envelopeTimer -= 1;
    if (this.#envelopeTimer > 0) {
      return;
    }
    const pace = this.#envelopeRegister & 0x07;
    this.#envelopeTimer = pace === 0 ? 8 : pace;
    if (pace === 0 || !this.#envelopeRunning) {
      return;
    }
    const direction = (this.#envelopeRegister & 0x08) === 0 ? -1 : 1;
    const candidate = this.#envelopeVolume + direction;
    if (candidate < 0 || candidate > 0x0f) {
      this.#envelopeRunning = false;
      return;
    }
    this.#envelopeVolume = candidate;
  }

  public powerOff(): void {
    this.#active = false;
    this.#dacEnabled = false;
    this.#lengthEnabled = false;
    this.#envelopeRegister = 0;
    this.#envelopeVolume = 0;
    this.#envelopeTimer = 8;
    this.#envelopeRunning = false;
    this.#polynomialRegister = 0;
    this.#timerRemaining = 8;
    this.#lfsr = 0;
  }

  private periodDuration(): number {
    const divisor = NOISE_DIVISORS[this.#polynomialRegister & 0x07];
    if (divisor === undefined) {
      throw new Error("Noise divisor selector escaped its hardware range.");
    }
    return divisor << (this.#polynomialRegister >>> 4);
  }
}

/** Pure DMG audio processing unit, advanced only by emulated T-cycles. */
export class Apu {
  readonly #pulse1 = new PulseChannel(true, true);
  readonly #pulse2 = new PulseChannel(false, false);
  readonly #wave = new WaveChannel();
  readonly #noise = new NoiseChannel();
  readonly #waveRam = DMG_WAVE_RAM_BOOT.slice();
  #onSample: AudioSampleCallback | undefined;
  #powered = true;
  #nextFrameStep: number;
  #nr50 = 0x77;
  #nr51 = 0xf3;
  #waveFetchByte: number | null = null;
  #leftCapacitor = 0;
  #rightCapacitor = 0;
  #lastLeftSample = 0;
  #lastRightSample = 0;
  #sampleCount = 0;

  public constructor(options: ApuOptions = {}) {
    const dividerCounter = options.dividerCounter ?? 0;
    assertWord(dividerCounter, "APU divider counter");
    this.#nextFrameStep = ((dividerCounter >>> 13) + 1) & 0x07;
    this.#onSample = options.onSample;
  }

  public get powered(): boolean {
    return this.#powered;
  }

  public get nextFrameStep(): number {
    return this.#nextFrameStep;
  }

  public get lastLeftSample(): number {
    return this.#lastLeftSample;
  }

  public get lastRightSample(): number {
    return this.#lastRightSample;
  }

  public get sampleCount(): number {
    return this.#sampleCount;
  }

  /** Attaches or detaches the host sink without changing emulated APU state. */
  public setSampleCallback(callback: AudioSampleCallback | undefined): void {
    this.#onSample = callback;
  }

  public channelDigitalOutput(channel: 1 | 2 | 3 | 4): number {
    switch (channel) {
      case 1:
        return this.#pulse1.digitalOutput();
      case 2:
        return this.#pulse2.digitalOutput();
      case 3:
        return this.#wave.digitalOutput();
      case 4:
        return this.#noise.digitalOutput();
    }
  }

  public read(address: number, cpuAccess = true): number {
    assertApuAddress(address);
    if (address >= APU_REGISTER.WAVE_RAM_START) {
      return this.readWaveRam(address, cpuAccess);
    }
    switch (address) {
      case APU_REGISTER.NR10:
        return 0x80 | this.#pulse1.sweepRegister;
      case APU_REGISTER.NR11:
        return 0x3f | (this.#pulse1.duty << 6);
      case APU_REGISTER.NR12:
        return this.#pulse1.envelopeRegister;
      case APU_REGISTER.NR13:
        return 0xff;
      case APU_REGISTER.NR14:
        return 0xbf | (this.#pulse1.lengthEnabled ? 0x40 : 0);
      case 0xff15:
        return 0xff;
      case APU_REGISTER.NR21:
        return 0x3f | (this.#pulse2.duty << 6);
      case APU_REGISTER.NR22:
        return this.#pulse2.envelopeRegister;
      case APU_REGISTER.NR23:
        return 0xff;
      case APU_REGISTER.NR24:
        return 0xbf | (this.#pulse2.lengthEnabled ? 0x40 : 0);
      case APU_REGISTER.NR30:
        return 0x7f | (this.#wave.dacEnabled ? 0x80 : 0);
      case APU_REGISTER.NR31:
        return 0xff;
      case APU_REGISTER.NR32:
        return 0x9f | (this.#wave.outputLevel << 5);
      case APU_REGISTER.NR33:
        return 0xff;
      case APU_REGISTER.NR34:
        return 0xbf | (this.#wave.lengthEnabled ? 0x40 : 0);
      case 0xff1f:
        return 0xff;
      case APU_REGISTER.NR41:
        return 0xff;
      case APU_REGISTER.NR42:
        return this.#noise.envelopeRegister;
      case APU_REGISTER.NR43:
        return this.#noise.polynomialRegister;
      case APU_REGISTER.NR44:
        return 0xbf | (this.#noise.lengthEnabled ? 0x40 : 0);
      case APU_REGISTER.NR50:
        return this.#nr50;
      case APU_REGISTER.NR51:
        return this.#nr51;
      case APU_REGISTER.NR52:
        return (
          0x70 |
          (this.#powered ? 0x80 : 0) |
          (this.#pulse1.active ? 0x01 : 0) |
          (this.#pulse2.active ? 0x02 : 0) |
          (this.#wave.active ? 0x04 : 0) |
          (this.#noise.active ? 0x08 : 0)
        );
      default:
        return 0xff;
    }
  }

  public write(address: number, value: number, cpuAccess = true): void {
    assertApuAddress(address);
    assertByte(value, "APU register value");
    if (address >= APU_REGISTER.WAVE_RAM_START) {
      this.writeWaveRam(address, value, cpuAccess);
      return;
    }
    if (address === APU_REGISTER.NR52) {
      this.writeMasterControl(value);
      return;
    }
    if (!this.#powered) {
      // HW-NOTE: On DMG, only the length portions of NRx1 remain writable
      // while NR52 is off; pulse duty bits remain cleared. Pan Docs,
      // "Audio Registers - NR52" and Blargg dmg_sound 08.
      switch (address) {
        case APU_REGISTER.NR11:
          this.#pulse1.writeDutyAndLength(value, false);
          break;
        case APU_REGISTER.NR21:
          this.#pulse2.writeDutyAndLength(value, false);
          break;
        case APU_REGISTER.NR31:
          this.#wave.writeLength(value);
          break;
        case APU_REGISTER.NR41:
          this.#noise.writeLength(value);
          break;
      }
      return;
    }

    const noLengthClockNext = (this.#nextFrameStep & 1) !== 0;
    const envelopeClockNext = this.#nextFrameStep === 7;
    switch (address) {
      case APU_REGISTER.NR10:
        this.#pulse1.writeSweep(value);
        return;
      case APU_REGISTER.NR11:
        this.#pulse1.writeDutyAndLength(value, true);
        return;
      case APU_REGISTER.NR12:
        this.#pulse1.writeEnvelope(value);
        return;
      case APU_REGISTER.NR13:
        this.#pulse1.writePeriodLow(value);
        return;
      case APU_REGISTER.NR14:
        this.#pulse1.writeControl(value, noLengthClockNext, envelopeClockNext);
        return;
      case APU_REGISTER.NR21:
        this.#pulse2.writeDutyAndLength(value, true);
        return;
      case APU_REGISTER.NR22:
        this.#pulse2.writeEnvelope(value);
        return;
      case APU_REGISTER.NR23:
        this.#pulse2.writePeriodLow(value);
        return;
      case APU_REGISTER.NR24:
        this.#pulse2.writeControl(value, noLengthClockNext, envelopeClockNext);
        return;
      case APU_REGISTER.NR30:
        this.#wave.writeDac(value);
        return;
      case APU_REGISTER.NR31:
        this.#wave.writeLength(value);
        return;
      case APU_REGISTER.NR32:
        this.#wave.writeOutputLevel(value);
        return;
      case APU_REGISTER.NR33:
        this.#wave.writePeriodLow(value);
        return;
      case APU_REGISTER.NR34:
        this.#wave.writeControl(
          value,
          noLengthClockNext,
          () => this.corruptWaveRam(this.#wave.byteFetchedAfter(2)),
        );
        return;
      case APU_REGISTER.NR41:
        this.#noise.writeLength(value);
        return;
      case APU_REGISTER.NR42:
        this.#noise.writeEnvelope(value);
        return;
      case APU_REGISTER.NR43:
        this.#noise.writePolynomial(value);
        return;
      case APU_REGISTER.NR44:
        this.#noise.writeControl(value, noLengthClockNext, envelopeClockNext);
        return;
      case APU_REGISTER.NR50:
        this.#nr50 = value;
        return;
      case APU_REGISTER.NR51:
        this.#nr51 = value;
        return;
    }
  }

  public tickMachineCycle(): void {
    this.tickTCycle(0);
    this.tickTCycle(1);
    this.tickTCycle(2);
    this.tickTCycle(3);
  }

  /** Single T-cycle step; phase 0-3 identifies the containing CPU M-cycle. */
  public tickTCycle(machineCyclePhase: 0 | 1 | 2 | 3): void {
    if (machineCyclePhase === 0) {
      this.#waveFetchByte = null;
    }
    this.#pulse1.tickTCycle();
    this.#pulse2.tickTCycle();
    const fetchedByte = this.#wave.tickTCycle(this.#waveRam);
    // HW-NOTE: Active DMG wave RAM is CPU-accessible only at CH3's byte-fetch
    // instant. CPU bus data is sampled at the end of its M-cycle, so only a
    // fetch in the final T-cycle remains visible to that access. Pan Docs,
    // "Audio Details - Wave channel"; Blargg dmg_sound 09 and 12.
    if (fetchedByte !== null && machineCyclePhase === 3) {
      this.#waveFetchByte = fetchedByte;
    }
    this.#noise.tickTCycle();
    if (machineCyclePhase === 3) {
      this.mixSample();
    }
  }

  public clockFrameSequencer(step = this.#nextFrameStep): void {
    if (!Number.isInteger(step) || step < 0 || step > 7) {
      throw new RangeError(`APU frame sequencer step must be 0-7; received ${String(step)}.`);
    }
    if (this.#powered) {
      if ((step & 1) === 0) {
        this.#pulse1.clockLength();
        this.#pulse2.clockLength();
        this.#wave.clockLength();
        this.#noise.clockLength();
      }
      if (step === 2 || step === 6) {
        this.#pulse1.clockSweep();
      }
      if (step === 7) {
        this.#pulse1.clockEnvelope();
        this.#pulse2.clockEnvelope();
        this.#noise.clockEnvelope();
      }
    }
    this.#nextFrameStep = (step + 1) & 0x07;
  }

  private writeMasterControl(value: number): void {
    const nextPowered = (value & 0x80) !== 0;
    if (nextPowered === this.#powered) {
      return;
    }
    this.#powered = nextPowered;
    if (!nextPowered) {
      this.#pulse1.powerOff();
      this.#pulse2.powerOff();
      this.#wave.powerOff();
      this.#noise.powerOff();
      this.#nr50 = 0;
      this.#nr51 = 0;
      return;
    }
    // HW-NOTE: Powering the DMG APU on resets its internal eight-step
    // sequencer, independently of the system DIV phase. Blargg dmg_sound 07,
    // "len sweep period sync"; Pan Docs, "Audio Details - DIV-APU".
    this.#nextFrameStep = 0;
    // CH3's sample buffer is reset by power-off and remains zero on power-on.
  }

  private readWaveRam(address: number, cpuAccess: boolean): number {
    if (this.#wave.active && cpuAccess) {
      return this.#waveFetchByte === null
        ? 0xff
        : readByte(this.#waveRam, this.#waveFetchByte);
    }
    return readByte(this.#waveRam, address - APU_REGISTER.WAVE_RAM_START);
  }

  private writeWaveRam(address: number, value: number, cpuAccess: boolean): void {
    if (this.#wave.active && cpuAccess) {
      if (this.#waveFetchByte !== null) {
        this.#waveRam[this.#waveFetchByte] = value;
      }
      return;
    }
    this.#waveRam[address - APU_REGISTER.WAVE_RAM_START] = value;
  }

  private corruptWaveRam(byteIndex: number | null): void {
    if (byteIndex === null) {
      return;
    }
    // HW-NOTE: A DMG CH3 retrigger takes effect two T-cycles after the CPU bus
    // write. If that instant coincides with a fetch, hardware copies either
    // the current byte or its aligned four-byte block into $FF30-$FF33. Pan
    // Docs, "Audio Details - Obscure Behavior"; Blargg dmg_sound 10.
    if (byteIndex < 4) {
      this.#waveRam[0] = readByte(this.#waveRam, byteIndex);
      return;
    }
    const start = byteIndex & ~0x03;
    const copied = new Uint8Array(4);
    for (let index = 0; index < 4; index += 1) {
      copied[index] = readByte(this.#waveRam, start + index);
    }
    this.#waveRam.set(copied, 0);
  }

  private mixSample(): void {
    let left = 0;
    let right = 0;
    const pulse1Dac = this.#pulse1.dacEnabled;
    const pulse2Dac = this.#pulse2.dacEnabled;
    const waveDac = this.#wave.dacEnabled;
    const noiseDac = this.#noise.dacEnabled;
    const anyDacEnabled = pulse1Dac || pulse2Dac || waveDac || noiseDac;

    if (pulse1Dac) {
      // HW-NOTE: DMG DAC polarity is negative: digital 0 maps to analog +1,
      // digital 15 to -1. Pan Docs, "Audio Details - DACs".
      const analog = 1 - (2 * this.#pulse1.digitalOutput()) / 15;
      if ((this.#nr51 & 0x10) !== 0) {
        left += analog;
      }
      if ((this.#nr51 & 0x01) !== 0) {
        right += analog;
      }
    }
    if (pulse2Dac) {
      const analog = 1 - (2 * this.#pulse2.digitalOutput()) / 15;
      if ((this.#nr51 & 0x20) !== 0) {
        left += analog;
      }
      if ((this.#nr51 & 0x02) !== 0) {
        right += analog;
      }
    }
    if (waveDac) {
      const analog = 1 - (2 * this.#wave.digitalOutput()) / 15;
      if ((this.#nr51 & 0x40) !== 0) {
        left += analog;
      }
      if ((this.#nr51 & 0x04) !== 0) {
        right += analog;
      }
    }
    if (noiseDac) {
      const analog = 1 - (2 * this.#noise.digitalOutput()) / 15;
      if ((this.#nr51 & 0x80) !== 0) {
        left += analog;
      }
      if ((this.#nr51 & 0x08) !== 0) {
        right += analog;
      }
    }
    left *= (((this.#nr50 >>> 4) & 0x07) + 1) / 8 / 4;
    right *= ((this.#nr50 & 0x07) + 1) / 8 / 4;

    if (anyDacEnabled) {
      const filteredLeft = left - this.#leftCapacitor;
      const filteredRight = right - this.#rightCapacitor;
      this.#leftCapacitor = left - filteredLeft * DMG_HPF_FACTOR_PER_M_CYCLE;
      this.#rightCapacitor = right - filteredRight * DMG_HPF_FACTOR_PER_M_CYCLE;
      this.#lastLeftSample = filteredLeft;
      this.#lastRightSample = filteredRight;
    } else {
      // HW-NOTE: DMG DAC disable has a short analog, model-dependent settling
      // transient. The deterministic core disconnects it immediately instead
      // of inventing a unit-specific fade. Pan Docs, "Audio Details - DACs".
      this.#lastLeftSample = 0;
      this.#lastRightSample = 0;
    }
    this.#sampleCount += 1;
    this.#onSample?.(this.#lastLeftSample, this.#lastRightSample);
  }
}

function assertApuAddress(address: number): void {
  const register = address >= 0xff10 && address <= 0xff26;
  const waveRam = address >= APU_REGISTER.WAVE_RAM_START && address <= APU_REGISTER.WAVE_RAM_END;
  if (!Number.isInteger(address) || (!register && !waveRam)) {
    throw new RangeError(`Address must be a DMG APU register; received ${formatHex(address)}.`);
  }
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`${label} must be an integer byte; received ${String(value)}.`);
  }
}

function assertWord(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new RangeError(`${label} must be an integer word; received ${String(value)}.`);
  }
}

function readByte(array: Uint8Array, index: number): number {
  const value = array[index];
  if (value === undefined) {
    throw new RangeError(`APU array index is out of range: ${String(index)}.`);
  }
  return value;
}

function formatHex(value: number): string {
  return Number.isInteger(value)
    ? `$${value.toString(16).toUpperCase().padStart(4, "0")}`
    : String(value);
}
