import type { Cartridge, CartridgeHeader } from "../core/types";

export interface BatterySaveStore {
  load(key: string): Promise<Uint8Array | null>;
  save(key: string, ram: Uint8Array): Promise<void>;
}

export function createBatterySaveKey(header: CartridgeHeader): string {
  const checksum = header.globalChecksum.toString(16).toUpperCase().padStart(4, "0");
  return `v1:${checksum}:${header.title}`;
}

export class BatteryPersistence {
  readonly #store: BatterySaveStore;
  readonly #operationsByKey = new Map<string, Promise<boolean>>();
  readonly #loadFailed = new WeakSet<Cartridge>();

  public constructor(store: BatterySaveStore) {
    this.#store = store;
  }

  public async load(cartridge: Cartridge): Promise<boolean> {
    if (!isPersistable(cartridge)) {
      return false;
    }
    const key = createBatterySaveKey(cartridge.header);
    try {
      // A newly loaded copy of the same game must not race the outgoing copy's
      // final asynchronous write and restore stale data.
      const pendingOperation = this.#operationsByKey.get(key);
      if (pendingOperation !== undefined) {
        await pendingOperation;
        if (this.#operationsByKey.get(key) === pendingOperation) {
          this.#operationsByKey.delete(key);
        }
      }
      const saved = await this.#store.load(key);
      if (saved === null) {
        this.#loadFailed.delete(cartridge);
        return false;
      }
      cartridge.importRam(saved);
      this.#loadFailed.delete(cartridge);
      return true;
    } catch (error: unknown) {
      // Never let a fresh in-memory save overwrite storage that failed to load.
      this.#loadFailed.add(cartridge);
      throw error;
    }
  }

  public flush(cartridge: Cartridge): Promise<boolean> {
    if (!isPersistable(cartridge)) {
      return Promise.resolve(false);
    }
    if (this.#loadFailed.has(cartridge)) {
      return Promise.reject(
        new Error("Battery save writes are blocked because the existing save could not be loaded."),
      );
    }
    const key = createBatterySaveKey(cartridge.header);
    const previous = this.#operationsByKey.get(key) ?? Promise.resolve(false);
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        if (!cartridge.ramDirty) {
          return false;
        }
        const revision = cartridge.ramRevision;
        const snapshot = cartridge.exportRam();
        await this.#store.save(key, snapshot);
        // An older async save must never clear a newer RAM revision.
        cartridge.markRamPersisted(revision);
        return true;
      });
    // Keep the rejecting operation observable so a same-key load cannot
    // silently fall through to an older IndexedDB snapshot.
    this.#operationsByKey.set(key, next);
    return next;
  }
}

function isPersistable(cartridge: Cartridge): boolean {
  return cartridge.hasBattery && cartridge.ramSizeBytes > 0;
}
