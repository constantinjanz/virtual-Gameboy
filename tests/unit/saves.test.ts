import { describe, expect, it } from "vitest";

import { createCartridge } from "../../src/core/cartridge";
import type { Cartridge } from "../../src/core/types";
import {
  BatteryPersistence,
  createBatterySaveKey,
} from "../../src/web/save-persistence";
import type { BatterySaveStore } from "../../src/web/save-persistence";

const ROM_SIZE = 64 * 1024;
const RAM_SIZE = 8 * 1024;

function makeBatteryCartridge(globalChecksum = 0xbeef, cartridgeType = 0x03): Cartridge {
  const rom = new Uint8Array(ROM_SIZE);
  rom.set(Array.from("SAVE TEST", (character) => character.charCodeAt(0)), 0x134);
  rom[0x147] = cartridgeType;
  rom[0x148] = 0x01;
  rom[0x149] = 0x02;
  rom[0x14e] = globalChecksum >>> 8;
  rom[0x14f] = globalChecksum & 0xff;
  let checksum = 0;
  for (let address = 0x134; address <= 0x14c; address += 1) {
    checksum = (checksum - (rom[address] ?? 0) - 1) & 0xff;
  }
  rom[0x14d] = checksum;
  return createCartridge(rom);
}

class MemorySaveStore implements BatterySaveStore {
  public readonly values = new Map<string, Uint8Array>();
  public readonly saveCalls: Uint8Array[] = [];
  #blockedSave:
    | {
        readonly started: () => void;
        readonly wait: Promise<void>;
      }
    | undefined;

  public async load(key: string): Promise<Uint8Array | null> {
    return this.values.get(key)?.slice() ?? null;
  }

  public async save(key: string, ram: Uint8Array): Promise<void> {
    const snapshot = ram.slice();
    this.saveCalls.push(snapshot);
    const blockedSave = this.#blockedSave;
    if (blockedSave !== undefined) {
      this.#blockedSave = undefined;
      blockedSave.started();
      await blockedSave.wait;
    }
    this.values.set(key, snapshot);
  }

  public blockNextSave(): { readonly started: Promise<void>; release(): void } {
    let markStarted: (() => void) | undefined;
    let release: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    if (markStarted === undefined || release === undefined) {
      throw new Error("Save gate initialization failed.");
    }
    this.#blockedSave = { started: markStarted, wait };
    return { started, release };
  }
}

describe("battery persistence", () => {
  it("keys saves by exact title and stored big-endian global checksum", () => {
    const cartridge = makeBatteryCartridge(0x04a2);

    expect(cartridge.header.globalChecksum).toBe(0x04a2);
    expect(createBatterySaveKey(cartridge.header)).toBe("v1:04A2:SAVE TEST");
  });

  it("loads a cloned exact-size save before execution and establishes a clean baseline", async () => {
    const cartridge = makeBatteryCartridge();
    const store = new MemorySaveStore();
    const saved = new Uint8Array(RAM_SIZE);
    saved.fill(0x42);
    store.values.set(createBatterySaveKey(cartridge.header), saved);
    const persistence = new BatteryPersistence(store);

    expect(await persistence.load(cartridge)).toBe(true);
    saved[0] = 0x00;
    cartridge.write(0x0000, 0x0a);
    expect(cartridge.read(0xa000)).toBe(0x42);
    expect(cartridge.ramDirty).toBe(false);
  });

  it("round-trips MBC3 type $13 battery RAM through the same persistence path", async () => {
    const outgoing = makeBatteryCartridge(0xcafe, 0x13);
    const store = new MemorySaveStore();
    const persistence = new BatteryPersistence(store);
    expect(outgoing.hasBattery).toBe(true);
    outgoing.write(0x0000, 0x0a);
    outgoing.write(0xa000, 0x5a);

    expect(await persistence.flush(outgoing)).toBe(true);
    const incoming = makeBatteryCartridge(0xcafe, 0x13);
    expect(await persistence.load(incoming)).toBe(true);
    incoming.write(0x0000, 0x0a);
    expect(incoming.read(0xa000)).toBe(0x5a);
  });

  it("reports missing saves without mutating fresh RAM", async () => {
    const cartridge = makeBatteryCartridge();
    const persistence = new BatteryPersistence(new MemorySaveStore());

    expect(await persistence.load(cartridge)).toBe(false);
    cartridge.write(0x0000, 0x0a);
    expect(cartridge.read(0xa000)).toBe(0xff);
  });

  it("serializes writes so an old async flush cannot overwrite or clean a newer revision", async () => {
    const cartridge = makeBatteryCartridge();
    const store = new MemorySaveStore();
    const persistence = new BatteryPersistence(store);
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0xa000, 0x11);
    const gate = store.blockNextSave();

    const firstFlush = persistence.flush(cartridge);
    await gate.started;
    cartridge.write(0xa000, 0x22);
    const secondFlush = persistence.flush(cartridge);
    gate.release();
    await Promise.all([firstFlush, secondFlush]);

    expect(store.saveCalls).toHaveLength(2);
    expect(store.saveCalls[0]?.[0]).toBe(0x11);
    expect(store.saveCalls[1]?.[0]).toBe(0x22);
    expect(store.values.get(createBatterySaveKey(cartridge.header))?.[0]).toBe(0x22);
    expect(cartridge.ramDirty).toBe(false);
  });

  it("waits for an outgoing cartridge flush before loading the same save key", async () => {
    const outgoing = makeBatteryCartridge();
    const incoming = makeBatteryCartridge();
    const store = new MemorySaveStore();
    const persistence = new BatteryPersistence(store);
    outgoing.write(0x0000, 0x0a);
    outgoing.write(0xa000, 0x63);
    const gate = store.blockNextSave();

    const flush = persistence.flush(outgoing);
    await gate.started;
    let loadCompleted = false;
    const load = persistence.load(incoming).then((loaded) => {
      loadCompleted = true;
      return loaded;
    });
    await Promise.resolve();
    expect(loadCompleted).toBe(false);

    gate.release();
    await flush;
    expect(await load).toBe(true);
    incoming.write(0x0000, 0x0a);
    expect(incoming.read(0xa000)).toBe(0x63);
  });

  it("rejects a same-key load after an outgoing final flush fails", async () => {
    const outgoing = makeBatteryCartridge();
    const incoming = makeBatteryCartridge();
    const stored = new Uint8Array(RAM_SIZE);
    stored[0] = 0x10;
    const key = createBatterySaveKey(outgoing.header);
    let saveCalls = 0;
    const store: BatterySaveStore = {
      load: () => Promise.resolve(stored.slice()),
      save: () => {
        saveCalls += 1;
        return Promise.reject(new Error("final flush failed"));
      },
    };
    const persistence = new BatteryPersistence(store);
    outgoing.write(0x0000, 0x0a);
    outgoing.write(0xa000, 0x20);

    await expect(persistence.flush(outgoing)).rejects.toThrow("final flush failed");
    await expect(persistence.load(incoming)).rejects.toThrow("final flush failed");
    expect(createBatterySaveKey(incoming.header)).toBe(key);
    incoming.write(0x0000, 0x0a);
    expect(incoming.read(0xa000)).toBe(0xff);
    incoming.write(0xa000, 0x33);
    await expect(persistence.flush(incoming)).rejects.toThrow(
      "writes are blocked because the existing save could not be loaded",
    );
    expect(saveCalls).toBe(1);
  });

  it("skips non-battery RAM and keeps failed writes dirty for retry", async () => {
    const nonBatteryRom = new Uint8Array(ROM_SIZE);
    nonBatteryRom.set(
      Array.from("NO BATTERY", (character) => character.charCodeAt(0)),
      0x134,
    );
    nonBatteryRom[0x147] = 0x02;
    nonBatteryRom[0x148] = 0x01;
    nonBatteryRom[0x149] = 0x02;
    let checksum = 0;
    for (let address = 0x134; address <= 0x14c; address += 1) {
      checksum = (checksum - (nonBatteryRom[address] ?? 0) - 1) & 0xff;
    }
    nonBatteryRom[0x14d] = checksum;
    const nonBattery = createCartridge(nonBatteryRom);
    const skippedStore = new MemorySaveStore();
    const skippedPersistence = new BatteryPersistence(skippedStore);

    nonBattery.write(0x0000, 0x0a);
    nonBattery.write(0xa000, 0x21);
    expect(await skippedPersistence.load(nonBattery)).toBe(false);
    expect(await skippedPersistence.flush(nonBattery)).toBe(false);
    expect(skippedStore.saveCalls).toHaveLength(0);

    const battery = makeBatteryCartridge();
    battery.write(0x0000, 0x0a);
    battery.write(0xa000, 0x31);
    const failingStore: BatterySaveStore = {
      load: () => Promise.resolve(null),
      save: () => Promise.reject(new Error("storage unavailable")),
    };
    const failingPersistence = new BatteryPersistence(failingStore);
    await expect(failingPersistence.flush(battery)).rejects.toThrow("storage unavailable");
    expect(battery.ramDirty).toBe(true);
  });

  it("blocks writes after a save-load failure so old storage cannot be overwritten", async () => {
    const cartridge = makeBatteryCartridge();
    let saveCalls = 0;
    const store: BatterySaveStore = {
      load: () => Promise.reject(new Error("temporary read failure")),
      save: () => {
        saveCalls += 1;
        return Promise.resolve();
      },
    };
    const persistence = new BatteryPersistence(store);

    await expect(persistence.load(cartridge)).rejects.toThrow("temporary read failure");
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0xa000, 0x77);
    await expect(persistence.flush(cartridge)).rejects.toThrow(
      "writes are blocked because the existing save could not be loaded",
    );
    expect(saveCalls).toBe(0);
    expect(cartridge.ramDirty).toBe(true);
  });

  it("retries a transient write failure and cleans RAM only after success", async () => {
    const cartridge = makeBatteryCartridge();
    let attempts = 0;
    const store = new MemorySaveStore();
    const persistence = new BatteryPersistence({
      load: (key) => store.load(key),
      save: async (key, ram) => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("transient write failure");
        }
        await store.save(key, ram);
      },
    });
    cartridge.write(0x0000, 0x0a);
    cartridge.write(0xa000, 0x4d);

    await expect(persistence.flush(cartridge)).rejects.toThrow("transient write failure");
    expect(cartridge.ramDirty).toBe(true);
    expect(await persistence.flush(cartridge)).toBe(true);
    expect(cartridge.ramDirty).toBe(false);
    expect(store.values.get(createBatterySaveKey(cartridge.header))?.[0]).toBe(0x4d);
  });
});
