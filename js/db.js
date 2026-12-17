// IndexedDB-Wrapper. DB "jp", Stores: cards, log, audio, kv.
const NAME = 'jp';
const VERSION = 1;
let dbp;

export function open() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('cards', { keyPath: 'id' }).createIndex('due', 'due');
      db.createObjectStore('log', { keyPath: 'n', autoIncrement: true }).createIndex('ts', 'ts');
      db.createObjectStore('audio', { keyPath: 'k' });
      db.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    let out;
    Promise.resolve(fn(t.objectStore(store))).then((v) => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const get = (store, key) => tx(store, 'readonly', (s) => wrap(s.get(key)));
export const getAll = (store) => tx(store, 'readonly', (s) => wrap(s.getAll()));
export const put = (store, val, key) => tx(store, 'readwrite', (s) => wrap(key === undefined ? s.put(val) : s.put(val, key)));
export const del = (store, key) => tx(store, 'readwrite', (s) => wrap(s.delete(key)));
export const clear = (store) => tx(store, 'readwrite', (s) => wrap(s.clear()));

/** Alle Einträge eines Index im Bereich (IDBKeyRange oder undefined) */
export const getRange = (store, index, range) => tx(store, 'readonly', (s) => wrap(s.index(index).getAll(range)));

/** Mehrere Stores in einer Transaktion schreiben: {cards:[…], log:[…]} */
export async function writeMany(map) {
  const db = await open();
  const names = Object.keys(map);
  await new Promise((res, rej) => {
    const t = db.transaction(names, 'readwrite');
    for (const n of names) { const s = t.objectStore(n); map[n].forEach((v) => s.put(v)); }
    t.oncomplete = res;
    t.onerror = t.onabort = () => rej(t.error);
  });
}

export const kvGet = async (k, dflt) => (await get('kv', k)) ?? dflt;
export const kvSet = (k, v) => put('kv', v, k);

// Backup: cards, log, kv – ohne Audio und ohne API-Key.
const SECRET_KEYS = ['apiKey'];

export async function exportBackup() {
  const db = await open();
  const kv = {};
  await new Promise((res, rej) => {
    const r = db.transaction('kv').objectStore('kv').openCursor();
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return res();
      if (!SECRET_KEYS.includes(c.key)) kv[c.key] = c.value;
      c.continue();
    };
    r.onerror = () => rej(r.error);
  });
  return { app: 'jp', v: 1, ts: Date.now(), cards: await getAll('cards'), log: await getAll('log'), kv };
}

export async function importBackup(data) {
  if (!data || data.app !== 'jp' || !Array.isArray(data.cards) || !Array.isArray(data.log) || typeof data.kv !== 'object') {
    throw new Error('Keine gültige Backup-Datei.');
  }
  const db = await open();
  await new Promise((res, rej) => {
    const t = db.transaction(['cards', 'log', 'kv'], 'readwrite');
    const [cs, ls, ks] = ['cards', 'log', 'kv'].map((n) => t.objectStore(n));
    cs.clear(); ls.clear();
    data.cards.forEach((x) => cs.put(x));
    data.log.forEach((x) => ls.put(x));
    // API-Key bleibt erhalten, restliche Einstellungen werden ersetzt.
    const keep = {};
    SECRET_KEYS.forEach((k) => { ks.get(k).onsuccess = (e) => { if (e.target.result !== undefined) keep[k] = e.target.result; }; });
    ks.clear().onsuccess = () => {
      for (const [k, v] of Object.entries(data.kv)) if (!SECRET_KEYS.includes(k)) ks.put(v, k);
      for (const [k, v] of Object.entries(keep)) ks.put(v, k);
    };
    t.oncomplete = res;
    t.onerror = t.onabort = () => rej(t.error);
  });
}
