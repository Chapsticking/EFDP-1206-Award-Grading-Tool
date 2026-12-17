#!/usr/bin/env node
// Build two offline apps from the source files, using only Node's standard library.
import { readFileSync, writeFileSync, mkdirSync, watchFile, unwatchFile, existsSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sources = [
  'index.html', 'styles.css', 'assets/creator-photo.jpg', 'award-template.js', 'store.js', 'vendor/pdf-lib.min.js',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/pdf-lib-LICENSE.md',
  'vendor/pdfjs-LICENSE.txt', 'vendor/tesseract.min.js', 'vendor/ocr-bundle.js',
  'vendor/ocr-LICENSE.md', 'ocr.js', 'scan-rules.js', 'pdf-markup.js', 'pdf-viewer.js', 'print.js', 'app.js',
  'board-room/index.html', 'board-room/styles.css', 'board-room/model.js',
  'board-room/demo.js', 'board-room/awards.js', 'board-room/feedback-export.js', 'board-room/app.js'
];
const graderParts = [
  'award-template.js', 'store.js', 'vendor/pdf-lib.min.js', 'vendor/pdf.min.js',
  'vendor/tesseract.min.js', 'vendor/ocr-bundle.js', 'ocr.js',
  'scan-rules.js', 'pdf-markup.js', 'pdf-viewer.js', 'print.js', 'app.js'
];
const adminParts = ['vendor/pdf-lib.min.js', 'award-template.js', 'board-room/model.js', 'board-room/demo.js', 'board-room/awards.js', 'board-room/feedback-export.js', 'board-room/app.js'];

let output = join(root, 'dist');
let watching = false;
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === '--help' || arg === '-h') {
    console.log(`Teal Line offline compiler

Usage: node tools/build.mjs [--out DIR] [--watch]

Produces six standalone files in dist/ by default:
  grader.html  grader.js  grader.css
  admin.html   admin.js   admin.css

Open grader.html or admin.html directly. No server, CDN, or npm install is needed.
--watch rebuilds when source files change; refresh the browser to see changes.`);
    process.exit(0);
  }
  if (arg === '--watch' || arg === '-w') watching = true;
  else if (arg === '--out') {
    if (!process.argv[i + 1]) throw Error('--out needs a directory.');
    output = resolve(process.cwd(), process.argv[++i]);
  } else throw Error(`Unknown option: ${arg}. Use --help for usage.`);
}

const read = path => readFileSync(join(root, path), 'utf8');
const part = (name, contents = read(name)) => `\n/* === ${name} === */\n${contents}\n;\n`;
function compileHtml(source, css, js, expectedScripts) {
  let html = read(source);
  const scripts = [...html.matchAll(/<script src="[^"]+" defer><\/script>/g)];
  if (scripts.length !== expectedScripts) throw Error(`${source}: expected ${expectedScripts} scripts, found ${scripts.length}. Update the compiler's source list.`);
  const link = '<link rel="stylesheet" href="styles.css">';
  if (!html.includes(link)) throw Error(`${source}: CSS link changed. Update the compiler.`);
  html = html.replace(link, `<link rel="stylesheet" href="${css}">`);
  html = html.replace(/(?:\s*<script src="[^"]+" defer><\/script>)+/, `\n  <script src="${js}" defer></script>`);
  return html;
}
function compileGrader() {
  const worker = read('vendor/pdf.worker.min.js');
  const workerBootstrap = `\n/* Local PDF.js worker, packaged as a Blob URL for three-file distribution. */\nwindow.EFDP_PDF_WORKER_URL = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' }));\nwindow.addEventListener('pagehide', () => URL.revokeObjectURL(window.EFDP_PDF_WORKER_URL), { once: true });\n`;
  const licenseText = `\n/* Bundled third-party license texts, available without a separate file. */\nwindow.TEAL_LINE_VENDOR_LICENSES = Object.freeze(${JSON.stringify({ 'pdf-lib': read('vendor/pdf-lib-LICENSE.md'), 'PDF.js': read('vendor/pdfjs-LICENSE.txt'), 'Offline OCR': read('vendor/ocr-LICENSE.md') })});\n`;
  return graderParts.map(name => {
    let content = read(name);
    if (name === 'pdf-viewer.js') {
      const original = "window.EFDP_PDF_WORKER_URL || new URL('vendor/pdf.worker.min.js', document.baseURI).href";
      if (!content.includes(original)) throw Error('PDF worker reference changed. Update the compiler.');
      content = content.replace(original, 'window.EFDP_PDF_WORKER_URL');
    }
    if (name === 'app.js') {
      if (!content.includes('board-room/index.html')) throw Error('Grader navigation link changed. Update the compiler.');
      content = content.replaceAll('board-room/index.html', 'admin.html');
      const photo = 'assets/creator-photo.jpg';
      if (!content.includes(photo)) throw Error('Credits photo reference changed. Update the compiler.');
      const image = readFileSync(join(root, photo)).toString('base64');
      content = content.replace(photo, `data:image/jpeg;base64,${image}`);
    }
    return part(name, content) + (name === 'vendor/pdf.min.js' ? workerBootstrap : '');
  }).join('') + licenseText;
}
function compileAdmin() {
  return adminParts.map(name => {
    let content = read(name);
    if (name === 'board-room/app.js') {
      if (!content.includes('../index.html')) throw Error('Admin navigation link changed. Update the compiler.');
      content = content.replaceAll('../index.html', 'grader.html');
    }
    return part(name, content);
  }).join('') + `\n/* PDF-Lib license\n${read('vendor/pdf-lib-LICENSE.md')}\n*/\n`;
}
function write(name, contents) {
  const path = join(output, name);
  if (!existsSync(path) || readFileSync(path, 'utf8') !== contents) writeFileSync(path, contents);
  const bytes = Buffer.byteLength(contents);
  const size = bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MiB` : `${(bytes / 1024).toFixed(1)} KiB`;
  return `${name.padEnd(13)} ${size.padStart(9)}`;
}
function verify() {
  for (const name of ['grader.js', 'admin.js']) {
    const result = spawnSync(process.execPath, ['--check', join(output, name)], { encoding: 'utf8' });
    if (result.status !== 0) throw Error(`${name} failed syntax check:\n${result.stderr}`);
  }
  for (const name of ['grader.html', 'admin.html']) {
    const html = readFileSync(join(output, name), 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
    for (const ref of refs) if (!ref.startsWith('#') && !existsSync(join(output, ref))) throw Error(`${name} has a missing local reference: ${ref}`);
  }
}
function build() {
  mkdirSync(output, { recursive: true });
  const files = [
    ['grader.html', compileHtml('index.html', 'grader.css', 'grader.js', 12)],
    ['grader.js', compileGrader()],
    ['grader.css', read('styles.css')],
    ['admin.html', compileHtml('board-room/index.html', 'admin.css', 'admin.js', 7)],
    ['admin.js', compileAdmin()],
    ['admin.css', read('board-room/styles.css')]
  ];
  const report = files.map(([name, contents]) => write(name, contents));
  verify();
  console.log(`\nTeal Line compiled → ${relative(process.cwd(), output) || '.'}\n${report.join('\n')}\n✓ Both apps are offline and the generated scripts pass syntax checks.\n`);
}

build();
if (watching) {
  console.log('Watching source files. Refresh grader.html or admin.html after a rebuild. Press Ctrl+C to stop.');
  const watched = sources.map(name => resolve(root, name));
  let timer;
  for (const file of watched) watchFile(file, { interval: 500 }, (current, previous) => {
    if (current.mtimeMs === previous.mtimeMs && current.size === previous.size) return;
    clearTimeout(timer);
    timer = setTimeout(() => { try { build(); } catch (error) { console.error(`Build failed: ${error.message}`); } }, 120);
  });
  process.on('SIGINT', () => { watched.forEach(unwatchFile); process.exit(0); });
}
