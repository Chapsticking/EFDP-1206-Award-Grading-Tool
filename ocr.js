/* Local OCR. Tesseract's worker, engine, and English data are bundled with the app. */
window.EFDPOCR = (() => {
  const assets = window.EFDP_OCR_ASSETS;
  const cacheKey = 'teal-line-ocr-v1/eng.traineddata';
  let workerPromise;
  let progressListener;
  let workerURL;

  async function prepareLanguage() {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('keyval-store');
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('keyval')) request.result.createObjectStore('keyval');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const existing = await new Promise((resolve, reject) => {
        const request = db.transaction('keyval').objectStore('keyval').get(cacheKey);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (existing) return;
      const binary = atob(assets.languageBase64);
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('keyval', 'readwrite');
        transaction.objectStore('keyval').put(bytes, cacheKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
    } finally { db.close(); }
  }

  async function getWorker() {
    if (!workerPromise) workerPromise = (async () => {
      if (!assets?.workerScript || !window.Tesseract) throw Error('Offline OCR assets are missing.');
      await prepareLanguage();
      workerURL = URL.createObjectURL(new Blob([assets.workerScript], { type: 'text/javascript' }));
      try {
        return await Tesseract.createWorker('eng', 1, {
          workerPath: workerURL,
          workerBlobURL: false,
          corePath: 'file:///teal-line-offline-core',
          langPath: 'file:///teal-line-offline-language',
          cachePath: 'teal-line-ocr-v1',
          cacheMethod: 'readOnly',
          logger: message => progressListener?.(message),
        });
      } catch (error) {
        URL.revokeObjectURL(workerURL);
        workerURL = null;
        throw error;
      }
    })().catch(error => { workerPromise = null; throw error; });
    return workerPromise;
  }

  let pending = Promise.resolve();
  function recognize(canvas, onProgress) {
    const job = pending.then(() => recognizePage(canvas, onProgress));
    pending = job.catch(() => {});
    return job;
  }

  async function recognizePage(canvas, onProgress) {
    progressListener = onProgress;
    try {
      const worker = await getWorker();
      const result = await worker.recognize(canvas, { tessedit_pageseg_mode: "3" }, { text: true, blocks: true });
      const words = (result.data.blocks || []).flatMap(block =>
        (block.paragraphs || []).flatMap(paragraph =>
          (paragraph.lines || []).flatMap(line => (line.words || []).map(word => ({
            text: word.text, bbox: word.bbox,
          })))));
      return { text: result.data.text || '', words };
    } finally { progressListener = null; }
  }

  window.addEventListener('pagehide', () => {
    if (workerPromise) workerPromise.then(worker => worker.terminate()).catch(() => {});
    if (workerURL) URL.revokeObjectURL(workerURL);
  }, { once: true });
  return { recognize };
})();
