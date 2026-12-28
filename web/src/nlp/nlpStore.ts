import type { NlpAggregate } from "./aggregator.ts";

export interface NlpCheckpointResult {
  i: number;
  participantId: string;
  scores: Record<string, number>;
  emoji?: string;
}

export interface NlpPendingItem {
  i: number;
  /** Locally de-identified text — kept ONLY while done === false. */
  text: string;
  participantId: string;
  emoji?: string;
}

export interface NlpCheckpoint {
  /** `${chatId}|${year}` — non-secret chat-local key. */
  key: string;
  createdAt: number;
  updatedAt: number;
  done: boolean;
  pending: NlpPendingItem[];
  results: NlpCheckpointResult[];
  /** Present only on done === true (aggregates keyed by local participantId). */
  aggregated?: NlpAggregate;
}

export interface NlpStore {
  get(key: string): Promise<NlpCheckpoint | null>;
  put(record: NlpCheckpoint): Promise<void>;
  delete(key: string): Promise<void>;
  pruneOlderThan(maxAgeMs: number, now?: number): Promise<void>;
}

export const NLP_CHECKPOINT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STORE_NAME = "jobs";

function cloneRecord(record: NlpCheckpoint): NlpCheckpoint {
  return JSON.parse(JSON.stringify(record)) as NlpCheckpoint;
}

/** In-memory implementation (also fallback when IndexedDB is unavailable). */
export class InMemoryNlpStore implements NlpStore {
  private readonly records = new Map<string, NlpCheckpoint>();

  async get(key: string): Promise<NlpCheckpoint | null> {
    const record = this.records.get(key);
    return record ? cloneRecord(record) : null;
  }

  async put(record: NlpCheckpoint): Promise<void> {
    if (record.done && record.pending.length > 0) {
      throw new Error("done checkpoint must not contain pending texts");
    }
    this.records.set(record.key, cloneRecord(record));
  }

  async delete(key: string): Promise<void> {
    this.records.delete(key);
  }

  async pruneOlderThan(
    maxAgeMs: number,
    now: number = Date.now(),
  ): Promise<void> {
    for (const [key, record] of this.records) {
      if (now - record.updatedAt > maxAgeMs) this.records.delete(key);
    }
  }
}

export function createIndexedDbNlpStore(
  factory: IDBFactory,
  dbName = "tgwrapped-nlp",
): NlpStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IDB open failed"));
    }).catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
    return dbPromise;
  };

  async function runTx<T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await openDb();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IDB request failed"));
      tx.onabort = () =>
        reject(tx.error ?? new Error("IDB transaction aborted"));
    });
  }

  return {
    async get(key) {
      const record = await runTx<NlpCheckpoint | undefined>(
        "readonly",
        (store) => store.get(key) as IDBRequest<NlpCheckpoint | undefined>,
      );
      return record ?? null;
    },
    async put(record) {
      if (record.done && record.pending.length > 0) {
        throw new Error("done checkpoint must not contain pending texts");
      }
      await runTx("readwrite", (store) => store.put(cloneRecord(record)));
    },
    async delete(key) {
      await runTx("readwrite", (store) => store.delete(key));
    },
    async pruneOlderThan(maxAgeMs, now = Date.now()) {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const value = cursor.value as NlpCheckpoint | undefined;
          if (value && now - value.updatedAt > maxAgeMs) cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IDB prune failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IDB prune aborted"));
      });
    },
  };
}

/**
 * Wraps IndexedDB with an in-memory fallback for runtime IDB failures.
 * Terminal writes (done/wipe) additionally best-effort sanitize on-disk state
 * so stale pending texts are never left behind when the primary write fails.
 */
export function createFallbackNlpStore(
  idb: NlpStore,
  fallback: NlpStore = new InMemoryNlpStore(),
): NlpStore {
  return {
    async get(key) {
      try {
        return await idb.get(key);
      } catch {
        return fallback.get(key);
      }
    },
    async put(record) {
      try {
        await idb.put(record);
        return;
      } catch {
        await fallback.put(record);
      }
      if (record.done) {
        const clean: NlpCheckpoint = {
          ...record,
          pending: [],
          results: [],
        };
        await idb.put(clean).catch(() => {});
      }
    },
    async delete(key) {
      try {
        await idb.delete(key);
        await fallback.delete(key);
        return;
      } catch {
        await fallback.delete(key);
      }
      const tombstone: NlpCheckpoint = {
        key,
        createdAt: 0,
        updatedAt: Date.now(),
        done: true,
        pending: [],
        results: [],
      };
      await idb.put(tombstone).catch(() => {});
    },
    async pruneOlderThan(maxAgeMs, now = Date.now()) {
      try {
        await idb.pruneOlderThan(maxAgeMs, now);
      } catch {
        await fallback.pruneOlderThan(maxAgeMs, now);
      }
    },
  };
}

let defaultStore: NlpStore | null = null;

export function getDefaultNlpStore(): NlpStore {
  if (defaultStore) return defaultStore;
  if (typeof indexedDB === "undefined") {
    defaultStore = new InMemoryNlpStore();
    return defaultStore;
  }
  defaultStore = createFallbackNlpStore(createIndexedDbNlpStore(indexedDB));
  return defaultStore;
}
