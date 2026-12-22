export interface StoredEntry {
  key: string;
  value: unknown;
}

/**
 * Low-level storage port. Tests inject an in-memory fake; the browser uses
 * IndexedDB. Values are structured-cloned by the real adapter.
 */
export interface RestoreStorageAdapter {
  list(): Promise<StoredEntry[]>;
  get(key: string): Promise<unknown | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

export const RESTORE_DB_NAME = "tgwrapped-restore";
export const RESTORE_STORE_NAME = "sessions";
const DB_VERSION = 1;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("INDEXED_DB_REQUEST_FAILED"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("INDEXED_DB_TX_FAILED"));
    tx.onabort = () => reject(tx.error ?? new Error("INDEXED_DB_TX_ABORTED"));
  });
}

/**
 * IndexedDB adapter. Nothing touches `indexedDB` until a method is called, so
 * importing this module in Node/tests is safe. When IndexedDB is missing
 * (private mode, old browser) methods reject and the store degrades to "no
 * restore" instead of failing the app.
 */
export function createIndexedDbRestoreAdapter(): RestoreStorageAdapter {
  let dbPromise: Promise<IDBDatabase> | null = null;

  function openDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new Error("INDEXED_DB_UNAVAILABLE"));
    }
    if (dbPromise !== null) return dbPromise;
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(RESTORE_DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(RESTORE_STORE_NAME)) {
          db.createObjectStore(RESTORE_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("INDEXED_DB_OPEN_FAILED"));
      request.onblocked = () => reject(new Error("INDEXED_DB_BLOCKED"));
    });
    dbPromise = promise;
    promise.catch(() => {
      if (dbPromise === promise) dbPromise = null;
    });
    return promise;
  }

  return {
    async list(): Promise<StoredEntry[]> {
      const db = await openDb();
      const store = db
        .transaction(RESTORE_STORE_NAME, "readonly")
        .objectStore(RESTORE_STORE_NAME);
      return new Promise<StoredEntry[]>((resolve, reject) => {
        const entries: StoredEntry[] = [];
        const request = store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor === null) {
            resolve(entries);
            return;
          }
          entries.push({ key: String(cursor.key), value: cursor.value });
          cursor.continue();
        };
        request.onerror = () =>
          reject(request.error ?? new Error("INDEXED_DB_CURSOR_FAILED"));
      });
    },

    async get(key: string): Promise<unknown | undefined> {
      const db = await openDb();
      const store = db
        .transaction(RESTORE_STORE_NAME, "readonly")
        .objectStore(RESTORE_STORE_NAME);
      return requestResult<unknown>(store.get(key));
    },

    async put(key: string, value: unknown): Promise<void> {
      const db = await openDb();
      const tx = db.transaction(RESTORE_STORE_NAME, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(RESTORE_STORE_NAME).put(value, key);
      await done;
    },

    async delete(key: string): Promise<void> {
      const db = await openDb();
      const tx = db.transaction(RESTORE_STORE_NAME, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(RESTORE_STORE_NAME).delete(key);
      await done;
    },

    async clear(): Promise<void> {
      const db = await openDb();
      const tx = db.transaction(RESTORE_STORE_NAME, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(RESTORE_STORE_NAME).clear();
      await done;
    },
  };
}
