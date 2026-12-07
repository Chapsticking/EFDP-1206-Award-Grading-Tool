# Bundled offline PDF utilities

- `pdf-lib.min.js` is pdf-lib 1.17.1, used to assemble a single printable meeting PDF. MIT license: `pdf-lib-LICENSE.md`.
- `pdf.min.js` and `pdf.worker.min.js` are PDF.js 3.11.174, used to render PDFs and extract selectable text for color flags. Apache 2.0 license: `pdfjs-LICENSE.txt`.

- `tesseract.min.js` and `ocr-bundle.js` package Tesseract.js 6.0.1, tesseract.js-core 6.1.2, and the English `4.0.0_best_int` model for browser OCR. Licenses: `ocr-LICENSE.md`.

These files are loaded from this folder. The app does not fetch code, PDFs, OCR models, or scan data from a CDN at runtime.
