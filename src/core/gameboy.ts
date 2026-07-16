import type { Apu, AudioSampleCallback } from "./apu";
import { createCartridge } from "./cartridge";
import { Cpu } from "./cpu";
import type { Joypad, JoypadButton } from "./joypad";
import { Mmu } from "./mmu";
import type { Ppu } from "./ppu";
import type { Cartridge } from "./types";

export interface GameBoyOptions {
  readonly onSerialByte?: ((value: number) => void) | undefined;
  readonly onAudioSample?: AudioSampleCallback | undefined;
}

/** Pure DMG component wiring. Browser scheduling belongs in src/web. */
export class GameBoy {
  public readonly cartridge: Cartridge;
  public readonly mmu: Mmu;
  public readonly cpu: Cpu;
  public readonly ppu: Ppu;
  public readonly apu: Apu;
  public readonly joypad: Joypad;

  public constructor(cartridge: Cartridge, options: GameBoyOptions = {}) {
    this.cartridge = cartridge;
    this.mmu = new Mmu(cartridge, {
      onSerialByte: options.onSerialByte,
      onAudioSample: options.onAudioSample,
    });
    this.ppu = this.mmu.ppu;
    this.apu = this.mmu.apu;
    this.joypad = this.mmu.joypad;
    this.cpu = new Cpu(this.mmu);
    this.cpu.resetDmg(cartridge.header.headerChecksum.stored);
  }

  public static fromRom(rom: Uint8Array, options: GameBoyOptions = {}): GameBoy {
    return new GameBoy(createCartridge(rom), options);
  }

  public stepInstruction(): number {
    return this.cpu.step();
  }

  public setJoypadButton(button: JoypadButton, pressed: boolean): void {
    this.wakeFromJoypadEdge(this.joypad.setButton(button, pressed));
  }

  public setJoypadState(pressedButtons: number): void {
    this.wakeFromJoypadEdge(this.joypad.setPressedButtons(pressedButtons));
  }

  public runFrame(): Uint8Array {
    const startingFrame = this.ppu.frameCounter;
    while (this.ppu.frameCounter === startingFrame) {
      if (this.cpu.step() === 0) {
        // STOP freezes emulated clocks until an external input source wakes the
        // CPU. Returning lets the host scheduler wait for that external edge.
        return this.ppu.framebuffer;
      }
    }
    return this.ppu.framebuffer;
  }

  private wakeFromJoypadEdge(fallingEdge: boolean): void {
    if (fallingEdge && this.cpu.stopped) {
      // HW-NOTE: On DMG, STOP is terminated by a selected P10-P13 line going
      // low independently of IE/IME. The same edge also requests joypad IF.
      // Pan Docs, "Reducing Power Consumption - Using the STOP Instruction".
      this.cpu.wakeFromStop();
    }
  }
}
