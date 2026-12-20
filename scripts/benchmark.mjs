import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium, webkit } from '@playwright/test';
import * as ort from 'onnxruntime-node';
import { DEFAULT_ENABLED_PACKS, getVisionFoodsByPacks } from '../src/lib/core/catalog/foods.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const HF_REPO = 'felixhrdyn/mobileclip2-s0-onnx';
const MODEL_SPECS = [
  {
    variant: 'fp32',
    filename: 'vision_model.onnx',
    url: `https://huggingface.co/${HF_REPO}/resolve/main/vision_model.onnx`,
  },
  {
    variant: 'int8',
    filename: 'vision_model_quantized.onnx',
    url: `https://huggingface.co/${HF_REPO}/resolve/main/vision_model_quantized.onnx`,
  },
];

const MODEL_CACHE_DIR = path.join(rootDir, '.cache', 'mobileclip2');
const FIXTURES_DIR = path.join(rootDir, 'e2e', 'fixtures');
const EMBEDDINGS_PATH = path.join(rootDir, 'static', 'models', 'food-embeddings.json');
const BLS4_PATH = path.join(rootDir, 'static', 'data', 'bls4-catalog.json');
const CLIENT_OUT_DIR = path.join(rootDir, '.svelte-kit', 'output', 'client');
const SERVER_OUT_DIR = path.join(rootDir, '.svelte-kit', 'output', 'server');
const PREVIEW_PORT = 4179;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
const IMAGE_SIZE = 256;
const SOFTMAX_LOGIT_SCALE = 20;
const WARM_ITERS = 5;

const FOOD_FIXTURES = [
  { file: 'apple.jpg', expected: ['apfel'], label: 'Apfel' },
  { file: 'banana.jpg', expected: ['banane'], label: 'Banane' },
  { file: 'pretzel.jpg', expected: ['laugenbrezel'], label: 'Laugenbrezel' },
  { file: 'chocolate.jpg', expected: ['praline', 'schokolade'], label: 'Praline / Schokolade' },
];

const LABEL_FIXTURES = [
  { file: 'label-de.png', label: 'DE Etikett (52 g KH)' },
  { file: 'label-ru.png', label: 'RU Etikett (79 g KH)' },
];

function parseArgs(argv) {
  const opts = {
    skipBuild: false,
    skipNode: false,
    skipBrowser: false,
    browser: 'all',
    jsonPath: null,
  };
  for (const arg of argv) {
    if (arg === '--skip-build') opts.skipBuild = true;
    else if (arg === '--skip-node') opts.skipNode = true;
    else if (arg === '--skip-browser') opts.skipBrowser = true;
    else if (arg.startsWith('--browser=')) opts.browser = arg.slice('--browser='.length);
    else if (arg.startsWith('--json=')) opts.jsonPath = arg.slice('--json='.length);
  }
  return opts;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function gzipSize(buffer) {
  return zlib.gzipSync(buffer, { level: 9 }).length;
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

function stats(values) {
  if (values.length === 0) return { min: 0, p50: 0, p95: 0, max: 0, mean: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    min: round2(sorted[0]),
    p50: round2(percentile(sorted, 0.5)),
    p95: round2(percentile(sorted, 0.95)),
    max: round2(sorted[sorted.length - 1]),
    mean: round2(sum / sorted.length),
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function l2Normalize(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

function dot(a, b) {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

function softmax(values, scale) {
  if (values.length === 0) return [];
  let maxLogit = -Infinity;
  for (const v of values) {
    const l = v * scale;
    if (l > maxLogit) maxLogit = l;
  }
  const exps = values.map((v) => Math.exp(v * scale - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

function countLucideImports() {
  const srcFiles = walkFiles(path.join(rootDir, 'src')).filter((f) => /\.(ts|js|svelte)$/.test(f));
  const files = [];
  const uniqueIcons = new Set();
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const re = /import\s*\{([^}]+)\}\s*from\s*['"]lucide-svelte['"]/g;
    let match;
    while ((match = re.exec(content)) !== null) {
      const icons = match[1]
        .split(',')
        .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      for (const icon of icons) uniqueIcons.add(icon);
      files.push({ file: path.relative(rootDir, file), icons });
    }
  }
  const lucideIconsDir = path.join(rootDir, 'node_modules', 'lucide-svelte', 'dist', 'icons');
  const totalPackageIcons = fs.existsSync(lucideIconsDir)
    ? fs.readdirSync(lucideIconsDir).filter((f) => f.endsWith('.svelte')).length
    : null;
  return { files, uniqueIconCount: uniqueIcons.size, uniqueIcons: [...uniqueIcons].sort(), totalPackageIcons };
}

function analyzeBuildAndBundles(skipBuild) {
  console.log('\n=== 1. BUILD & BUNDLE ANALYSE ===');
  let buildDurationMs = null;
  let clientModulesTransformed = null;
  let serverModulesTransformed = null;
  let viteBuildPhases = [];

  if (!skipBuild) {
    const started = performance.now();
    const rawOutput = execSync('npm run build', {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    buildDurationMs = Math.round(performance.now() - started);
    const clean = rawOutput.replace(/\x1b\[[0-9;]*m/g, '');
    const modMatches = [...clean.matchAll(/(\d+)\s+modules transformed/g)];
    if (modMatches.length >= 1) serverModulesTransformed = Number(modMatches[0][1]);
    if (modMatches.length >= 2) clientModulesTransformed = Number(modMatches[1][1]);
    const builtMatches = [...clean.matchAll(/built in\s+([\d.]+(?:ms|s))/g)];
    viteBuildPhases = builtMatches.map((m) => m[1]);
    console.log(
      `npm run build Dauer: ${buildDurationMs} ms | Vite Phasen: ${viteBuildPhases.join(', ') || '–'} | Module (server/client): ${serverModulesTransformed ?? '–'} / ${clientModulesTransformed ?? '–'}`
    );
  } else {
    console.log('npm run build übersprungen (--skip-build). Analysiere vorhandene Build-Artefakte.');
  }

  // Client immutable chunks
  const immutableDir = path.join(CLIENT_OUT_DIR, '_app', 'immutable');
  const immutableFiles = walkFiles(immutableDir).map((full) => {
    const buf = fs.readFileSync(full);
    const rel = path.relative(CLIENT_OUT_DIR, full);
    const category = path.relative(immutableDir, full).split(path.sep)[0] || 'other';
    const ext = path.extname(full).toLowerCase();
    return { rel, category, ext, rawBytes: buf.length, gzipBytes: gzipSize(buf) };
  });

  const sortedByRaw = [...immutableFiles].sort((a, b) => b.rawBytes - a.rawBytes);
  const byCategory = {};
  for (const f of immutableFiles) {
    if (!byCategory[f.category]) byCategory[f.category] = { count: 0, rawBytes: 0, gzipBytes: 0 };
    byCategory[f.category].count += 1;
    byCategory[f.category].rawBytes += f.rawBytes;
    byCategory[f.category].gzipBytes += f.gzipBytes;
  }

  const totalClientRaw = immutableFiles.reduce((s, f) => s + f.rawBytes, 0);
  const totalClientGzip = immutableFiles.reduce((s, f) => s + f.gzipBytes, 0);
  const jsFiles = immutableFiles.filter((f) => f.ext === '.js' && f.category !== 'workers');
  const workerFiles = immutableFiles.filter((f) => f.category === 'workers');
  const cssFiles = immutableFiles.filter((f) => f.ext === '.css');

  // Inspect initial page eager imports from Vite manifest
  let manifestAnalysis = null;
  const manifestPath = path.join(CLIENT_OUT_DIR, '.vite', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const entryKeys = Object.keys(manifest).filter(
      (k) => manifest[k].isEntry || k.includes('nodes/0') || k.includes('nodes/2')
    );
    const visited = new Set();
    const visit = (key) => {
      if (visited.has(key) || !manifest[key]) return;
      visited.add(key);
      for (const imp of manifest[key].imports || []) visit(imp);
    };
    for (const k of entryKeys) visit(k);
    let eagerRaw = 0;
    let eagerGzip = 0;
    const eagerChunks = [];
    for (const k of visited) {
      const file = manifest[k].file;
      if (!file) continue;
      const full = path.join(CLIENT_OUT_DIR, file);
      if (fs.existsSync(full)) {
        const buf = fs.readFileSync(full);
        const gz = gzipSize(buf);
        eagerRaw += buf.length;
        eagerGzip += gz;
        eagerChunks.push({ key: k, file, rawBytes: buf.length, gzipBytes: gz });
      }
    }
    manifestAnalysis = {
      eagerRawBytes: eagerRaw,
      eagerGzipBytes: eagerGzip,
      eagerChunks: eagerChunks.sort((a, b) => b.rawBytes - a.rawBytes),
      hasTesseractEager: eagerChunks.some((c) => {
        const text = fs.readFileSync(path.join(CLIENT_OUT_DIR, c.file), 'utf8');
        return text.includes('tessdata.projectnaptha.com') || text.includes('tesseract');
      }),
      hasBarcodeEager: eagerChunks.some((c) => {
        const text = fs.readFileSync(path.join(CLIENT_OUT_DIR, c.file), 'utf8');
        return text.includes('zxing_reader.wasm') || text.includes('BarcodeDetector');
      }),
      hasOrtWebGpuLazy: manifest['node_modules/onnxruntime-web/dist/ort.webgpu.mjs'] !== undefined ||
        Object.keys(manifest).some((k) => k.toLowerCase().includes('webgpu')),
    };
  }

  // Static assets
  const embBuf = fs.readFileSync(EMBEDDINGS_PATH);
  const embJson = JSON.parse(embBuf.toString('utf8'));
  const blsBuf = fs.readFileSync(BLS4_PATH);
  const blsJson = JSON.parse(blsBuf.toString('utf8'));
  const zxingPath = path.join(rootDir, 'static', 'wasm', 'zxing_reader.wasm');
  const zxingBuf = fs.readFileSync(zxingPath);

  const ortDir = path.join(rootDir, 'static', 'ort');
  const ortFiles = fs
    .readdirSync(ortDir)
    .sort()
    .map((name) => {
      const buf = fs.readFileSync(path.join(ortDir, name));
      return { name, rawBytes: buf.length, gzipBytes: gzipSize(buf) };
    });
  const totalOrtRaw = ortFiles.reduce((s, f) => s + f.rawBytes, 0);
  const totalOrtGzip = ortFiles.reduce((s, f) => s + f.gzipBytes, 0);

  const serverFiles = walkFiles(SERVER_OUT_DIR);
  const totalServerRaw = serverFiles.reduce((s, f) => s + fs.statSync(f).size, 0);

  const lucide = countLucideImports();

  console.log(`Client immutable gesamt: ${formatBytes(totalClientRaw)} roh / ${formatBytes(totalClientGzip)} gzip (${immutableFiles.length} Dateien)`);
  console.log(`  JS (ohne Worker): ${formatBytes(jsFiles.reduce((s, f) => s + f.rawBytes, 0))} roh / ${formatBytes(jsFiles.reduce((s, f) => s + f.gzipBytes, 0))} gzip (${jsFiles.length} Dateien)`);
  console.log(`  Worker: ${formatBytes(workerFiles.reduce((s, f) => s + f.rawBytes, 0))} roh / ${formatBytes(workerFiles.reduce((s, f) => s + f.gzipBytes, 0))} gzip (${workerFiles.length} Dateien)`);
  console.log(`  CSS: ${formatBytes(cssFiles.reduce((s, f) => s + f.rawBytes, 0))} roh / ${formatBytes(cssFiles.reduce((s, f) => s + f.gzipBytes, 0))} gzip (${cssFiles.length} Dateien)`);
  if (manifestAnalysis) {
    console.log(
      `  Eager initial JS: ${formatBytes(manifestAnalysis.eagerRawBytes)} roh / ${formatBytes(manifestAnalysis.eagerGzipBytes)} gzip | Tesseract eager: ${manifestAnalysis.hasTesseractEager} | Barcode/ZXing eager: ${manifestAnalysis.hasBarcodeEager}`
    );
  }
  console.log(`Top 8 Client-Chunks (roh):`);
  for (const c of sortedByRaw.slice(0, 8)) {
    console.log(`  ${c.rel.padEnd(55)} ${formatBytes(c.rawBytes).padStart(10)} roh | ${formatBytes(c.gzipBytes).padStart(10)} gzip`);
  }
  console.log(`Statische Daten:`);
  console.log(`  food-embeddings.json: ${formatBytes(embBuf.length)} roh / ${formatBytes(gzipSize(embBuf))} gzip (${Object.keys(embJson.items).length} Foods, ${embJson.dimension}-dim)`);
  console.log(`  bls4-catalog.json:    ${formatBytes(blsBuf.length)} roh / ${formatBytes(gzipSize(blsBuf))} gzip (${Array.isArray(blsJson.items) ? blsJson.items.length : Object.keys(blsJson).length} Einträge)`);
  console.log(`  zxing_reader.wasm:    ${formatBytes(zxingBuf.length)} roh / ${formatBytes(gzipSize(zxingBuf))} gzip`);
  console.log(`  static/ort/ (${ortFiles.length} Dateien): ${formatBytes(totalOrtRaw)} roh / ${formatBytes(totalOrtGzip)} gzip`);
  for (const f of ortFiles) {
    console.log(`    ${f.name.padEnd(42)} ${formatBytes(f.rawBytes).padStart(10)} roh | ${formatBytes(f.gzipBytes).padStart(10)} gzip`);
  }
  console.log(`lucide-svelte: ${lucide.uniqueIconCount} genutzte Icons über ${lucide.files.length} Dateien (Paket enthält ${lucide.totalPackageIcons ?? '?'} Icon-Dateien)`);

  // Check top chunk content clues
  const chunkSignatures = sortedByRaw.slice(0, 12).map((c) => {
    const text = fs.readFileSync(path.join(CLIENT_OUT_DIR, c.rel), 'utf8');
    const clues = [];
    if (text.includes('onnxruntime') || text.includes('InferenceSession')) clues.push('onnxruntime-web');
    if (text.includes('tessdata.projectnaptha.com') || text.includes('tesseract')) clues.push('tesseract.js');
    if (text.includes('zxing_reader.wasm') || text.includes('BarcodeDetector')) clues.push('barcode-detector/zxing');
    if (text.includes('laugenbrezel') && text.includes('pelmeni')) clues.push('food-catalog');
    if (text.includes('svelte')) clues.push('svelte-runtime');
    if (text.includes('lucide')) clues.push('lucide-icons');
    return { rel: c.rel, rawBytes: c.rawBytes, gzipBytes: c.gzipBytes, clues };
  });

  return {
    buildDurationMs,
    viteBuildPhases,
    serverModulesTransformed,
    clientModulesTransformed,
    totalClientRawBytes: totalClientRaw,
    totalClientGzipBytes: totalClientGzip,
    byCategory,
    topChunks: sortedByRaw.slice(0, 12),
    chunkSignatures,
    manifestAnalysis,
    staticAssets: {
      foodEmbeddings: {
        rawBytes: embBuf.length,
        gzipBytes: gzipSize(embBuf),
        itemCount: Object.keys(embJson.items).length,
        dimension: embJson.dimension,
      },
      bls4Catalog: {
        rawBytes: blsBuf.length,
        gzipBytes: gzipSize(blsBuf),
        itemCount: Array.isArray(blsJson.items) ? blsJson.items.length : null,
      },
      zxingWasm: {
        rawBytes: zxingBuf.length,
        gzipBytes: gzipSize(zxingBuf),
      },
      ortDir: {
        fileCount: ortFiles.length,
        totalRawBytes: totalOrtRaw,
        totalGzipBytes: totalOrtGzip,
        files: ortFiles,
      },
    },
    serverOutputRawBytes: totalServerRaw,
    lucide,
  };
}

async function ensureVisionModel(spec) {
  fs.mkdirSync(MODEL_CACHE_DIR, { recursive: true });
  const target = path.join(MODEL_CACHE_DIR, spec.filename);
  if (fs.existsSync(target) && fs.statSync(target).size > 0) {
    const sizeBytes = fs.statSync(target).size;
    console.log(`[model] Cached ${spec.filename} (${formatBytes(sizeBytes)})`);
    return { path: target, sizeBytes, downloaded: false, downloadMs: 0 };
  }

  console.log(`[model] Downloading ${spec.url} ...`);
  const start = performance.now();
  const res = await fetch(spec.url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${spec.url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const downloadMs = Math.round(performance.now() - start);
  fs.writeFileSync(target, buf);
  console.log(`[model] Saved ${spec.filename} (${formatBytes(buf.length)} in ${downloadMs} ms)`);
  return { path: target, sizeBytes: buf.length, downloaded: true, downloadMs };
}

/**
 * Decodes images via Chromium createImageBitmap + 256x256 center-crop + raw RGB [0,1] CHW Float32,
 * matching src/lib/core/ml/vision.ts bit-for-bit.
 */
async function decodeFixturesExact(filenames) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<html><body></body></html>');
    const results = {};
    for (const file of filenames) {
      const full = path.join(FIXTURES_DIR, file);
      const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
      const b64 = fs.readFileSync(full).toString('base64');
      const decoded = await page.evaluate(
        async ({ b64Data, mimeType, size }) => {
          const bin = atob(b64Data);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const blob = new Blob([bytes], { type: mimeType });
          const bitmap = await createImageBitmap(blob);
          const width = bitmap.width;
          const height = bitmap.height;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const minDim = Math.min(width, height);
          const sx = (width - minDim) / 2;
          const sy = (height - minDim) / 2;
          ctx.drawImage(bitmap, sx, sy, minDim, minDim, 0, 0, size, size);
          bitmap.close();
          const { data } = ctx.getImageData(0, 0, size, size);
          canvas.width = 0;
          canvas.height = 0;
          const channelSize = size * size;
          const chw = new Array(3 * channelSize);
          for (let i = 0; i < channelSize; i++) {
            const p = i * 4;
            chw[i] = data[p] / 255;
            chw[channelSize + i] = data[p + 1] / 255;
            chw[2 * channelSize + i] = data[p + 2] / 255;
          }
          return { width, height, chw };
        },
        { b64Data: b64, mimeType: mime, size: IMAGE_SIZE }
      );
      results[file] = {
        width: decoded.width,
        height: decoded.height,
        chw: Float32Array.from(decoded.chw),
      };
    }
    return results;
  } finally {
    await browser.close();
  }
}

async function runNodeVisionBenchmarks() {
  console.log('\n=== 2. NODE ONNX VISION-GENAUIGKEIT & LATENZ (FP32 vs INT8) ===');
  const embeddings = JSON.parse(fs.readFileSync(EMBEDDINGS_PATH, 'utf8'));
  const activeFoods = getVisionFoodsByPacks(DEFAULT_ENABLED_PACKS);
  const allFixtureNames = [
    ...FOOD_FIXTURES.map((f) => f.file),
    ...LABEL_FIXTURES.map((f) => f.file),
  ];
  const decoded = await decodeFixturesExact(allFixtureNames);

  const variantResults = {};
  const embeddingsByVariant = {};

  for (const spec of MODEL_SPECS) {
    const modelInfo = await ensureVisionModel(spec);
    const loadStart = performance.now();
    const session = await ort.InferenceSession.create(modelInfo.path, {
      executionProviders: ['cpu'],
    });
    const sessionCreateMs = round2(performance.now() - loadStart);
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];

    let firstRunMs = null;
    const warmAllMs = [];
    const foodResults = [];
    const labelResults = [];
    embeddingsByVariant[spec.variant] = {};

    const inferOnce = async (chw) => {
      const inputTensor = new ort.Tensor('float32', chw, [1, 3, IMAGE_SIZE, IMAGE_SIZE]);
      const t0 = performance.now();
      const outputs = await session.run({ [inputName]: inputTensor });
      const elapsed = performance.now() - t0;
      const emb = l2Normalize(outputs[outputName].data);
      return { emb, elapsedMs: elapsed };
    };

    for (const fx of FOOD_FIXTURES) {
      const { chw, width, height } = decoded[fx.file];
      // Cold / first run for image
      const cold = await inferOnce(chw);
      if (firstRunMs === null) firstRunMs = round2(cold.elapsedMs);

      const iterTimes = [];
      let emb = cold.emb;
      for (let i = 0; i < WARM_ITERS; i++) {
        const res = await inferOnce(chw);
        iterTimes.push(res.elapsedMs);
        warmAllMs.push(res.elapsedMs);
        emb = res.emb;
      }

      embeddingsByVariant[spec.variant][fx.file] = emb;

      const labelSim = round4(dot(emb, embeddings.labelAnchor));
      const foodSim = round4(dot(emb, embeddings.foodAnchor));

      const rawSims = [];
      for (const food of activeFoods) {
        const vec = embeddings.items[food.id];
        if (!vec) continue;
        rawSims.push({
          foodId: food.id,
          nameDe: food.nameDe,
          category: food.category,
          pack: food.pack,
          similarity: dot(emb, vec),
        });
      }
      const probs = softmax(
        rawSims.map((r) => r.similarity),
        SOFTMAX_LOGIT_SCALE
      );
      const ranked = rawSims
        .map((r, i) => ({
          ...r,
          similarity: round4(r.similarity),
          confidence: round4(probs[i]),
        }))
        .sort((a, b) => b.similarity - a.similarity);

      const expectedRankIdx = ranked.findIndex((r) => fx.expected.includes(r.foodId));
      const expectedRank = expectedRankIdx >= 0 ? expectedRankIdx + 1 : null;
      const expectedCandidate = expectedRankIdx >= 0 ? ranked[expectedRankIdx] : null;
      const margin12 = ranked.length >= 2 ? round4(ranked[0].similarity - ranked[1].similarity) : 0;

      foodResults.push({
        file: fx.file,
        label: fx.label,
        dimensions: `${width}×${height}`,
        expected: fx.expected,
        expectedRank,
        top1Hit: expectedRank === 1,
        top3Hit: expectedRank !== null && expectedRank <= 3,
        expectedScore: expectedCandidate ? expectedCandidate.similarity : null,
        marginTop1Top2: margin12,
        labelSimilarity: labelSim,
        foodSimilarity: foodSim,
        anchorDeltaFoodMinusLabel: round4(foodSim - labelSim),
        latency: stats(iterTimes),
        top5: ranked.slice(0, 5),
      });
    }

    for (const fx of LABEL_FIXTURES) {
      const { chw, width, height } = decoded[fx.file];
      const { emb, elapsedMs } = await inferOnce(chw);
      embeddingsByVariant[spec.variant][fx.file] = emb;
      const labelSim = round4(dot(emb, embeddings.labelAnchor));
      const foodSim = round4(dot(emb, embeddings.foodAnchor));
      labelResults.push({
        file: fx.file,
        label: fx.label,
        dimensions: `${width}×${height}`,
        labelSimilarity: labelSim,
        foodSimilarity: foodSim,
        anchorDeltaLabelMinusFood: round4(labelSim - foodSim),
        labelWinsWith03Margin: labelSim > foodSim + 0.03,
        elapsedMs: round2(elapsedMs),
      });
    }

    await session.release();

    const top1Count = foodResults.filter((r) => r.top1Hit).length;
    const top3Count = foodResults.filter((r) => r.top3Hit).length;
    const warmStats = stats(warmAllMs);

    console.log(
      `\n[${spec.variant.toUpperCase()}] ${spec.filename} (${formatBytes(modelInfo.sizeBytes)}) | Session.create: ${sessionCreateMs} ms | 1.Run: ${firstRunMs} ms | Warm (${warmAllMs.length}x): P50=${warmStats.p50} ms P95=${warmStats.p95} ms Mean=${warmStats.mean} ms`
    );
    console.log(`  Top-1: ${top1Count}/${foodResults.length} | Top-3: ${top3Count}/${foodResults.length}`);
    for (const r of foodResults) {
      const top3Str = r.top5
        .slice(0, 3)
        .map((c, i) => `#${i + 1} ${c.nameDe} (${c.similarity.toFixed(4)})`)
        .join(' | ');
      console.log(
        `  ${r.file.padEnd(14)} Rank=${r.expectedRank ?? '–'} Margin1-2=${r.marginTop1Top2.toFixed(4)} Anchor(F-L)=${r.anchorDeltaFoodMinusLabel.toFixed(4)} | ${top3Str}`
      );
    }
    for (const l of labelResults) {
      console.log(
        `  ${l.file.padEnd(14)} label=${l.labelSimilarity.toFixed(4)} food=${l.foodSimilarity.toFixed(4)} delta(L-F)=${l.anchorDeltaLabelMinusFood.toFixed(4)} margin>0.03=${l.labelWinsWith03Margin}`
      );
    }

    variantResults[spec.variant] = {
      filename: spec.filename,
      sizeBytes: modelInfo.sizeBytes,
      downloaded: modelInfo.downloaded,
      downloadMs: modelInfo.downloadMs,
      sessionCreateMs,
      firstRunMs,
      warmLatencyMs: warmStats,
      top1Hits: top1Count,
      top3Hits: top3Count,
      totalFoodsEvaluated: foodResults.length,
      foods: foodResults,
      labels: labelResults,
    };
  }

  // Cosine drift FP32 vs INT8
  const quantizationDrift = {};
  for (const name of allFixtureNames) {
    const a = embeddingsByVariant.fp32[name];
    const b = embeddingsByVariant.int8[name];
    quantizationDrift[name] = round4(dot(a, b));
  }
  console.log('\nFP32 vs INT8 Embedding-Cosine-Ähnlichkeit:');
  for (const [file, cos] of Object.entries(quantizationDrift)) {
    console.log(`  ${file.padEnd(14)} cos(fp32, int8) = ${cos.toFixed(4)}`);
  }

  return {
    activeFoodCount: activeFoods.length,
    warmIterationsPerImage: WARM_ITERS,
    variants: variantResults,
    quantizationDrift,
  };
}

async function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview-Server unter ${url} antwortete nicht innerhalb von ${timeoutMs} ms.`);
}

async function startPreviewServer() {
  const proc = spawn(
    'npm',
    ['run', 'preview', '--', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'],
    {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    }
  );
  let stderr = '';
  proc.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  try {
    await waitForServer(PREVIEW_URL, 30_000);
  } catch (err) {
    proc.kill('SIGTERM');
    throw new Error(`${err.message}\n${stderr}`);
  }
  return proc;
}

async function readAppTelemetry(page) {
  return page.evaluate(() => {
    const rawBench = localStorage.getItem('broteinheiten_benchmark_history');
    return rawBench ? JSON.parse(rawBench) : [];
  });
}

async function readCacheInfo(page) {
  return page.evaluate(async () => {
    let opfsFiles = [];
    try {
      if (navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('broteinheiten-models');
        for await (const [name, handle] of dir.entries()) {
          if (handle.kind === 'file') {
            const f = await handle.getFile();
            opfsFiles.push({ name, sizeBytes: f.size });
          }
        }
      }
    } catch {
      // ignore
    }
    let cacheApiFiles = [];
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open('broteinheiten-models-v1');
        const keys = await cache.keys();
        for (const req of keys) {
          const resp = await cache.match(req);
          const blob = resp ? await resp.blob() : null;
          cacheApiFiles.push({ url: req.url, sizeBytes: blob?.size ?? 0 });
        }
      }
    } catch {
      // ignore
    }
    return { opfsFiles, cacheApiFiles };
  });
}

async function measureFirstLoad(browser, label) {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  const requests = [];
  page.on('response', async (res) => {
    try {
      const headers = await res.allHeaders();
      const url = res.url();
      const encodedLen = Number(headers['content-length'] || 0);
      requests.push({
        url: url.replace(PREVIEW_URL, ''),
        status: res.status(),
        contentType: headers['content-type'] || '',
        contentLength: encodedLen,
      });
    } catch {
      // ignore
    }
  });

  const t0 = performance.now();
  await page.goto(PREVIEW_URL, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Wie viele BE sind das?' }).waitFor({ state: 'visible' });
  const readyMs = Math.round(performance.now() - t0);

  const perf = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paints = performance.getEntriesByType('paint');
    const resources = performance.getEntriesByType('resource');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');
    const jsRes = resources.filter((r) => r.name.endsWith('.js'));
    const cssRes = resources.filter((r) => r.name.endsWith('.css'));
    const totalTransfer = resources.reduce((s, r) => s + (r.transferSize || 0), 0) + (nav?.transferSize || 0);
    const totalDecoded = resources.reduce((s, r) => s + (r.decodedBodySize || 0), 0) + (nav?.decodedBodySize || 0);
    return {
      ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
      fcpMs: fcp ? Math.round(fcp.startTime) : null,
      resourceCount: resources.length,
      jsCount: jsRes.length,
      jsTransferBytes: jsRes.reduce((s, r) => s + (r.transferSize || 0), 0),
      jsDecodedBytes: jsRes.reduce((s, r) => s + (r.decodedBodySize || 0), 0),
      cssTransferBytes: cssRes.reduce((s, r) => s + (r.transferSize || 0), 0),
      totalTransferBytes: totalTransfer,
      totalDecodedBytes: totalDecoded,
    };
  });

  // Return context & page so subsequent tests can measure real cold & warm sessions
  console.log(
    `[${label}] First Load: Ready=${readyMs} ms | FCP=${perf.fcpMs ?? '–'} ms | DCL=${perf.domContentLoadedMs} ms | Load=${perf.loadEventMs} ms | ${perf.resourceCount} Req | Transfer=${formatBytes(perf.totalTransferBytes)} | Decoded=${formatBytes(perf.totalDecodedBytes)} | JS=${formatBytes(perf.jsDecodedBytes)} (${perf.jsCount} Dateien)`
  );
  return { context, page, readyMs, perf, initialRequestCount: requests.length };
}

async function goBackToCamera(page) {
  const backBtn = page.locator('.back-btn').filter({ hasText: 'Zurück' }).first();
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.click();
  } else {
    await page.getByRole('button', { name: /Neues Foto|Zurück/ }).first().click();
  }
  await page.getByRole('heading', { name: 'Wie viele BE sind das?' }).waitFor({ state: 'visible' });
}

async function runFoodUpload(page, fixtureFile) {
  await page.getByRole('radio', { name: 'Loses Essen' }).click();
  const wallStart = performance.now();
  await page.getByLabel('Foto aus Mediathek wählen').setInputFiles(path.join(FIXTURES_DIR, fixtureFile));
  await page.getByRole('heading', { name: 'Was ist das?' }).waitFor({ state: 'visible', timeout: 180_000 });
  const wallMs = Math.round(performance.now() - wallStart);
  const top3 = (await page.locator('.candidate-card .candidate-name').allTextContents()).map((s) => s.trim());
  const top3Scores = (await page.locator('.candidate-card').allTextContents()).map((s) => s.replace(/\s+/g, ' ').trim());
  const history = await readAppTelemetry(page);
  const latest = history[0] || null;
  await goBackToCamera(page);
  return { file: fixtureFile, wallMs, top3, top3Raw: top3Scores, benchmark: latest };
}

async function runAutoPrecheckUpload(page, fixtureFile, expectedHeadingRe) {
  await page.getByRole('radio', { name: 'Auto' }).click();
  const wallStart = performance.now();
  await page.getByLabel('Foto aus Mediathek wählen').setInputFiles(path.join(FIXTURES_DIR, fixtureFile));
  await page.getByRole('heading', { name: expectedHeadingRe }).waitFor({ state: 'visible', timeout: 150_000 });
  const wallMs = Math.round(performance.now() - wallStart);
  const history = await readAppTelemetry(page);
  const latest = history[0] || null;
  await goBackToCamera(page);
  return { file: fixtureFile, wallMs, benchmark: latest };
}

async function runOcrUpload(page, fixtureFile) {
  await page.getByRole('radio', { name: 'Etikett / Tabelle' }).click();
  const wallStart = performance.now();
  await page.getByLabel('Foto aus Mediathek wählen').setInputFiles(path.join(FIXTURES_DIR, fixtureFile));
  await page
    .getByRole('heading', { name: /Nährwerte erkannt|Tabelle nicht eindeutig/ })
    .waitFor({ state: 'visible', timeout: 150_000 });
  const wallMs = Math.round(performance.now() - wallStart);
  const heading = (
    await page.getByRole('heading', { name: /Nährwerte erkannt|Tabelle nicht eindeutig/ }).textContent()
  )?.trim();
  let khValue = null;
  try {
    khValue = await page.getByLabel('Kohlenhydrate pro 100 g').inputValue({ timeout: 2000 });
  } catch {
    khValue = null;
  }
  const history = await readAppTelemetry(page);
  const latest = history[0] || null;
  await goBackToCamera(page);
  return { file: fixtureFile, wallMs, heading, khValue, benchmark: latest };
}

async function runBrowserSuite(browserType, label, launchOptions) {
  console.log(`\n--- Browser-Benchmark: ${label} ---`);
  const browser = await browserType.launch(launchOptions);
  const version = browser.version();
  try {
    // 1. First load + FP32 Cold Vision + FP32 Warm Vision (all 4 food photos)
    const { context, page, readyMs, perf } = await measureFirstLoad(browser, label);

    const fp32Cold = await runFoodUpload(page, 'apple.jpg');
    console.log(
      `[${label}] FP32 Cold (apple.jpg): wall=${fp32Cold.wallMs} ms | total=${fp32Cold.benchmark?.totalMs} ms | download=${fp32Cold.benchmark?.modelDownloadMs ?? 0} ms | coldStart=${fp32Cold.benchmark?.coldStartMs ?? '–'} ms | prep=${fp32Cold.benchmark?.preprocessMs} ms | infer=${fp32Cold.benchmark?.inferenceMs} ms | Top-3: ${fp32Cold.top3.join(', ')}`
    );

    const fp32Warm = [];
    for (const file of ['banana.jpg', 'pretzel.jpg', 'chocolate.jpg']) {
      const res = await runFoodUpload(page, file);
      fp32Warm.push(res);
      console.log(
        `[${label}] FP32 Warm (${file}): wall=${res.wallMs} ms | total=${res.benchmark?.totalMs} ms | prep=${res.benchmark?.preprocessMs} ms | infer=${res.benchmark?.inferenceMs} ms | Top-3: ${res.top3.join(', ')}`
      );
    }

    // 2. OCR Cold (label-de.png) + OCR Warm (repeat label-de.png to isolate worker init vs recognize)
    const ocrCold = await runOcrUpload(page, 'label-de.png');
    console.log(
      `[${label}] OCR Cold (label-de.png): wall=${ocrCold.wallMs} ms | total=${ocrCold.benchmark?.totalMs} ms | infer=${ocrCold.benchmark?.inferenceMs} ms | heading="${ocrCold.heading}" | KH=${ocrCold.khValue}`
    );
    const ocrWarm = await runOcrUpload(page, 'label-de.png');
    console.log(
      `[${label}] OCR Warm (label-de.png): wall=${ocrWarm.wallMs} ms | total=${ocrWarm.benchmark?.totalMs} ms | infer=${ocrWarm.benchmark?.inferenceMs} ms | heading="${ocrWarm.heading}" | KH=${ocrWarm.khValue}`
    );

    // 3. Auto-Mode Precheck (barcode scan + canvas heuristic)
    const autoFood = await runAutoPrecheckUpload(page, 'apple.jpg', /Was ist das\?/);
    console.log(
      `[${label}] Auto Precheck+Vision (apple.jpg): wall=${autoFood.wallMs} ms | total=${autoFood.benchmark?.totalMs} ms | prep=${autoFood.benchmark?.preprocessMs} ms | infer=${autoFood.benchmark?.inferenceMs} ms | route=${autoFood.benchmark?.route} | notes="${autoFood.benchmark?.notes ?? ''}"`
    );
    const autoLabel = await runAutoPrecheckUpload(
      page,
      'label-de.png',
      /Nährwerte erkannt|Tabelle nicht eindeutig|Was ist das\?/
    );
    console.log(
      `[${label}] Auto Precheck+OCR (label-de.png): wall=${autoLabel.wallMs} ms | total=${autoLabel.benchmark?.totalMs} ms | prep=${autoLabel.benchmark?.preprocessMs} ms | infer=${autoLabel.benchmark?.inferenceMs} ms | route=${autoLabel.benchmark?.route} | notes="${autoLabel.benchmark?.notes ?? ''}"`
    );

    // 4. INT8 Cold (fresh reload, switch variant to int8) + INT8 Warm
    await page.evaluate(() => localStorage.setItem('be_vision_variant', 'int8'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Wie viele BE sind das?' }).waitFor({ state: 'visible' });

    const int8Cold = await runFoodUpload(page, 'apple.jpg');
    console.log(
      `[${label}] INT8 Cold (apple.jpg): wall=${int8Cold.wallMs} ms | total=${int8Cold.benchmark?.totalMs} ms | download=${int8Cold.benchmark?.modelDownloadMs ?? 0} ms | coldStart=${int8Cold.benchmark?.coldStartMs ?? '–'} ms | prep=${int8Cold.benchmark?.preprocessMs} ms | infer=${int8Cold.benchmark?.inferenceMs} ms | Top-3: ${int8Cold.top3.join(', ')}`
    );

    const int8Warm = [];
    for (const file of ['banana.jpg', 'pretzel.jpg', 'chocolate.jpg']) {
      const res = await runFoodUpload(page, file);
      int8Warm.push(res);
      console.log(
        `[${label}] INT8 Warm (${file}): wall=${res.wallMs} ms | total=${res.benchmark?.totalMs} ms | prep=${res.benchmark?.preprocessMs} ms | infer=${res.benchmark?.inferenceMs} ms | Top-3: ${res.top3.join(', ')}`
      );
    }

    // 5. FP32 Cached Reload (verify OPFS/Cache API hit latency)
    await page.evaluate(() => localStorage.setItem('be_vision_variant', 'fp32'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Wie viele BE sind das?' }).waitFor({ state: 'visible' });
    const fp32Cached = await runFoodUpload(page, 'apple.jpg');
    console.log(
      `[${label}] FP32 Cached Reload (apple.jpg): wall=${fp32Cached.wallMs} ms | total=${fp32Cached.benchmark?.totalMs} ms | download=${fp32Cached.benchmark?.modelDownloadMs ?? 0} ms | coldStart=${fp32Cached.benchmark?.coldStartMs ?? '–'} ms | infer=${fp32Cached.benchmark?.inferenceMs} ms | notes="${fp32Cached.benchmark?.notes ?? ''}"`
    );

    const cacheInfo = await readCacheInfo(page);
    await context.close();

    return {
      label,
      version,
      firstLoad: { readyMs, ...perf },
      fp32: { cold: fp32Cold, warm: fp32Warm, cachedReload: fp32Cached },
      int8: { cold: int8Cold, warm: int8Warm },
      ocr: { cold: ocrCold, warm: ocrWarm },
      auto: { food: autoFood, label: autoLabel },
      cacheInfo,
    };
  } finally {
    await browser.close();
  }
}

async function runBrowserBenchmarks(browserChoice) {
  console.log(`\n=== 3. BROWSER-BENCHMARK (PLAYWRIGHT vs. vite preview :${PREVIEW_PORT}) ===`);
  const server = await startPreviewServer();
  console.log(`Preview-Server bereit unter ${PREVIEW_URL}`);
  const results = {};
  try {
    if (browserChoice === 'all' || browserChoice === 'chrome' || browserChoice === 'chromium') {
      results.chrome = await runBrowserSuite(chromium, 'Chrome', {
        channel: 'chrome',
        headless: true,
      });
    }
    if (browserChoice === 'all' || browserChoice === 'webkit' || browserChoice === 'safari') {
      results.webkit = await runBrowserSuite(webkit, 'WebKit', {
        headless: true,
      });
    }
  } finally {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
  }
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = {
    generatedAt: new Date().toISOString(),
    system: {
      node: process.version,
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      totalMemGb: round2(os.totalmem() / 1024 ** 3),
    },
    build: null,
    nodeVision: null,
    browsers: null,
  };

  console.log(
    `[benchmark] System: ${report.system.platform} | ${report.system.cpuModel} (${report.system.cpus} cores) | ${report.system.totalMemGb} GB RAM | Node ${report.system.node}`
  );

  report.build = analyzeBuildAndBundles(opts.skipBuild);

  if (!opts.skipNode) {
    report.nodeVision = await runNodeVisionBenchmarks();
  }

  if (!opts.skipBrowser) {
    report.browsers = await runBrowserBenchmarks(opts.browser);
  }

  if (opts.jsonPath) {
    const outPath = path.resolve(rootDir, opts.jsonPath);
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\n[benchmark] JSON-Bericht gespeichert: ${outPath}`);
  } else {
    console.log('\n[benchmark] RAW_JSON_START');
    console.log(JSON.stringify(report));
    console.log('[benchmark] RAW_JSON_END');
  }
}

main().catch((err) => {
  console.error('[benchmark] FEHLER:', err);
  process.exit(1);
});
