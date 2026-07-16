export const PPU_WIDTH = 160;
export const PPU_HEIGHT = 144;
export const DOTS_PER_SCANLINE = 456;
export const SCANLINES_PER_FRAME = 154;
export const DOTS_PER_FRAME = DOTS_PER_SCANLINE * SCANLINES_PER_FRAME;

export const PPU_REGISTER = {
  LCDC: 0xff40,
  STAT: 0xff41,
  SCY: 0xff42,
  SCX: 0xff43,
  LY: 0xff44,
  LYC: 0xff45,
  BGP: 0xff47,
  OBP0: 0xff48,
  OBP1: 0xff49,
  WY: 0xff4a,
  WX: 0xff4b,
} as const;

export type PpuMode = 0 | 1 | 2 | 3;

export interface PpuOptions {
  readonly requestVBlankInterrupt?: (() => void) | undefined;
  readonly requestStatInterrupt?: (() => void) | undefined;
}

const VRAM_START = 0x8000;
const VRAM_END = 0x9fff;
const OAM_START = 0xfe00;
const OAM_END = 0xfe9f;
const VRAM_SIZE = VRAM_END - VRAM_START + 1;
const OAM_SIZE = OAM_END - OAM_START + 1;
const MODE_2_DOTS = 80;
const BASE_MODE_3_DOTS = 172;
const MAX_MODE_3_DOTS = 289;
const VBLANK_START_LINE = 144;
const LAST_SCANLINE = 153;
const MAX_LINE_SPRITES = 10;
const SPRITE_BYTES = 4;

const LCD_ENABLE = 0x80;
const WINDOW_TILE_MAP = 0x40;
const WINDOW_ENABLE = 0x20;
const TILE_DATA_SELECT = 0x10;
const BG_TILE_MAP = 0x08;
const SPRITE_SIZE = 0x04;
const SPRITE_ENABLE = 0x02;
const BG_WINDOW_ENABLE = 0x01;

const STAT_WRITABLE_MASK = 0x78;
const STAT_COINCIDENCE = 0x04;
const STAT_UNUSED_BIT = 0x80;
const STAT_LYC_INTERRUPT = 0x40;
const STAT_MODE_2_INTERRUPT = 0x20;
const STAT_MODE_1_INTERRUPT = 0x10;
const STAT_MODE_0_INTERRUPT = 0x08;

const noopInterruptRequest = (): void => undefined;

/**
 * Dot-driven DMG LCD controller with scanline pixel composition.
 *
 * Timing and bus arbitration advance per dot; the renderer snapshots a line at
 * the Mode 3 to Mode 0 boundary. This is sufficient for dmg-acid2, whose raster
 * register writes occur in Mode 2, but it intentionally does not claim a FIFO
 * implementation for arbitrary mid-Mode-3 effects.
 */
export class Ppu {
  public readonly framebuffer = new Uint8Array(PPU_WIDTH * PPU_HEIGHT);

  readonly #vram = new Uint8Array(VRAM_SIZE);
  readonly #oam = new Uint8Array(OAM_SIZE);
  readonly #backgroundColorIds = new Uint8Array(PPU_WIDTH);
  readonly #lineSpriteIndices = new Uint8Array(MAX_LINE_SPRITES);
  readonly #lineSpriteYs = new Uint8Array(MAX_LINE_SPRITES);
  readonly #lineSpriteXs = new Uint8Array(MAX_LINE_SPRITES);
  readonly #lineSpriteTiles = new Uint8Array(MAX_LINE_SPRITES);
  readonly #lineSpriteAttributes = new Uint8Array(MAX_LINE_SPRITES);
  readonly #sortedSpriteSlots = new Uint8Array(MAX_LINE_SPRITES);
  readonly #fetchSpriteSlots = new Uint8Array(MAX_LINE_SPRITES);
  readonly #spriteFetchDots = new Uint16Array(MAX_LINE_SPRITES);
  readonly #consideredSpriteTiles = new Int16Array(MAX_LINE_SPRITES);
  readonly #requestVBlankInterrupt: () => void;
  readonly #requestStatInterrupt: () => void;

  #lcdc = 0x91;
  #statSelect = 0x00;
  #scy = 0x00;
  #scx = 0x00;
  #ly = 0x00;
  #lyc = 0x00;
  #bgp = 0xfc;
  #obp0 = 0x00;
  #obp1 = 0x00;
  #wy = 0x00;
  #wx = 0x00;

  #mode: PpuMode = 1;
  #lineDot = 0;
  #mode3EndDot = MODE_2_DOTS + BASE_MODE_3_DOTS;
  #lineSpriteCount = 0;
  #windowLine = 0;
  #windowTriggered = false;
  #windowDrawnThisLine = false;
  #statLine = false;
  #pendingStatSelect: number | null = null;
  #statWriteDotsRemaining = 0;
  #oamDmaIndex: number | null = null;
  #spriteFetchCount = 0;
  #nextSpriteFetch = 0;
  #blankFirstFrame = false;
  #normalizeHandoffOnFirstDot = true;
  #frameCounter = 0;

  public constructor(options: PpuOptions = {}) {
    this.#requestVBlankInterrupt = options.requestVBlankInterrupt ?? noopInterruptRequest;
    this.#requestStatInterrupt = options.requestStatInterrupt ?? noopInterruptRequest;

    // HW-NOTE: Pan Docs records LCDC=$91, STAT=$85, and LY=$00 at DMG boot-ROM
    // hand-off, but does not define the hidden dot phase that produced this
    // otherwise synthetic Mode-1/LY-0 snapshot. It is preserved until the first
    // emulated dot, then normalized to the start of visible line 0 Mode 2.
    // Pan Docs, "Power-Up Sequence - Hardware registers".
    this.#statLine = this.computeStatLine();
  }

  public get mode(): PpuMode {
    return (this.#lcdc & LCD_ENABLE) === 0 ? 0 : this.#mode;
  }

  public get ly(): number {
    return this.#ly;
  }

  public get lineDot(): number {
    return this.#lineDot;
  }

  public get frameCounter(): number {
    return this.#frameCounter;
  }

  public get lcdEnabled(): boolean {
    return (this.#lcdc & LCD_ENABLE) !== 0;
  }

  public readVram(address: number, cpuAccess: boolean): number {
    const index = vramIndex(address);
    if (cpuAccess && this.lcdEnabled && this.#mode === 3) {
      // HW-NOTE: CPU VRAM reads during Mode 3 are blocked. Pan Docs,
      // "Accessing VRAM and OAM". Open bus is modeled deterministically as $FF.
      return 0xff;
    }
    return readArray(this.#vram, index, "VRAM");
  }

  public writeVram(address: number, value: number, cpuAccess: boolean): void {
    assertByte(value, "VRAM value");
    const index = vramIndex(address);
    if (cpuAccess && this.lcdEnabled && this.#mode === 3) {
      return;
    }
    this.#vram[index] = value;
  }

  public readOam(address: number, cpuAccess: boolean): number {
    const index = oamIndex(address);
    if (cpuAccess && this.lcdEnabled && (this.#mode === 2 || this.#mode === 3)) {
      // HW-NOTE: CPU OAM reads are blocked during Modes 2 and 3. Pan Docs,
      // "Accessing VRAM and OAM".
      return 0xff;
    }
    return readArray(this.#oam, index, "OAM");
  }

  public writeOam(address: number, value: number, cpuAccess: boolean): void {
    assertByte(value, "OAM value");
    const index = oamIndex(address);
    if (cpuAccess && this.lcdEnabled && (this.#mode === 2 || this.#mode === 3)) {
      return;
    }
    this.#oam[index] = value;
  }

  public writeOamDmaByte(index: number, value: number): void {
    assertIndex(index, OAM_SIZE, "OAM DMA index");
    assertByte(value, "OAM DMA value");
    this.#oam[index] = value;
  }

  public setOamDmaState(index: number | null): void {
    if (index !== null) {
      assertIndex(index, OAM_SIZE, "OAM DMA index");
    }
    this.#oamDmaIndex = index;
  }

  public readRegister(address: number): number {
    switch (address) {
      case PPU_REGISTER.LCDC:
        return this.#lcdc;
      case PPU_REGISTER.STAT:
        return (
          STAT_UNUSED_BIT |
          this.#statSelect |
          (this.#ly === this.#lyc ? STAT_COINCIDENCE : 0) |
          this.mode
        );
      case PPU_REGISTER.SCY:
        return this.#scy;
      case PPU_REGISTER.SCX:
        return this.#scx;
      case PPU_REGISTER.LY:
        return this.#ly;
      case PPU_REGISTER.LYC:
        return this.#lyc;
      case PPU_REGISTER.BGP:
        return this.#bgp;
      case PPU_REGISTER.OBP0:
        return this.#obp0;
      case PPU_REGISTER.OBP1:
        return this.#obp1;
      case PPU_REGISTER.WY:
        return this.#wy;
      case PPU_REGISTER.WX:
        return this.#wx;
      default:
        throw new RangeError(`Address ${formatHex(address)} is not a PPU register.`);
    }
  }

  public writeRegister(address: number, value: number): void {
    assertByte(value, "PPU register value");
    switch (address) {
      case PPU_REGISTER.LCDC:
        this.writeLcdc(value);
        return;
      case PPU_REGISTER.STAT:
        this.writeStat(value);
        return;
      case PPU_REGISTER.SCY:
        this.#scy = value;
        return;
      case PPU_REGISTER.SCX:
        this.#scx = value;
        return;
      case PPU_REGISTER.LY:
        // HW-NOTE: LY is read-only. Pan Docs, "LCD Status Registers - LY".
        return;
      case PPU_REGISTER.LYC:
        this.#lyc = value;
        this.updateStatLine();
        return;
      case PPU_REGISTER.BGP:
        this.#bgp = value;
        return;
      case PPU_REGISTER.OBP0:
        this.#obp0 = value;
        return;
      case PPU_REGISTER.OBP1:
        this.#obp1 = value;
        return;
      case PPU_REGISTER.WY:
        this.#wy = value;
        if (this.lcdEnabled && this.#ly < PPU_HEIGHT && this.#lineDot < MODE_2_DOTS && this.#ly === value) {
          this.#windowTriggered = true;
        }
        return;
      case PPU_REGISTER.WX:
        this.#wx = value;
        return;
      default:
        throw new RangeError(`Address ${formatHex(address)} is not a PPU register.`);
    }
  }

  public tickDots(dots: number): void {
    if (!Number.isSafeInteger(dots) || dots < 0) {
      throw new RangeError(`PPU dot count must be a non-negative safe integer; received ${String(dots)}.`);
    }
    this.advanceDots(dots);
  }

  public tickMachineCycle(): void {
    if (!this.lcdEnabled && this.#statWriteDotsRemaining === 0) {
      return;
    }
    if (
      this.lcdEnabled &&
      !this.#normalizeHandoffOnFirstDot &&
      this.#statWriteDotsRemaining === 0 &&
      this.#lineDot + 4 < this.nextBoundaryDot()
    ) {
      this.#lineDot += 4;
      return;
    }
    this.advanceDots(4);
  }

  private advanceDots(dots: number): void {
    if (dots === 0) {
      return;
    }
    if (!this.lcdEnabled) {
      this.advancePendingStatWrite(dots);
      return;
    }

    if (this.#normalizeHandoffOnFirstDot) {
      this.#normalizeHandoffOnFirstDot = false;
      this.#mode = 2;
      this.beginOamScan();
      this.updateWindowTrigger();
      this.updateStatLine();
    }

    let remaining = dots;
    while (remaining > 0) {
      const boundary = this.nextBoundaryDot();
      const statWriteDistance =
        this.#statWriteDotsRemaining === 0 ? Number.POSITIVE_INFINITY : this.#statWriteDotsRemaining;
      const advance = Math.min(remaining, boundary - this.#lineDot, statWriteDistance);
      const completesStatWrite =
        this.#statWriteDotsRemaining !== 0 && advance === this.#statWriteDotsRemaining;
      this.#lineDot += advance;
      remaining -= advance;
      if (this.#statWriteDotsRemaining !== 0) {
        this.#statWriteDotsRemaining -= advance;
      }
      if (this.#lineDot === boundary) {
        this.processBoundary();
      }
      if (completesStatWrite) {
        this.commitPendingStatWrite();
      }
    }
  }

  private nextBoundaryDot(): number {
    if (this.#ly >= VBLANK_START_LINE) {
      return DOTS_PER_SCANLINE;
    }
    if (this.#lineDot < MODE_2_DOTS) {
      return Math.min(MODE_2_DOTS, this.#lineDot + (2 - (this.#lineDot & 1)));
    }
    if (this.#lineDot < this.#mode3EndDot) {
      const fetchDot =
        this.#nextSpriteFetch < this.#spriteFetchCount
          ? readArray(this.#spriteFetchDots, this.#nextSpriteFetch, "sprite fetch schedule")
          : this.#mode3EndDot;
      return Math.min(fetchDot, this.#mode3EndDot);
    }
    return DOTS_PER_SCANLINE;
  }

  private processBoundary(): void {
    if (this.#lineDot === DOTS_PER_SCANLINE) {
      this.advanceScanline();
      return;
    }
    if (this.#lineDot <= MODE_2_DOTS) {
      this.scanOamEntry((this.#lineDot >>> 1) - 1);
      if (this.#lineDot !== MODE_2_DOTS) {
        return;
      }
      this.#windowDrawnThisLine = this.windowCanDrawThisLine();
      this.#mode3EndDot = MODE_2_DOTS + this.calculateMode3Dots();
      this.setMode(3);
      return;
    }

    this.fetchScheduledSprites();
    if (this.#lineDot !== this.#mode3EndDot) {
      return;
    }

    this.renderScanline();
    if (this.#windowDrawnThisLine) {
      this.#windowLine = (this.#windowLine + 1) & 0xff;
    }
    this.setMode(0);
  }

  private advanceScanline(): void {
    this.#lineDot = 0;
    this.#windowDrawnThisLine = false;

    if (this.#ly === LAST_SCANLINE) {
      this.#ly = 0;
      this.#windowLine = 0;
      this.#windowTriggered = false;
      this.#blankFirstFrame = false;
      if (this.#frameCounter === Number.MAX_SAFE_INTEGER) {
        throw new RangeError("PPU frame counter exceeded the largest safe integer.");
      }
      this.#frameCounter += 1;
      this.beginOamScan();
      this.updateWindowTrigger();
      this.setMode(2);
      return;
    }

    this.#ly += 1;
    if (this.#ly === VBLANK_START_LINE) {
      this.setMode(1);
      // HW-NOTE: VBlank is requested on entry to LY=144 / Mode 1. Pan Docs,
      // "Rendering overview - PPU modes" and "Interrupt Sources".
      this.#requestVBlankInterrupt();
      return;
    }

    if (this.#ly < VBLANK_START_LINE) {
      this.beginOamScan();
      this.updateWindowTrigger();
      this.setMode(2);
    } else {
      this.updateStatLine();
    }
  }

  private writeLcdc(value: number): void {
    const wasEnabled = this.lcdEnabled;
    this.#lcdc = value;
    const enabled = this.lcdEnabled;
    if (wasEnabled && !enabled) {
      // HW-NOTE: Disabling LCD immediately resets LY/mode, grants memory
      // access, resets window state, and blanks the DMG display. Pan Docs,
      // "LCD Control - LCDC.7".
      this.#ly = 0;
      this.#lineDot = 0;
      this.#mode = 0;
      this.#windowLine = 0;
      this.#windowTriggered = false;
      this.#windowDrawnThisLine = false;
      this.#lineSpriteCount = 0;
      this.#normalizeHandoffOnFirstDot = false;
      this.framebuffer.fill(0);
      this.updateStatLine();
      return;
    }

    if (!wasEnabled && enabled) {
      this.#ly = 0;
      this.#lineDot = 0;
      this.#mode = 2;
      this.#windowLine = 0;
      this.#windowTriggered = false;
      this.#windowDrawnThisLine = false;
      this.#lineSpriteCount = 0;
      this.#blankFirstFrame = true;
      this.beginOamScan();
      this.updateWindowTrigger();
      this.updateStatLine();
      return;
    }

    this.updateStatLine();
  }

  private writeStat(value: number): void {
    // HW-NOTE: On DMG, a STAT write installs $FF for one M-cycle before the
    // requested enable bits take effect. Keeping the transient for four dots
    // matters when a mode or coincidence edge occurs during that M-cycle.
    // Pan Docs, "LCD Status Registers - Spurious STAT interrupts".
    this.#pendingStatSelect = value & STAT_WRITABLE_MASK;
    this.#statWriteDotsRemaining = 4;
    this.#statSelect = STAT_WRITABLE_MASK;
    this.updateStatLine();
  }

  private advancePendingStatWrite(dots: number): void {
    if (this.#statWriteDotsRemaining === 0) {
      return;
    }
    if (dots < this.#statWriteDotsRemaining) {
      this.#statWriteDotsRemaining -= dots;
      return;
    }
    this.#statWriteDotsRemaining = 0;
    this.commitPendingStatWrite();
  }

  private commitPendingStatWrite(): void {
    const select = this.#pendingStatSelect;
    if (select === null) {
      throw new Error("STAT write completed without a pending value.");
    }
    this.#pendingStatSelect = null;
    this.#statSelect = select;
    this.updateStatLine();
  }

  private setMode(mode: PpuMode): void {
    if (this.#mode === mode) {
      this.updateStatLine();
      return;
    }
    this.#mode = mode;
    this.updateStatLine();
  }

  private computeStatLine(): boolean {
    if (!this.lcdEnabled) {
      return false;
    }
    return (
      (this.#mode === 0 && (this.#statSelect & STAT_MODE_0_INTERRUPT) !== 0) ||
      (this.#mode === 1 && (this.#statSelect & STAT_MODE_1_INTERRUPT) !== 0) ||
      (this.#mode === 2 && (this.#statSelect & STAT_MODE_2_INTERRUPT) !== 0) ||
      (this.#ly === this.#lyc && (this.#statSelect & STAT_LYC_INTERRUPT) !== 0)
    );
  }

  private updateStatLine(): void {
    const nextLine = this.computeStatLine();
    if (!this.#statLine && nextLine) {
      // HW-NOTE: All STAT sources feed one shared interrupt line. Only a
      // low-to-high edge requests IF, which reproduces STAT blocking across
      // adjacent enabled conditions. Pan Docs, "Interrupt Sources - STAT".
      this.#requestStatInterrupt();
    }
    this.#statLine = nextLine;
  }

  private updateWindowTrigger(): void {
    // HW-NOTE: WY is a trigger for an internal line counter rather than a
    // continuously subtracted coordinate. Pan Docs, "Tile Maps - Window".
    if (this.#ly < PPU_HEIGHT && this.#ly === this.#wy) {
      this.#windowTriggered = true;
    }
  }

  private windowCanDrawThisLine(): boolean {
    return (
      this.#windowTriggered &&
      (this.#lcdc & BG_WINDOW_ENABLE) !== 0 &&
      (this.#lcdc & WINDOW_ENABLE) !== 0 &&
      this.#wx <= 166
    );
  }

  private beginOamScan(): void {
    this.#lineSpriteCount = 0;
    this.#spriteFetchCount = 0;
    this.#nextSpriteFetch = 0;
  }

  private scanOamEntry(sprite: number): void {
    if (this.#lineSpriteCount === MAX_LINE_SPRITES || this.#oamDmaIndex !== null) {
      // HW-NOTE: Mode 2 examines one OAM entry every two dots. On most DMG
      // revisions, an entry examined during DMA is observed as off-screen;
      // entries examined before or after the transfer retain their normal
      // result. Pan Docs, "OAM DMA Transfer - OAM DMA bus conflicts".
      return;
    }

    const height = (this.#lcdc & SPRITE_SIZE) === 0 ? 8 : 16;
    const base = sprite * SPRITE_BYTES;
    const rawY = readArray(this.#oam, base, "OAM");
    const y = rawY - 16;
    if (this.#ly < y || this.#ly >= y + height) {
      return;
    }

    const slot = this.#lineSpriteCount;
    this.#lineSpriteIndices[slot] = sprite;
    this.#lineSpriteYs[slot] = rawY;
    this.#lineSpriteXs[slot] = readArray(this.#oam, base + 1, "OAM");
    this.#lineSpriteCount += 1;
  }

  private calculateMode3Dots(): number {
    let duration = BASE_MODE_3_DOTS + (this.#scx & 0x07);
    if (this.#windowDrawnThisLine) {
      duration += 6;
    }
    if ((this.#lcdc & SPRITE_ENABLE) === 0) {
      return duration;
    }

    for (let index = 0; index < this.#lineSpriteCount; index += 1) {
      this.#sortedSpriteSlots[index] = index;
    }
    this.sortSpritesByDrawingPriority();

    let consideredCount = 0;
    const windowStart = this.#wx - 7;
    for (let order = 0; order < this.#lineSpriteCount; order += 1) {
      const slot = readArray(this.#sortedSpriteSlots, order, "sorted sprite list");
      const rawX = readArray(this.#lineSpriteXs, slot, "line sprite X list");
      if (rawX >= 168) {
        continue;
      }

      const fetch = this.#spriteFetchCount;
      this.#fetchSpriteSlots[fetch] = slot;
      this.#spriteFetchDots[fetch] = MODE_2_DOTS + 12 + Math.max(0, rawX - 8);
      this.#spriteFetchCount += 1;
      if (rawX === 0) {
        duration += 11;
        continue;
      }

      const left = rawX - 8;
      const usesWindow = this.#windowDrawnThisLine && left >= windowStart;
      const sourceX = usesWindow ? left - windowStart : left + this.#scx;
      const tileKey = (usesWindow ? 0x4000 : 0) | (sourceX >> 3);
      let alreadyConsidered = false;
      for (let index = 0; index < consideredCount; index += 1) {
        if (this.#consideredSpriteTiles[index] === tileKey) {
          alreadyConsidered = true;
          break;
        }
      }
      if (!alreadyConsidered) {
        this.#consideredSpriteTiles[consideredCount] = tileKey;
        consideredCount += 1;
        duration += Math.max(0, 7 - (sourceX & 0x07) - 2);
      }
      duration += 6;
    }

    // HW-NOTE: Mode 3 is 172-289 dots; all fetch stalls shorten HBlank so the
    // total scanline remains 456 dots. Pan Docs, "Rendering - Mode 3 length".
    return Math.min(MAX_MODE_3_DOTS, duration);
  }

  private sortSpritesByDrawingPriority(): void {
    for (let index = 1; index < this.#lineSpriteCount; index += 1) {
      const slot = readArray(this.#sortedSpriteSlots, index, "sorted sprite list");
      const sprite = readArray(this.#lineSpriteIndices, slot, "line sprite list");
      const spriteX = readArray(this.#lineSpriteXs, slot, "line sprite X list");
      let destination = index;
      while (destination > 0) {
        const previousSlot = readArray(this.#sortedSpriteSlots, destination - 1, "sorted sprite list");
        const previous = readArray(this.#lineSpriteIndices, previousSlot, "line sprite list");
        const previousX = readArray(this.#lineSpriteXs, previousSlot, "line sprite X list");
        if (previousX < spriteX || (previousX === spriteX && previous < sprite)) {
          break;
        }
        this.#sortedSpriteSlots[destination] = previousSlot;
        destination -= 1;
      }
      this.#sortedSpriteSlots[destination] = slot;
    }
  }

  private fetchScheduledSprites(): void {
    while (this.#nextSpriteFetch < this.#spriteFetchCount) {
      const fetch = this.#nextSpriteFetch;
      if (readArray(this.#spriteFetchDots, fetch, "sprite fetch schedule") !== this.#lineDot) {
        return;
      }
      const slot = readArray(this.#fetchSpriteSlots, fetch, "sprite fetch list");
      const sprite = readArray(this.#lineSpriteIndices, slot, "line sprite list");
      let source = sprite * SPRITE_BYTES + 2;
      if (this.#oamDmaIndex !== null) {
        // HW-NOTE: During Mode 3 DMA conflict, the object fetcher receives the
        // 16-bit word currently being written rather than the selected object's
        // tile/attribute word. The fetch phase follows this scanline renderer's
        // pixel-position schedule. Pan Docs, "OAM DMA bus conflicts".
        source = this.#oamDmaIndex & 0xfe;
      }
      this.#lineSpriteTiles[slot] = readArray(this.#oam, source, "OAM object fetch");
      this.#lineSpriteAttributes[slot] = readArray(this.#oam, source + 1, "OAM object fetch");
      this.#nextSpriteFetch += 1;
    }
  }

  private renderScanline(): void {
    if (this.#ly >= PPU_HEIGHT) {
      return;
    }

    const outputOffset = this.#ly * PPU_WIDTH;
    for (let x = 0; x < PPU_WIDTH; x += 1) {
      const colorId = this.backgroundWindowColorId(x);
      this.#backgroundColorIds[x] = colorId;
      this.framebuffer[outputOffset + x] = this.#blankFirstFrame ? 0 : paletteShade(this.#bgp, colorId);
    }

    if (this.#blankFirstFrame || (this.#lcdc & SPRITE_ENABLE) === 0) {
      return;
    }

    for (let x = 0; x < PPU_WIDTH; x += 1) {
      this.renderSpritePixel(x, outputOffset);
    }
  }

  private backgroundWindowColorId(screenX: number): number {
    if ((this.#lcdc & BG_WINDOW_ENABLE) === 0) {
      return 0;
    }

    const windowStart = this.#wx - 7;
    if (this.#windowDrawnThisLine && screenX >= windowStart) {
      const windowX = screenX - windowStart;
      return this.tileMapColorId(
        (this.#lcdc & WINDOW_TILE_MAP) === 0 ? 0x9800 : 0x9c00,
        windowX,
        this.#windowLine,
      );
    }

    return this.tileMapColorId(
      (this.#lcdc & BG_TILE_MAP) === 0 ? 0x9800 : 0x9c00,
      (this.#scx + screenX) & 0xff,
      (this.#scy + this.#ly) & 0xff,
    );
  }

  private tileMapColorId(mapAddress: number, pixelX: number, pixelY: number): number {
    const tileColumn = (pixelX >>> 3) & 0x1f;
    const tileRow = (pixelY >>> 3) & 0x1f;
    const mapIndex = mapAddress - VRAM_START + tileRow * 32 + tileColumn;
    const tileNumber = readArray(this.#vram, mapIndex, "VRAM tile map");
    const tileAddress =
      (this.#lcdc & TILE_DATA_SELECT) !== 0
        ? 0x8000 + tileNumber * 16
        : 0x9000 + signedByte(tileNumber) * 16;
    return this.tileColorId(tileAddress, pixelY & 0x07, pixelX & 0x07);
  }

  private tileColorId(tileAddress: number, row: number, column: number): number {
    const rowAddress = tileAddress - VRAM_START + row * 2;
    const low = readArray(this.#vram, rowAddress, "VRAM tile data");
    const high = readArray(this.#vram, rowAddress + 1, "VRAM tile data");
    const bit = 7 - column;
    return ((high >>> bit) & 1) << 1 | ((low >>> bit) & 1);
  }

  private renderSpritePixel(screenX: number, outputOffset: number): void {
    let winningSlot = -1;
    let winningSprite = 0x100;
    let winningRawX = 0x100;
    let winningColorId = 0;

    for (let slot = 0; slot < this.#lineSpriteCount; slot += 1) {
      const sprite = readArray(this.#lineSpriteIndices, slot, "line sprite list");
      const rawX = readArray(this.#lineSpriteXs, slot, "line sprite X list");
      const left = rawX - 8;
      if (screenX < left || screenX >= left + 8) {
        continue;
      }

      const attributes = readArray(this.#lineSpriteAttributes, slot, "line sprite attributes");
      const sourceColumn = (attributes & 0x20) === 0 ? screenX - left : 7 - (screenX - left);
      const colorId = this.spriteColorId(slot, attributes, sourceColumn);
      if (colorId === 0) {
        continue;
      }

      if (rawX < winningRawX || (rawX === winningRawX && sprite < winningSprite)) {
        winningSlot = slot;
        winningSprite = sprite;
        winningRawX = rawX;
        winningColorId = colorId;
      }
    }

    if (winningSlot < 0) {
      return;
    }

    const attributes = readArray(this.#lineSpriteAttributes, winningSlot, "line sprite attributes");
    if ((attributes & 0x80) !== 0 && this.#backgroundColorIds[screenX] !== 0) {
      // HW-NOTE: Sprite priority is resolved before the winner's BG-priority
      // flag, so a hidden high-priority sprite masks lower-priority sprites.
      // Pan Docs, "OAM - Object Priority and Conflicts".
      return;
    }
    const palette = (attributes & 0x10) === 0 ? this.#obp0 : this.#obp1;
    this.framebuffer[outputOffset + screenX] = paletteShade(palette, winningColorId);
  }

  private spriteColorId(slot: number, attributes: number, sourceColumn: number): number {
    const rawY = readArray(this.#lineSpriteYs, slot, "line sprite Y list");
    const height = (this.#lcdc & SPRITE_SIZE) === 0 ? 8 : 16;
    let row = this.#ly - (rawY - 16);
    if ((attributes & 0x40) !== 0) {
      row = height - 1 - row;
    }

    let tile = readArray(this.#lineSpriteTiles, slot, "line sprite tile list");
    if (height === 16) {
      tile &= 0xfe;
      if (row >= 8) {
        tile += 1;
        row -= 8;
      }
    }
    return this.tileColorId(0x8000 + tile * 16, row, sourceColumn);
  }
}

function paletteShade(palette: number, colorId: number): number {
  return (palette >>> (colorId * 2)) & 0x03;
}

function signedByte(value: number): number {
  return value < 0x80 ? value : value - 0x100;
}

function vramIndex(address: number): number {
  if (!Number.isInteger(address) || address < VRAM_START || address > VRAM_END) {
    throw new RangeError(`VRAM address must be $8000-$9FFF; received ${formatHex(address)}.`);
  }
  return address - VRAM_START;
}

function oamIndex(address: number): number {
  if (!Number.isInteger(address) || address < OAM_START || address > OAM_END) {
    throw new RangeError(`OAM address must be $FE00-$FE9F; received ${formatHex(address)}.`);
  }
  return address - OAM_START;
}

function assertIndex(value: number, length: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value >= length) {
    throw new RangeError(`${label} must be an integer from 0 through ${String(length - 1)}; received ${String(value)}.`);
  }
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`${label} must be an integer byte; received ${String(value)}.`);
  }
}

function readArray(array: Uint8Array | Uint16Array | Int16Array, index: number, label: string): number {
  const value = array[index];
  if (value === undefined) {
    throw new RangeError(`${label} index is out of range: ${String(index)}.`);
  }
  return value;
}

function formatHex(value: number): string {
  if (!Number.isInteger(value)) {
    return String(value);
  }
  return `$${value.toString(16).toUpperCase().padStart(4, "0")}`;
}
