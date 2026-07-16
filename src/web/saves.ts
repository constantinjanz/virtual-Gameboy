import type { BatterySaveStore } from "./save-persistence";

const DATABASE_NAME = "virtual-gameboy";
const DATABASE_VERSION = 1;
const BATTERY_STORE = "battery-ram";

export class IndexedDbBatterySaveStore implements BatterySaveStore {
  readonly #factory: IDBFactory;
  #databasePromise: Promise<IDBDatabase> | null = null;

  public constructor(factory: IDBFactory) {
    this.#factory = factory;
  }

  public async load(key: string): Promise<Uint8Array | null> {
    const database = await this.openDatabase();
    const transaction = database.transaction(BATTERY_STORE, "readonly");
    const request = transaction.objectStore(BATTERY_STORE).get(key) as IDBRequest<unknown>;
    const [result] = await Promise.all([
      requestResult(request),
      transactionComplete(transaction),
    ]);
    if (result === undefined) {
      return null;
    }
    if (!(result instanceof ArrayBuffer)) {
      throw new Error(`Battery save ${key} has an unsupported stored value.`);
    }
    return new Uint8Array(result.slice(0));
  }

  public async save(key: string, ram: Uint8Array): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(BATTERY_STORE, "readwrite");
    const copy = new Uint8Array(ram);
    transaction.objectStore(BATTERY_STORE).put(copy.buffer, key);
    await transactionComplete(transaction);
  }

  public async delete(key: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(BATTERY_STORE, "readwrite");
    transaction.objectStore(BATTERY_STORE).delete(key);
    await transactionComplete(transaction);
  }

  public close(): void {
    const databasePromise = this.#databasePromise;
    this.#databasePromise = null;
    if (databasePromise !== null) {
      void databasePromise.then(
        (database) => database.close(),
        () => undefined,
      );
    }
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.#databasePromise === null) {
      let blocked = false;
      const attempt = new Promise<IDBDatabase>((resolve, reject) => {
        const request = this.#factory.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(BATTERY_STORE)) {
            database.createObjectStore(BATTERY_STORE);
          }
        };
        request.onsuccess = () => {
          if (blocked) {
            request.result.close();
            return;
          }
          const database = request.result;
          database.onversionchange = () => {
            database.close();
            if (this.#databasePromise === attempt) {
              this.#databasePromise = null;
            }
          };
          resolve(database);
        };
        request.onerror = () => reject(request.error ?? new Error("Could not open save database."));
        request.onblocked = () => {
          blocked = true;
          reject(new Error("Save database upgrade is blocked."));
        };
      });
      this.#databasePromise = attempt;
      void attempt.catch(() => {
        if (this.#databasePromise === attempt) {
          this.#databasePromise = null;
        }
      });
    }
    return this.#databasePromise;
  }
}

function requestResult<Result>(request: IDBRequest<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Save transaction aborted."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Save transaction failed."));
  });
}
