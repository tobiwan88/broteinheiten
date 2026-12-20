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
