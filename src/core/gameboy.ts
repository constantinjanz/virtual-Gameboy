import { createCartridge } from "./cartridge";
import { Cpu } from "./cpu";
import { Mmu } from "./mmu";
import type { Ppu } from "./ppu";
import type { Cartridge } from "./types";

export interface GameBoyOptions {
  readonly onSerialByte?: ((value: number) => void) | undefined;
}

/** Pure DMG component wiring. Browser scheduling belongs in src/web. */
export class GameBoy {
  public readonly cartridge: Cartridge;
  public readonly mmu: Mmu;
  public readonly cpu: Cpu;
  public readonly ppu: Ppu;

  public constructor(cartridge: Cartridge, options: GameBoyOptions = {}) {
    this.cartridge = cartridge;
    this.mmu = new Mmu(cartridge, { onSerialByte: options.onSerialByte });
    this.ppu = this.mmu.ppu;
    this.cpu = new Cpu(this.mmu);
    this.cpu.resetDmg(cartridge.header.headerChecksum.stored);
  }

  public static fromRom(rom: Uint8Array, options: GameBoyOptions = {}): GameBoy {
    return new GameBoy(createCartridge(rom), options);
  }

  public stepInstruction(): number {
    return this.cpu.step();
  }

  public runFrame(): Uint8Array {
    const startingFrame = this.ppu.frameCounter;
    while (this.ppu.frameCounter === startingFrame) {
      if (this.cpu.step() === 0) {
        // STOP freezes emulated clocks until an external input source wakes the
        // CPU. Returning avoids an unbounded host loop before joypad support.
        return this.ppu.framebuffer;
      }
    }
    return this.ppu.framebuffer;
  }
}
