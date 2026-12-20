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

// 1. Copy app icon into public/icon.svg for manifest & favicon
const iconSrc = path.join(rootDir, 'assets', 'icon.svg');
const iconDest = path.join(rootDir, 'public', 'icon.svg');
if (copyFileIfExists(iconSrc, iconDest)) {
  console.log('[copy-assets] Copied assets/icon.svg -> public/icon.svg');
} else {
  console.warn('[copy-assets] Missing assets/icon.svg');
}

// 2. Copy onnxruntime-web WASM & MJS runtime files into public/ort/
const ortSrcDir = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
const ortDestDir = path.join(rootDir, 'public', 'ort');
if (fs.existsSync(ortSrcDir)) {
  ensureDir(ortDestDir);
  const entries = fs.readdirSync(ortSrcDir);
  let copiedCount = 0;
  for (const name of entries) {
    // Only copy the runtime wasm/mjs files needed by ort-wasm (skip source maps & training bundles)
    const isOrtWasm = name.startsWith('ort-wasm-') && (name.endsWith('.wasm') || name.endsWith('.mjs'));
    if (isOrtWasm && !name.includes('training')) {
      fs.copyFileSync(path.join(ortSrcDir, name), path.join(ortDestDir, name));
      copiedCount += 1;
    }
  }
  console.log(`[copy-assets] Copied ${copiedCount} onnxruntime-web files -> public/ort/`);
} else {
  console.warn('[copy-assets] node_modules/onnxruntime-web/dist not found yet');
}

// 3. Copy zxing_reader.wasm into public/wasm/
const zxingCandidates = [
  path.join(rootDir, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'),
  path.join(rootDir, 'node_modules', 'zxing-wasm', 'dist', 'full', 'zxing_full.wasm'),
];
const zxingDest = path.join(rootDir, 'public', 'wasm', 'zxing_reader.wasm');
const foundZxing = zxingCandidates.find((p) => fs.existsSync(p));
if (foundZxing) {
  copyFileIfExists(foundZxing, zxingDest);
  const sizeKb = (fs.statSync(zxingDest).size / 1024).toFixed(1);
  console.log(
    `[copy-assets] Copied ${path.relative(rootDir, foundZxing)} -> public/wasm/zxing_reader.wasm (${sizeKb} KB)`
  );
} else {
  console.warn('[copy-assets] zxing_reader.wasm not found in node_modules/zxing-wasm');
}
