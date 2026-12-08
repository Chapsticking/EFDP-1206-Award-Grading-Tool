/* Local-only persistence. PDFs and grades stay in this browser's IndexedDB. */
window.EFDPStore = (() => {
  const DB_NAME = 'efdp-board-desk';
  const DB_VERSION = 2;
  let dbPromise;

  function db() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('state')) database.createObjectStore('state');
        if (!database.objectStoreNames.contains('packages')) database.createObjectStore('packages', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('ocr')) database.createObjectStore('ocr');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  async function get(storeName, key) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const request = database.transaction(storeName).objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function put(storeName, value, key) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const request = database.transaction(storeName, 'readwrite').objectStore(storeName).put(value, key);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async function all(storeName) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const request = database.transaction(storeName).objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function replacePackages(packages, session) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(session ? ['packages', 'state'] : ['packages'], 'readwrite');
      const store = transaction.objectStore('packages');
      store.clear();
      packages.forEach(item => store.put(item));
      if (session) transaction.objectStore('state').put(session, 'session');
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return { get, put, all, replacePackages };
})();
