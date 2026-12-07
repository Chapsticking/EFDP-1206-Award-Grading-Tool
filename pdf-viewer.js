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

  async function show(file, stage, onProgress, isCurrent) {
    const pdfjsLib = window.pdfjsLib;
    if (!pdfjsLib) throw new Error('The local PDF scanner did not load.');
    pdfjsLib.GlobalWorkerOptions.workerSrc = window.EFDP_PDF_WORKER_URL || new URL('vendor/pdf.worker.min.js', document.baseURI).href;
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjsLib.getDocument({ data, useSystemFonts: true });
    const pdf = await task.promise;
    if (!isCurrent()) { await pdf.destroy(); return; }
    stage.classList.add('scan-mode');
    stage.replaceChildren();
    const documentBox = document.createElement('div');
    documentBox.className = 'scanned-document'; stage.append(documentBox);
    const allMatches = [];
    let extractedCharacters = 0;
    const emptyTextPages = [];
    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (!isCurrent()) break;
        const page = await pdf.getPage(pageNumber);
        const pageWidth = page.getViewport({ scale: 1 }).width;
        const scale = Math.min(1.5, Math.max(0.55, (stage.clientWidth - 44) / pageWidth));
        const viewport = page.getViewport({ scale });
        const card = document.createElement('section');
        card.className = 'scanned-page'; card.id = `pdf-page-${pageNumber}`;
        card.style.width = `${viewport.width}px`;
        const label = document.createElement('div');
        label.className = 'scanned-page-label'; label.textContent = `Page ${pageNumber} of ${pdf.numPages}`;
        const canvasWrap = document.createElement('div');
        canvasWrap.className = 'scanned-page-body';
        canvasWrap.style.width = `${viewport.width}px`; canvasWrap.style.height = `${viewport.height}px`;
        const canvas = document.createElement('canvas');
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.ceil(viewport.width * ratio); canvas.height = Math.ceil(viewport.height * ratio);
        canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
        const layer = document.createElement('div');
        layer.className = 'pdf-hit-layer'; layer.style.width = `${viewport.width}px`; layer.style.height = `${viewport.height}px`;
        canvasWrap.append(canvas, layer); card.append(label, canvasWrap); documentBox.append(card);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] }).promise;
        const content = await page.getTextContent();
        const { text, ranges } = itemRanges(content.items);
        extractedCharacters += text.trim().length;
        if (text.trim().length < 15) emptyTextPages.push(pageNumber);
        const matches = window.EFDPScanner.scanText(text).map(match => ({ ...match, page: pageNumber }));
        allMatches.push(...matches);
        addHighlights(layer, matches, ranges, viewport, pdfjsLib);
        onProgress({ matches: [...allMatches], page: pageNumber, pages: pdf.numPages, extractedCharacters });
        page.cleanup();
      }
      return { matches: allMatches, pages: pdf.numPages, extractedCharacters, emptyTextPages };
    } finally {
      await pdf.destroy();
    }
  }
  return { show };
})();
