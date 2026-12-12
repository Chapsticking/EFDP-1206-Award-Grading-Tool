/* Local OCR. Tesseract's worker, engine, and English data are bundled with the app. */
window.EFDPOCR = (() => {
  const assets = window.EFDP_OCR_ASSETS;
  const languagePath = 'file:///teal-line-offline-language';
  let workerPromise;
  let progressListener;
  let workerURL;

  function releaseWorkerUrls() {
    if (workerURL) URL.revokeObjectURL(workerURL);
    workerURL = null;
  }

  async function getWorker() {
    if (!workerPromise) workerPromise = (async () => {
      if (!assets?.workerScript || !window.Tesseract) throw Error('Offline OCR assets are missing.');
      // Serve the bundled worker's language request from bytes inside the worker.
      const languageLoader = `const fetchAsset = self.fetch.bind(self);
        self.fetch = (url, options) => {
          if (url !== ${JSON.stringify(languagePath + '/eng.traineddata.gz')}) return fetchAsset(url, options);
          const binary = atob(${JSON.stringify(assets.languageBase64)});
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
          return Promise.resolve(new Response(bytes));
        };
      `;
      workerURL = URL.createObjectURL(new Blob([languageLoader, assets.workerScript], { type: 'text/javascript' }));
      try {
        return await Tesseract.createWorker('eng', 1, {
          workerPath: workerURL,
          workerBlobURL: false,
          corePath: 'file:///teal-line-offline-core',
          langPath: languagePath,
          cacheMethod: 'none',
          logger: message => progressListener?.(message),
        });
      } catch (error) {
        releaseWorkerUrls();
        throw error;
      }
    })().catch(error => { workerPromise = null; throw error; });
    return workerPromise;
  }

  let pending = Promise.resolve();
  function recognize(canvas, onProgress, isCurrent) {
    const job = pending.then(() => recognizePage(canvas, onProgress, isCurrent));
    pending = job.catch(() => {});
    return job;
  }

  async function recognizePage(canvas, onProgress, isCurrent) {
    if (!isCurrent()) return null;
    progressListener = onProgress;
    try {
      const worker = await getWorker();
      if (!isCurrent()) return null;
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
    releaseWorkerUrls();
  }, { once: true });
  return { recognize };
})();
