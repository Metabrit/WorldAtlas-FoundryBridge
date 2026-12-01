// Thin promise wrapper over IndexedDB. Everything the app owns lives here
// on the device; OneDrive is a sync target, not the source of truth.
const DB_NAME = 'worldatlas';
const DB_VERSION = 2;
export const RECORD_STORES = ['worlds', 'articles', 'maps'];

let dbp;
function open() {
  dbp ??= new Promise((resolve) => {
    let r;
    try { r = indexedDB.open(DB_NAME, DB_VERSION); }
    catch { return resolve(null); } // no IndexedDB (e.g. sandboxed embed mode): memory-only
    r.onupgradeneeded = (e) => {
      const d = r.result;
      if (e.oldVersion < 1) {
        for (const s of RECORD_STORES) d.createObjectStore(s, { keyPath: 'id' });
        d.createObjectStore('images', { keyPath: 'id' });
        d.createObjectStore('meta', { keyPath: 'key' });
      }
      if (e.oldVersion < 2) d.createObjectStore('history', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(null);
    r.onblocked = () => resolve(null);
  });
  return dbp;
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });

export async function getAll(store) {
  const db = await open();
  if (!db) return [];
  return req(db.transaction(store).objectStore(store).getAll());
}

export async function get(store, key) {
  const db = await open();
  if (!db) return undefined;
  return req(db.transaction(store).objectStore(store).get(key));
}

export async function put(store, value) {
  const db = await open();
  if (!db) return;
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).put(value);
  return done(t);
}

export async function putMany(store, values) {
  if (!values.length) return;
  const db = await open();
  if (!db) return;
  const t = db.transaction(store, 'readwrite');
  const os = t.objectStore(store);
  for (const v of values) os.put(v);
  return done(t);
}

export async function getAllKeys(store) {
  const db = await open();
  if (!db) return [];
  return req(db.transaction(store).objectStore(store).getAllKeys());
}

export async function del(store, keys) {
  if (!keys.length) return;
  const db = await open();
  if (!db) return;
  const t = db.transaction(store, 'readwrite');
  const os = t.objectStore(store);
  for (const k of keys) os.delete(k);
  return done(t);
}
