import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFileIfExists(src, dest) {
  if (!fs.existsSync(src)) {
    return false;
  }
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
  return true;
}

// 1. Copy app icon into static/icon.svg for manifest & favicon
const iconSrc = path.join(rootDir, 'assets', 'icon.svg');
const iconDest = path.join(rootDir, 'static', 'icon.svg');
if (copyFileIfExists(iconSrc, iconDest)) {
  console.log('[copy-assets] Copied assets/icon.svg -> static/icon.svg');
} else {
  console.warn('[copy-assets] Missing assets/icon.svg');
}

// 2. Copy only the actually used onnxruntime-web WASM & MJS runtime files into static/ort/
const ORT_WHITELIST = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
];
const ortSrcDir = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
const ortDestDir = path.join(rootDir, 'static', 'ort');
if (fs.existsSync(ortSrcDir)) {
  ensureDir(ortDestDir);
  // Remove stale files (e.g. unused asyncify/jspi builds)
  for (const existing of fs.readdirSync(ortDestDir)) {
    fs.rmSync(path.join(ortDestDir, existing), { force: true, recursive: true });
  }
  let copiedCount = 0;
  for (const name of ORT_WHITELIST) {
    const src = path.join(ortSrcDir, name);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(ortDestDir, name));
      copiedCount += 1;
    } else {
      console.warn(`[copy-assets] Missing expected onnxruntime-web file: ${name}`);
    }
  }
  console.log(`[copy-assets] Copied ${copiedCount} onnxruntime-web files -> static/ort/`);
} else {
  console.warn('[copy-assets] node_modules/onnxruntime-web/dist not found yet');
}

// 3. Copy zxing_reader.wasm into static/wasm/
const zxingCandidates = [
  path.join(rootDir, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'),
  path.join(rootDir, 'node_modules', 'zxing-wasm', 'dist', 'full', 'zxing_full.wasm'),
];
const zxingDest = path.join(rootDir, 'static', 'wasm', 'zxing_reader.wasm');
const foundZxing = zxingCandidates.find((p) => fs.existsSync(p));
if (foundZxing) {
  copyFileIfExists(foundZxing, zxingDest);
  const sizeKb = (fs.statSync(zxingDest).size / 1024).toFixed(1);
  console.log(
    `[copy-assets] Copied ${path.relative(rootDir, foundZxing)} -> static/wasm/zxing_reader.wasm (${sizeKb} KB)`
  );
} else {
  console.warn('[copy-assets] zxing_reader.wasm not found in node_modules/zxing-wasm');
}

// 4. Copy self-hosted Tesseract.js worker & LSTM WASM-JS cores into static/tesseract/
// Note: tesseract-core-*-lstm.wasm.js files embed their WASM binary directly as base64.
const tesseractDestDir = path.join(rootDir, 'static', 'tesseract');
const tesseractWorkerSrc = path.join(rootDir, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
const tesseractCoreSrcDir = path.join(rootDir, 'node_modules', 'tesseract.js-core');
const TESSERACT_CORE_WHITELIST = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];

ensureDir(tesseractDestDir);
for (const existing of fs.readdirSync(tesseractDestDir)) {
  fs.rmSync(path.join(tesseractDestDir, existing), { force: true, recursive: true });
}

let tesseractCopied = 0;
if (copyFileIfExists(tesseractWorkerSrc, path.join(tesseractDestDir, 'worker.min.js'))) {
  tesseractCopied += 1;
} else {
  console.warn('[copy-assets] Missing node_modules/tesseract.js/dist/worker.min.js');
}

if (fs.existsSync(tesseractCoreSrcDir)) {
  for (const name of TESSERACT_CORE_WHITELIST) {
    const src = path.join(tesseractCoreSrcDir, name);
    if (copyFileIfExists(src, path.join(tesseractDestDir, name))) {
      tesseractCopied += 1;
    } else {
      console.warn(`[copy-assets] Missing expected tesseract.js-core file: ${name}`);
    }
  }
} else {
  console.warn('[copy-assets] node_modules/tesseract.js-core not found yet');
}
console.log(`[copy-assets] Copied ${tesseractCopied} tesseract files -> static/tesseract/`);

// 5. Download deu + eng + rus fast tessdata into static/tessdata/ (only if not already present)
const TESSDATA_BASE_URL = 'https://tessdata.projectnaptha.com/4.0.0_fast';
const TESSDATA_FILES = ['deu.traineddata.gz', 'eng.traineddata.gz', 'rus.traineddata.gz'];
const tessdataDestDir = path.join(rootDir, 'static', 'tessdata');
ensureDir(tessdataDestDir);

async function downloadFileIfMissing(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    const sizeKb = (fs.statSync(dest).size / 1024).toFixed(1);
    console.log(`[copy-assets] Keeping cached ${path.relative(rootDir, dest)} (${sizeKb} KB)`);
    return;
  }

  const tmpDest = `${dest}.tmp`;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength === 0) {
      throw new Error('Empty response body');
    }
    fs.writeFileSync(tmpDest, buffer);
    fs.renameSync(tmpDest, dest);
    const sizeKb = (buffer.byteLength / 1024).toFixed(1);
    console.log(`[copy-assets] Downloaded ${url} -> ${path.relative(rootDir, dest)} (${sizeKb} KB)`);
  } catch (err) {
    fs.rmSync(tmpDest, { force: true });
    console.warn(
      `[copy-assets] Could not download ${url} (${err instanceof Error ? err.message : String(err)})`
    );
  }
}

for (const filename of TESSDATA_FILES) {
  await downloadFileIfMissing(
    `${TESSDATA_BASE_URL}/${filename}`,
    path.join(tessdataDestDir, filename)
  );
}
