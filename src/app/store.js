/* Documents live in IndexedDB. If it fails, the list only lasts until the app is closed. */
const MAX_DOCS = 50;
let dbPromise = null;
const memory = new Map();

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open('md-viewer', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('docs', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  return dbPromise;
}

function run(mode, action) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('docs', mode);
    const req = action(tx.objectStore('docs'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  }));
}

export async function allDocs() {
  let list = [];
  try { list = await run('readonly', (s) => s.getAll()); } catch (e) { /* memory only */ }
  memory.forEach((doc) => { if (!list.some((d) => d.id === doc.id)) list.push(doc); });
  return list.sort((a, b) => b.time - a.time);
}

export async function saveDoc(doc) {
  try {
    await run('readwrite', (s) => s.put(doc));
    memory.delete(doc.id);
  } catch (e) { memory.set(doc.id, doc); }
  const old = (await allDocs()).slice(MAX_DOCS);
  for (const d of old) await removeDoc(d.id);
}

export async function removeDoc(id) {
  memory.delete(id);
  try { await run('readwrite', (s) => s.delete(id)); } catch (e) { /* memory only */ }
}

export async function removeAllDocs() {
  memory.clear();
  try { await run('readwrite', (s) => s.clear()); } catch (e) { /* memory only */ }
}

/* Which documents were open last: { columns: [{ id, part }], active } */
export function loadView() {
  try { return JSON.parse(localStorage.getItem('view')); } catch (e) { return null; }
}
export function saveView(view) {
  try { localStorage.setItem('view', JSON.stringify(view)); } catch (e) { /* not important */ }
}

const defaults = { scheme: 'standard', theme: 'dark', size: 2, pin: false, guide: false, lang: 'auto' };
export function loadSettings() {
  try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem('settings'))); } catch (e) { return Object.assign({}, defaults); }
}
export function saveSettings(s) {
  try { localStorage.setItem('settings', JSON.stringify(s)); } catch (e) { /* not important */ }
}
