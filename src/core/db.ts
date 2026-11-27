import type { FilmSpec, ProcessRecord, Workpiece } from './types';

const DB_NAME = 'hydrographics-coverage-lab';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('workpieces')) db.createObjectStore('workpieces', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('films')) db.createObjectStore('films', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const objectStore = transaction.objectStore(store);
    const result = run(objectStore);
    transaction.oncomplete = () => resolve(result ? (result as IDBRequest<T>).result : undefined);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function dbGetAll<T>(store: 'workpieces' | 'films' | 'records'): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve((req.result ?? []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function dbGet<T>(store: 'workpieces' | 'films' | 'records', id: string): Promise<T | undefined> {
  return tx<T>(store, 'readonly', (s) => s.get(id) as IDBRequest<T>) as Promise<T | undefined>;
}

export async function dbPut<T extends { id: string }>(store: 'workpieces' | 'films' | 'records', value: T): Promise<void> {
  await tx(store, 'readwrite', (s) => s.put(value));
}

export async function dbDelete(store: 'workpieces' | 'films' | 'records', id: string): Promise<void> {
  await tx(store, 'readwrite', (s) => s.delete(id));
}

export async function dbClear(store: 'workpieces' | 'films' | 'records'): Promise<void> {
  await tx(store, 'readwrite', (s) => s.clear());
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const row = await tx<{ key: string; value: T }>('kv', 'readonly', (s) => s.get(key) as IDBRequest<{ key: string; value: T }>);
  return row?.value;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  await tx('kv', 'readwrite', (s) => s.put({ key, value }));
}

export async function saveWorkpiece(w: Workpiece) {
  await dbPut('workpieces', w);
}
export async function saveFilm(f: FilmSpec) {
  await dbPut('films', f);
}
export async function saveRecord(r: ProcessRecord) {
  await dbPut('records', r);
}
