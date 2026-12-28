// IndexedDB storage for recent documents and saved versions. Everything stays in this browser.
let dbPromise;
function open() {
  return (dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('kira', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('recent', { keyPath: 'id' });
      req.result.createObjectStore('versions', { keyPath: 'id', autoIncrement: true }).createIndex('docId', 'docId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => resolve(out?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}
export const dbAll = (store) => tx(store, 'readonly', (s) => s.getAll());
export const dbGet = (store, key) => tx(store, 'readonly', (s) => s.get(key));
export const dbPut = (store, value) => tx(store, 'readwrite', (s) => s.put(value));
export const dbDelete = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
export const dbByIndex = (store, index, key) => tx(store, 'readonly', (s) => s.index(index).getAll(key));
