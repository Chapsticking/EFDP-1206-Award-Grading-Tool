/* Canvas PDF viewer with local, non-destructive evidence color overlays. */
window.EFDPViewer = (() => {
  function itemRanges(items) {
    let text = '';
    const ranges = [];
    for (const item of items) {
      const start = text.length;
      text += item.str || '';
      ranges.push({ item, start, end: text.length });
      text += ' ';
    }
    return { text, ranges };
  }

  function addHighlights(layer, matches, ranges, viewport, pdfjsLib) {
    for (const match of matches) {
      for (const { item, start, end } of ranges) {
        const overlapStart = Math.max(start, match.start), overlapEnd = Math.min(end, match.end);
        if (overlapStart >= overlapEnd || !item.str?.length || !item.transform) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const height = Math.max(8, Math.hypot(tx[2], tx[3]));
        const itemWidth = Math.max(2, (item.width || 0) * viewport.scale);
        const left = tx[4] + itemWidth * (overlapStart - start) / item.str.length;
        const width = Math.max(3, itemWidth * (overlapEnd - overlapStart) / item.str.length);
        const top = tx[5] - height * 0.84;
        const mark = document.createElement('div');
        mark.className = `pdf-hit pdf-hit-${match.bucket}`;
        mark.style.left = `${left}px`; mark.style.top = `${top}px`;
        mark.style.width = `${width}px`; mark.style.height = `${height * 1.08}px`;
        mark.style.backgroundColor = `${match.color}77`;
        mark.title = `${match.label}: ${match.phrase}`;
        layer.append(mark);
      }
    }
  }

  function addOcrHighlights(layer, matches, words, ocrWidth, ocrHeight, displayCanvas) {
    const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const scaleX = parseFloat(displayCanvas.style.width) / ocrWidth;
    const scaleY = parseFloat(displayCanvas.style.height) / ocrHeight;
    for (const match of matches) {
      const phrase = (match.phrase.match(/[a-z0-9]+/gi) || []).map(normalize);
      if (!phrase.length) continue;
      for (let index = 0; index <= words.length - phrase.length; index++) {
        if (!phrase.every((part, offset) => normalize(words[index + offset].text) === part)) continue;
        for (const word of words.slice(index, index + phrase.length)) {
          if (!word.bbox) continue;
          const mark = document.createElement('div');
          mark.className = `pdf-hit pdf-hit-${match.bucket}`;
          mark.style.left = `${word.bbox.x0 * scaleX}px`;
          mark.style.top = `${word.bbox.y0 * scaleY}px`;
          mark.style.width = `${(word.bbox.x1 - word.bbox.x0) * scaleX}px`;
          mark.style.height = `${(word.bbox.y1 - word.bbox.y0) * scaleY}px`;
          mark.style.backgroundColor = `${match.color}77`;
          mark.title = `${match.label}: ${match.phrase} (OCR)`;
          layer.append(mark);
        }
      }
    }
  }

  // Keep display memory predictable even on high-DPI monitors and oversize scans.
  const displayPixels = 24_000_000;
  const maxDisplayPixelsPerPage = 3_000_000;
  const maxDisplayEdge = 4096;
  const maxOcrEdge = 3600;

  async function renderPage(page, options, signal) {
    signal?.throwIfAborted();
    const task = page.render(options);
    const cancel = () => task.cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      await task.promise;
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  const rangeThreshold = 16 * 1024 ** 2;
  const rangeChunkSize = 256 * 1024;

  async function openPdf(pdfjsLib, file, signal, isCurrent) {
    let task;
    const options = { useSystemFonts: true };
    if (file.size >= rangeThreshold && pdfjsLib.PDFDataRangeTransport) {
      // Read local slices on demand. PDF.js can open the cross-reference table
      // and first page without copying the entire PDF into its worker.
      class LocalPdfRange extends pdfjsLib.PDFDataRangeTransport {
        stopped = false;
        requestDataRange(begin, end) {
          file.slice(begin, end).arrayBuffer().then(data => {
            if (!this.stopped && !signal?.aborted) this.onDataRange(begin, new Uint8Array(data));
          }).catch(() => {
            if (!this.stopped) task.destroy().catch(() => {});
          });
        }
        abort() { this.stopped = true; }
      }
      if (!isCurrent()) return;
      options.range = new LocalPdfRange(file.size, null);
      options.rangeChunkSize = rangeChunkSize;
      options.disableStream = true;
      options.disableAutoFetch = true;
    } else {
      options.data = new Uint8Array(await file.arrayBuffer());
      if (!isCurrent()) return;
    }

    task = pdfjsLib.getDocument(options);
    const cancel = () => { task.destroy().catch(() => {}); };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      return await task.promise;
    } catch (error) {
      await task.destroy().catch(() => {});
      throw error;
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  async function show(file, stage, onProgress, isCurrent, rotations = {}, forceOcr = false, { onlyPage, width = stage.clientWidth, onPage, signal } = {}) {
    const pdfjsLib = window.pdfjsLib;
    if (!pdfjsLib) throw new Error('The local PDF scanner did not load.');
    pdfjsLib.GlobalWorkerOptions.workerSrc = window.EFDP_PDF_WORKER_URL || new URL('vendor/pdf.worker.min.js', document.baseURI).href;
    const pdf = await openPdf(pdfjsLib, file, signal, isCurrent);
    if (!pdf) return;
    if (!isCurrent()) { await pdf.destroy(); return; }
    stage.classList.add('scan-mode');
    stage.replaceChildren();
    const documentBox = document.createElement('div');
    documentBox.className = 'scanned-document'; stage.append(documentBox);
    const allMatches = [];
    let extractedCharacters = 0;
    let ocrPages = 0, cachedOcrPages = 0;
    let ocrError = '';
    const fingerprint = pdf.fingerprints?.[0] || `${file.name}:${file.size}:${file.lastModified}`;
    const rendered = [];
    const pagePixelBudget = Math.min(maxDisplayPixelsPerPage, displayPixels / (onlyPage ? 1 : pdf.numPages));
    try {
      for (let pageNumber = onlyPage || 1; pageNumber <= (onlyPage || pdf.numPages); pageNumber++) {
        if (!isCurrent()) break;
        const page = await pdf.getPage(pageNumber);
        const rotationOffset = rotations[pageNumber] || 0;
        const rotation = (page.rotate + rotationOffset + 360) % 360;
        const { width: pageWidth, height: pageHeight } = page.getViewport({ scale: 1, rotation });
        const scale = Math.min(1.5, Math.max(0.55, (width - 44) / pageWidth));
        const viewport = page.getViewport({ scale, rotation });
        const card = document.createElement('section');
        card.className = 'scanned-page'; card.id = `pdf-page-${pageNumber}`;
        card.dataset.rotation = rotationOffset;
        card.style.width = `${viewport.width}px`;
        const label = document.createElement('div');
        label.className = 'scanned-page-label'; label.textContent = `Page ${pageNumber} of ${pdf.numPages}`;
        const canvasWrap = document.createElement('div');
        canvasWrap.className = 'scanned-page-body';
        canvasWrap.style.width = `${viewport.width}px`; canvasWrap.style.height = `${viewport.height}px`;
        const canvas = document.createElement('canvas');
        const ratio = Math.min(2, window.devicePixelRatio || 1,
          Math.sqrt(pagePixelBudget / (viewport.width * viewport.height)),
          maxDisplayEdge / Math.max(viewport.width, viewport.height));
        canvas.width = Math.max(1, Math.floor(viewport.width * ratio)); canvas.height = Math.max(1, Math.floor(viewport.height * ratio));
        canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
        const layer = document.createElement('div');
        layer.className = 'pdf-hit-layer'; layer.style.width = `${viewport.width}px`; layer.style.height = `${viewport.height}px`;
        const slot = document.createElement('div');
        slot.className = 'scanned-page-slot';
        canvasWrap.append(canvas, layer);
        slot.append(canvasWrap);
        card.append(label, slot);
        documentBox.append(card);
        onPage?.(card, viewport, pageNumber);
        await renderPage(page, { canvasContext: canvas.getContext('2d'), viewport,
          transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] }, signal);
        if (!isCurrent()) break;
        rendered.push({ page, pageNumber, pageWidth, pageHeight, rotation, rotationOffset, viewport, canvas, layer });
        onProgress({ matches: [], page: pageNumber, pages: pdf.numPages, rendering: true });
      }
      const scanStarted = performance.now();
      let processed = 0;
      const report = (page, fraction = 0) => {
        const eta = processed > 0 ? Math.ceil((performance.now() - scanStarted) / 1000 / processed * (pdf.numPages - processed - fraction)) : null;
        onProgress({ matches: [...allMatches], page, pages: pdf.numPages, ocrPages, cachedOcrPages, ocrError, processed: processed + fraction, eta });
      };
      for (const { page, pageNumber, pageWidth, pageHeight, rotation, rotationOffset, viewport, canvas, layer } of rendered) {
        if (!isCurrent()) break;
        const content = await page.getTextContent();
        if (!isCurrent()) break;
        const { text, ranges } = itemRanges(content.items);
        let scanText = text;
        let ocrWords = [];
        let ocrResult = null;
        let source = 'PDF text';
        if ((forceOcr || (text.match(/[a-z]{2,}/gi) || []).length < 12) && isCurrent()) {
          const key = `ocr-v2:${fingerprint}:${file.size}:${pageNumber}${rotationOffset ? `:${rotation}` : ''}`;
          try {
            let result;
            try { result = await window.EFDPStore.get('ocr', key); }
            catch { /* OCR can run without a cache. */ }
            if (!isCurrent()) break;
            if (result) cachedOcrPages++;
            else {
              const ocrViewport = page.getViewport({ scale: Math.min(300 / 72, 2550 / pageWidth, maxOcrEdge / pageHeight), rotation });
              const ocrCanvas = document.createElement('canvas');
              ocrCanvas.width = Math.ceil(ocrViewport.width);
              ocrCanvas.height = Math.ceil(ocrViewport.height);
              try {
                await renderPage(page, { canvasContext: ocrCanvas.getContext('2d'), viewport: ocrViewport }, signal);
                if (!isCurrent()) break;
                result = await window.EFDPOCR.recognize(ocrCanvas, progress => {
                  if (isCurrent() && progress.status === 'recognizing text')
                    report(pageNumber, Math.max(0, Math.min(0.99, progress.progress || 0)));
                }, isCurrent);
                if (!result) break;
                result.width = ocrCanvas.width;
                result.height = ocrCanvas.height;
              } finally {
                ocrCanvas.width = ocrCanvas.height = 0;
              }
              try { await window.EFDPStore.put('ocr', result, key); } catch { /* Cache storage is optional. */ }
            }
            scanText = result.text?.trim() ? result.text : text;
            ocrWords = result.words || [];
            ocrResult = result;
            if (result.text?.trim()) source = 'OCR';
            ocrPages++;
          } catch (error) { ocrError = error.message || 'OCR unavailable'; }
        }
        if (!isCurrent()) break;
        extractedCharacters += scanText.trim().length;
        const matches = window.EFDPScanner.scanText(scanText).map(match => ({ ...match, page: pageNumber, source }));
        allMatches.push(...matches);
        if (source === 'OCR' && ocrResult?.width && ocrResult?.height) addOcrHighlights(layer, matches, ocrWords, ocrResult.width, ocrResult.height, canvas);
        else addHighlights(layer, matches, ranges, viewport, pdfjsLib);
        processed++;
        report(pageNumber);
        page.cleanup();
      }
      return { matches: allMatches, pages: pdf.numPages, extractedCharacters, ocrPages, cachedOcrPages, ocrError };
    } finally {
      await pdf.destroy();
    }
  }
  return { show };
})();
