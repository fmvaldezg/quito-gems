// Last good copy of each layer, kept in IndexedDB (the parks layer is too big for localStorage).
// Every failure here is silent: the cache is a convenience, not a requirement.

const DB_NAME = 'quitogems';
const STORE = 'layers';

export interface Cached<T> {
  /** When it was saved, in ms since 1970. */
  t: number;
  value: T;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function cacheGet<T>(key: string): Promise<Cached<T> | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as Cached<T>) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ t: Date.now(), value } satisfies Cached<T>, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Small settings (slider positions) stay in localStorage. */
export const prefs = {
  get<T>(key: string): T | null {
    try {
      return JSON.parse(localStorage.getItem('quitogems.' + key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  },
  set(key: string, v: unknown): void {
    try {
      localStorage.setItem('quitogems.' + key, JSON.stringify(v));
    } catch {
      /* storage full or blocked: settings are just not remembered */
    }
  },
};
