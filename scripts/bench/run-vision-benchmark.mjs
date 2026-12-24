// Vision benchmark over .cache/vision-bench/manifest.json (run fetch-vision-benchmark.mjs
// first). Mirrors production exactly: MobileCLIP2-S0 FP32, input [1,3,256,256], raw RGB
// [0,1] with NO ImageNet mean/std (see src/lib/core/ml/vision.ts), center-crop to the
// smaller side then resize 256 (canvas drawImage in prod; PIL bilinear here, sips fallback).
// Writes .cache/vision-bench/results.json + report.md. Usage:
//   node scripts/bench/run-vision-benchmark.mjs [--decoder=pil|sips] [--force-model]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-node';

// Same pinned file as MODEL_SPEC in src/lib/core/ml/visionModel.ts.
const MODEL_URL = 'https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx/resolve/99ca0cde6c76c0c56fcfeace07eb3a340ba17fc0/vision_model.onnx';
const IMAGE_SIZE = 256;
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const benchDir = path.join(rootDir, '.cache', 'vision-bench');
const manifestPath = path.join(benchDir, 'manifest.json');
const modelPath = path.join(benchDir, 'mobileclip2-s0-vision-fp32.onnx');
const embeddingsPath = path.join(rootDir, 'static', 'models', 'food-embeddings.json');

const opts = (() => {
  const o = { decoder: process.env.VISION_BENCH_DECODER ?? null, forceModel: false };
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--decoder=')) o.decoder = arg.slice('--decoder='.length);
    else if (arg === '--force-model') o.forceModel = true;
    else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node scripts/bench/run-vision-benchmark.mjs [--decoder=pil|sips] [--force-model]');
      process.exit(0);
    }
  }
  if (o.decoder !== null && !['pil', 'sips'].includes(o.decoder)) { console.error(`[bench:vision] invalid --decoder "${o.decoder}" (pil|sips)`); process.exit(1); }
  return o;
})();

const round4 = (n) => Math.round(n * 10000) / 10000;
const pct = (hit, n) => (n ? Math.round((hit / n) * 1000) / 10 : null);
// Fixed rejection threshold under test: score >= 0.175 predicts "food".
// Reported for BOTH the Top-1 food cosine and the foodAnchor similarity —
// on the original 24-item set 0.175 separates Top-1 perfectly but sits well
// above the food foodSimilarity min (~0.13), so the two disagree by design.
const BENCH_THRESHOLD = 0.175;
// Sweep reported alongside the fixed gate so a better operating point is visible
// at a glance once the set grows to ~400 photos (production gate = Top-1 cosine,
// see MIN_FOOD_COSINE_SCORE in vision.ts; foodSimilarity is reported secondarily).
const THRESHOLD_SWEEP = [0.16, 0.175, 0.19, 0.20];

// --- model download (once, cached next to the other bench artifacts) ---
async function ensureModel() {
  if (!opts.forceModel && fs.existsSync(modelPath) && fs.statSync(modelPath).size > 1_000_000) {
    console.log(`[bench:vision] model cached: ${path.relative(rootDir, modelPath)} (${(fs.statSync(modelPath).size / 1e6).toFixed(1)} MB)`);
    return;
  }
  console.log(`[bench:vision] downloading ${MODEL_URL}`);
  const res = await fetch(MODEL_URL, { headers: { 'User-Agent': 'Broteinheiten-Vision-Bench/1.0' } });
  if (!res.ok || !res.body) throw new Error(`model download HTTP ${res.status}`);
  const tmp = `${modelPath}.tmp`;
  const ws = fs.createWriteStream(tmp);
  let loaded = 0; let lastPct = -1;
  for await (const chunk of res.body) {
    loaded += chunk.length;
    ws.write(chunk);
    const total = Number(res.headers.get('content-length') ?? 0);
    const p = total ? Math.floor((loaded / total) * 100) : -1;
    if ((p >= 0 && p % 10 === 0 && p !== lastPct) || (p < 0 && loaded % (10 * 1024 * 1024) < chunk.length)) {
      lastPct = p;
      console.log(`[bench:vision] model ${(loaded / 1e6).toFixed(1)} MB${total ? ` / ${(total / 1e6).toFixed(1)} MB (${p}%)` : ''}`);
    }
  }
  await new Promise((resolve, reject) => { ws.end(resolve); ws.on('error', reject); });
  if (loaded <= 1_000_000) throw new Error(`model download suspiciously small (${loaded} bytes)`);
  fs.renameSync(tmp, modelPath);
  console.log(`[bench:vision] model saved (${(loaded / 1e6).toFixed(1)} MB)`);
}

// --- image decode -> CHW Float32 [0,1], EXACTLY the vision.ts math ---
// vision.ts: min-dim center square crop, drawImage to 256x256, CHW with /255 per channel.
const PIL_CODE = [
  'import sys, array',
  'from PIL import Image, ImageOps',
  'im = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert("RGB")',
  'w, h = im.size',
  'm = min(w, h); l = (w - m) // 2; t = (h - m) // 2',
  'im = im.crop((l, t, l + m, t + m)).resize((256, 256), Image.BILINEAR)',
  'data = im.tobytes(); n = 256 * 256',
  'out = array.array("f", bytes(4 * n * 3))',
  'for i in range(n):',
  '    out[i] = data[3 * i] / 255.0',
  '    out[n + i] = data[3 * i + 1] / 255.0',
  '    out[2 * n + i] = data[3 * i + 2] / 255.0',
  'sys.stdout.buffer.write(out.tobytes())',
].join('\n');

function hasPil() {
  const r = spawnSync('python3', ['-c', 'import PIL'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

function decodeWithPil(imagePath) {
  const r = spawnSync('python3', ['-c', PIL_CODE, imagePath], { maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw new Error(`python3 spawn failed: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`python3/PIL decode failed: ${String(r.stderr ?? '').slice(0, 400)}`);
  const expected = 3 * IMAGE_SIZE * IMAGE_SIZE * 4;
  if (!r.stdout || r.stdout.length !== expected) throw new Error(`PIL output ${r.stdout?.length ?? 0} bytes, expected ${expected}`);
  const copy = r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length);
  return new Float32Array(copy);
}

// sips fallback (macOS, 0 installs): two-step center crop + resize to a 24/32-bit BMP,
// then a minimal uncompressed-BMP reader. Note: sips ignores EXIF orientation (PIL path
// applies it, matching browser createImageBitmap) — fallback only when PIL is unavailable.
let sipsCounter = 0;
function decodeWithSips(imagePath) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-bench-'));
  const cropPath = path.join(tmpDir, `crop-${sipsCounter}.jpg`);
  const bmpPath = path.join(tmpDir, `img-${sipsCounter++}.bmp`);
  const run = (args) => {
    const r = spawnSync('sips', args, { encoding: 'utf8' });
    if (r.error || r.status !== 0) throw new Error(`sips failed (${args.join(' ')}): ${String(r.stderr ?? r.error?.message ?? '').slice(0, 300)}`);
    return r.stdout ?? '';
  };
  try {
    const dims = run(['-g', 'pixelWidth', '-g', 'pixelHeight', imagePath]);
    const w = Number(dims.match(/pixelWidth:\s*(\d+)/)?.[1]);
    const h = Number(dims.match(/pixelHeight:\s*(\d+)/)?.[1]);
    if (!w || !h) throw new Error(`sips: could not read dimensions of ${imagePath}`);
    const m = Math.min(w, h);
    run(['-c', String(m), String(m), imagePath, '--out', cropPath]);
    run(['-s', 'format', 'bmp', '-z', '256', '256', cropPath, '--out', bmpPath]);
    const buf = fs.readFileSync(bmpPath);
    if (buf.toString('ascii', 0, 2) !== 'BM') throw new Error('sips BMP has no BM header');
    const dataOffset = buf.readUInt32LE(10);
    const width = buf.readInt32LE(18);
    const rawHeight = buf.readInt32LE(22);
    const bpp = buf.readUInt16LE(28);
    const compression = buf.readUInt32LE(30);
    if (width !== IMAGE_SIZE || Math.abs(rawHeight) !== IMAGE_SIZE) throw new Error(`BMP ${width}x${rawHeight}, expected 256x256`);
    if (![24, 32].includes(bpp) || compression !== 0) throw new Error(`unsupported BMP bpp=${bpp} compression=${compression}`);
    const topDown = rawHeight < 0;
    const bytesPerPx = bpp / 8;
    const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
    const chw = new Float32Array(3 * IMAGE_SIZE * IMAGE_SIZE);
    const ch = IMAGE_SIZE * IMAGE_SIZE;
    for (let y = 0; y < IMAGE_SIZE; y++) {
      const srcY = topDown ? y : IMAGE_SIZE - 1 - y;
      const rowOff = dataOffset + srcY * rowStride;
      for (let x = 0; x < IMAGE_SIZE; x++) {
        const p = rowOff + x * bytesPerPx; // BMP channel order BGR(A)
        const i = y * IMAGE_SIZE + x;
        chw[i] = (buf[p + 2] ?? 0) / 255;
        chw[ch + i] = (buf[p + 1] ?? 0) / 255;
        chw[2 * ch + i] = (buf[p] ?? 0) / 255;
      }
    }
    return chw;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// --- scoring, copied from vision.worker.ts (l2Normalize + dot + anchorScores) ---
function l2Normalize(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) { const v = vec[i] ?? 0; sumSq += v * v; }
  const norm = Math.sqrt(sumSq) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = (vec[i] ?? 0) / norm;
  return out;
}
function dot(a, b) {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) sum += (a[i] ?? 0) * (b[i] ?? 0);
  return sum;
}

function distribution(values) {
  if (!values.length) return { n: 0, min: null, max: null, median: null, p25: null, p75: null, values: [] };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const mid = Math.floor(sorted.length / 2);
  return {
    n: sorted.length, min: round4(sorted[0]), max: round4(sorted[sorted.length - 1]),
    median: round4(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2),
    p25: round4(at(0.25)), p75: round4(at(0.75)), values: sorted.map(round4),
  };
}
function accuracy(items) {
  const top1 = items.filter((i) => i.top1Hit).length;
  const top3 = items.filter((i) => i.top3Hit).length;
  return { n: items.length, top1Hits: top1, top3Hits: top3, top1Pct: pct(top1, items.length), top3Pct: pct(top3, items.length) };
}
const mdCell = (v) => String(v ?? '').replaceAll('|', '\\|');

async function main() {
  if (!fs.existsSync(manifestPath)) {
    console.error(`[bench:vision] No manifest at ${path.relative(rootDir, manifestPath)}.\nRun \`node scripts/bench/fetch-vision-benchmark.mjs\` first.`);
    process.exit(1);
  }
  const manifestRaw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const manifest = Array.isArray(manifestRaw) ? manifestRaw : manifestRaw.items;
  if (!Array.isArray(manifest) || !manifest.length) { console.error('[bench:vision] manifest has no items[]'); process.exit(1); }

  const decoder = opts.decoder ?? (hasPil() ? 'pil' : 'sips');
  const decode = decoder === 'pil' ? decodeWithPil : decodeWithSips;
  console.log(`[bench:vision] decoder=${decoder} (${decoder === 'pil' ? 'python3 PIL center-crop+bilinear' : 'macOS sips center-crop+BMP'} -> raw RGB [0,1] NCHW)`);

  await ensureModel();
  const embeddings = JSON.parse(fs.readFileSync(embeddingsPath, 'utf8'));
  const foodIds = Object.keys(embeddings.items ?? {});
  console.log(`[bench:vision] ${manifest.length} images, ${foodIds.length} food embeddings (dim ${embeddings.dimension})`);

  const session = await ort.InferenceSession.create(modelPath, { executionProviders: ['cpu'] });
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  console.log(`[bench:vision] session io: in=${inputName} out=${outputName}`);

  const items = [];
  for (const [idx, entry] of manifest.entries()) {
    const imagePath = path.isAbsolute(entry.localPath) ? entry.localPath : path.join(rootDir, entry.localPath);
    const base = { id: entry.id, bucket: entry.bucket, label: entry.label ?? null, expectedIds: entry.expectedIds ?? [], localPath: entry.localPath, sourceUrl: entry.sourceUrl ?? null };
    try {
      const prepStart = performance.now();
      const chw = decode(imagePath);
      const preprocessMs = Math.round(performance.now() - prepStart);
      const tensor = new ort.Tensor('float32', chw, [1, 3, IMAGE_SIZE, IMAGE_SIZE]);
      const inferStart = performance.now();
      let outputs = null;
      let embedding;
      try {
        outputs = await session.run({ [inputName]: tensor });
        embedding = l2Normalize(outputs[outputName].data);
      } finally {
        tensor.dispose?.();
        if (outputs) for (const t of Object.values(outputs)) t?.dispose?.();
      }
      const inferenceMs = Math.round(performance.now() - inferStart);
      const labelSimilarity = round4(dot(embedding, embeddings.labelAnchor));
      const foodSimilarity = round4(dot(embedding, embeddings.foodAnchor));
      const ranked = foodIds
        .map((foodId) => ({ foodId, similarity: round4(dot(embedding, embeddings.items[foodId])) }))
        .sort((a, b) => b.similarity - a.similarity);
      const expected = new Set(base.expectedIds);
      items.push({
        ...base, preprocessMs, inferenceMs, labelSimilarity, foodSimilarity,
        top1: ranked[0] ?? null, top3: ranked.slice(0, 3),
        top1Hit: expected.size > 0 && expected.has(ranked[0]?.foodId),
        top3Hit: expected.size > 0 && ranked.slice(0, 3).some((r) => expected.has(r.foodId)),
      });
      console.log(`[${idx + 1}/${manifest.length}] ${base.id} (${base.bucket}) top1=${ranked[0]?.foodId} ${ranked[0]?.similarity} foodSim=${foodSimilarity} ${base.expectedIds.length ? (items.at(-1).top3Hit ? 'HIT' : 'MISS') : 'non-food'}`);
    } catch (err) {
      items.push({ ...base, error: String(err?.message ?? err), top1: null, top3: [], top1Hit: false, top3Hit: false });
      console.error(`[${idx + 1}/${manifest.length}] ${base.id} ERROR: ${err?.message ?? err}`);
    }
  }
  await session.release?.();

  const foodItems = items.filter((i) => i.expectedIds.length > 0 && !i.error);
  // Non-food = no expected ids: the curated `non-food` bucket plus `non-food-bulk`.
  const nonFoodItems = items.filter((i) => i.expectedIds.length === 0 && !i.error);
  const byBucket = (b) => accuracy(foodItems.filter((i) => i.bucket === b));
  const summary = {
    overall: accuracy(foodItems),
    'de-everyday': byBucket('de-everyday'),
    'ru-east-europe': byBucket('ru-east-europe'),
    curated: accuracy(foodItems.filter((i) => ['de-everyday', 'ru-east-europe'].includes(i.bucket))),
    'food101-real': byBucket('food101-real'),
    nonFood: {
      n: nonFoodItems.length,
      curated: nonFoodItems.filter((i) => i.bucket === 'non-food').length,
      bulk: nonFoodItems.filter((i) => i.bucket === 'non-food-bulk').length,
    },
    errors: items.filter((i) => i.error).map((i) => i.id),
  };
  // Per-class accuracy: bulk items carry a manifest `label` (the Food-101 class,
  // so classes sharing expectedIds — e.g. the three `nudeln` pastas — stay separate);
  // curated items have no label and form singleton classes by id.
  const classOf = (i) => i.label ?? i.id;
  // Namespaced key: a curated item id can collide with a bulk label (curated id
  // `pizza` vs the food101 `pizza` class) and must not merge into that class.
  const classKey = (i) => (i.label ? `label:${i.label}` : `id:${i.id}`);
  const perClassMap = new Map();
  for (const i of foodItems) {
    const k = classKey(i);
    if (!perClassMap.has(k)) perClassMap.set(k, []);
    perClassMap.get(k).push(i);
  }
  const perClass = [...perClassMap.values()]
    .map((arr) => ({ label: classOf(arr[0]), bucket: arr[0].bucket, ...accuracy(arr) }))
    .sort((a, b) => (a.top3Pct ?? 100) - (b.top3Pct ?? 100) || a.label.localeCompare(b.label));
  // Weak = a real class (n>=4, i.e. bulk classes; curated singletons are in `misses`)
  // whose Top-3 accuracy falls below 70%.
  const weakClasses = perClass.filter((c) => c.n >= 4 && c.top3Pct !== null && c.top3Pct < 70);
  const distributions = {
    food: {
      top1Similarity: distribution(foodItems.map((i) => i.top1.similarity)),
      foodSimilarity: distribution(foodItems.map((i) => i.foodSimilarity)),
      labelSimilarity: distribution(foodItems.map((i) => i.labelSimilarity)),
    },
    nonFood: {
      top1Similarity: distribution(nonFoodItems.map((i) => i.top1.similarity)),
      foodSimilarity: distribution(nonFoodItems.map((i) => i.foodSimilarity)),
      labelSimilarity: distribution(nonFoodItems.map((i) => i.labelSimilarity)),
    },
  };
  const nfFoodMax = distributions.nonFood.foodSimilarity.max;
  const fFoodMin = distributions.food.foodSimilarity.min;
  const separable = nfFoodMax !== null && fFoodMin !== null && nfFoodMax < fFoodMin;
  const threshold = {
    nonFoodFoodSimilarityMax: nfFoodMax, foodFoodSimilarityMin: fFoodMin, separable,
    suggestedRange: separable ? [nfFoodMax, fFoodMin] : null,
    suggestedMidpoint: separable ? round4((nfFoodMax + fFoodMin) / 2) : null,
  };
  // Fixed-threshold (0.175) food/non-food rejection, per score: a non-food item
  // scoring >= threshold is a false positive (accepted as food); a real-food item
  // scoring < threshold is a false negative (rejected as non-food).
  const thresholdScore = (scoreOf, threshold = BENCH_THRESHOLD) => {
    const fp = nonFoodItems.filter((i) => scoreOf(i) >= threshold)
      .map((i) => ({ id: i.id, bucket: i.bucket, score: scoreOf(i), top1: i.top1?.foodId ?? null }));
    const fn = foodItems.filter((i) => scoreOf(i) < threshold)
      .map((i) => ({ id: i.id, bucket: i.bucket, score: scoreOf(i), top1: i.top1?.foodId ?? null, expectedIds: i.expectedIds }));
    const nfCorrect = nonFoodItems.length - fp.length;
    const fCorrect = foodItems.length - fn.length;
    return {
      threshold,
      nonFood: { n: nonFoodItems.length, rejected: nfCorrect, acceptedAsFood: fp.length,
        rejectionPct: pct(nfCorrect, nonFoodItems.length), falsePositivePct: pct(fp.length, nonFoodItems.length),
        falsePositives: fp },
      food: { n: foodItems.length, accepted: fCorrect, rejectedAsNonFood: fn.length,
        acceptancePct: pct(fCorrect, foodItems.length), falseNegativePct: pct(fn.length, foodItems.length),
        falseNegatives: fn },
    };
  };
  const scoreFns = {
    top1Cosine: (i) => i.top1?.similarity ?? -Infinity,
    foodSimilarity: (i) => i.foodSimilarity ?? -Infinity,
  };
  const thresholdReport = {
    top1Cosine: thresholdScore(scoreFns.top1Cosine),
    foodSimilarity: thresholdScore(scoreFns.foodSimilarity),
  };
  const thresholdSweep = THRESHOLD_SWEEP.map((t) => ({
    threshold: t,
    top1Cosine: thresholdScore(scoreFns.top1Cosine, t),
    foodSimilarity: thresholdScore(scoreFns.foodSimilarity, t),
  }));
  // Best sweep point per score by mean(non-food rejection %, food acceptance %).
  const sweepBest = (pick) => THRESHOLD_SWEEP
    .map((t) => {
      const r = pick(t);
      const balancePct = r.nonFood.rejectionPct !== null && r.food.acceptancePct !== null
        ? Math.round(((r.nonFood.rejectionPct + r.food.acceptancePct) / 2) * 10) / 10 : null;
      return { threshold: t, balancePct, nonFoodRejectionPct: r.nonFood.rejectionPct, foodAcceptancePct: r.food.acceptancePct };
    })
    .sort((a, b) => (b.balancePct ?? -1) - (a.balancePct ?? -1))[0] ?? null;
  const thresholdSweepBest = {
    top1Cosine: sweepBest((t) => thresholdSweep.find((s) => s.threshold === t).top1Cosine),
    foodSimilarity: sweepBest((t) => thresholdSweep.find((s) => s.threshold === t).foodSimilarity),
  };
  const misses = foodItems.filter((i) => !i.top3Hit).map((i) => ({
    id: i.id, bucket: i.bucket, expectedIds: i.expectedIds, top1: i.top1, top3: i.top3,
    top1Similarity: i.top1?.similarity ?? null, foodSimilarity: i.foodSimilarity, labelSimilarity: i.labelSimilarity,
  }));

  const results = {
    generatedAt: new Date().toISOString(), modelUrl: MODEL_URL, decoder,
    preprocess: 'center-crop min side -> 256x256 bilinear (PIL) / sips center-crop; raw RGB [0,1] NCHW, no ImageNet mean/std',
    counts: { total: items.length, food: foodItems.length, nonFood: nonFoodItems.length, errors: summary.errors.length },
    summary, distributions, threshold, thresholdReport, thresholdSweep, thresholdSweepBest,
    perClass, weakClasses, misses, items,
  };
  fs.writeFileSync(path.join(benchDir, 'results.json'), JSON.stringify(results, null, 2) + '\n');

  const fmtAcc = (a) => (a.n ? `${a.top1Hits}/${a.n} (${a.top1Pct}%)` : '–');
  const fmtAcc3 = (a) => (a.n ? `${a.top3Hits}/${a.n} (${a.top3Pct}%)` : '–');
  const distRow = (label, d) => `| ${label} | ${d.n} | ${d.min ?? '–'} | ${d.p25 ?? '–'} | ${d.median ?? '–'} | ${d.p75 ?? '–'} | ${d.max ?? '–'} |`;
  const lines = [
    '# Vision benchmark — MobileCLIP2-S0 FP32 (production parity)',
    '',
    `Generated: ${results.generatedAt} · decoder: \`${decoder}\` · model: <${MODEL_URL}>`,
    `Images: ${items.length} (${foodItems.length} food, ${nonFoodItems.length} non-food) · foods in embeddings: ${foodIds.length}`,
    'Preprocess: center-crop (min side) → 256×256, raw RGB [0, 1] NCHW, no ImageNet mean/std (`vision.ts`).',
    '',
    '## Accuracy (food items only)',
    '',
    '| bucket | Top-1 | Top-3 |',
    '|---|---|---|',
    `| overall (food) | ${fmtAcc(summary.overall)} | ${fmtAcc3(summary.overall)} |`,
    `| de-everyday | ${fmtAcc(summary['de-everyday'])} | ${fmtAcc3(summary['de-everyday'])} |`,
    `| ru-east-europe | ${fmtAcc(summary['ru-east-europe'])} | ${fmtAcc3(summary['ru-east-europe'])} |`,
    `| curated de+ru combined | ${fmtAcc(summary.curated)} | ${fmtAcc3(summary.curated)} |`,
    `| food101-real | ${fmtAcc(summary['food101-real'])} | ${fmtAcc3(summary['food101-real'])} |`,
    '',
    `Non-food images: ${summary.nonFood.n} (${summary.nonFood.curated} curated \`non-food\` + ${summary.nonFood.bulk} \`non-food-bulk\`).`,
    '',
    '## Score distributions (real food vs. non-food)',
    '',
    '| group / score | n | min | p25 | median | p75 | max |',
    '|---|---|---|---|---|---|---|',
    distRow('food Top-1 cosine', distributions.food.top1Similarity),
    distRow('non-food Top-1 cosine', distributions.nonFood.top1Similarity),
    distRow('food foodSimilarity', distributions.food.foodSimilarity),
    distRow('non-food foodSimilarity', distributions.nonFood.foodSimilarity),
    distRow('food labelSimilarity', distributions.food.labelSimilarity),
    distRow('non-food labelSimilarity', distributions.nonFood.labelSimilarity),
    '',
    '## Non-food rejection threshold (foodSimilarity)',
    '',
    separable
      ? `Fully separable on this set: non-food max = **${nfFoodMax}** < food min = **${fFoodMin}**. Any threshold in (${nfFoodMax}, ${fFoodMin}] rejects all non-food here; midpoint = **${threshold.suggestedMidpoint}**.`
      : `NOT separable on this set: non-food max = **${nfFoodMax}**, food min = **${fFoodMin}** (distributions overlap). No foodSimilarity threshold separates both perfectly — see values in results.json.`,
    '',
    `## Non-food rejection at fixed threshold ${BENCH_THRESHOLD} (score ≥ ${BENCH_THRESHOLD} ⇒ predicted food)`,
    '',
    '| score | non-food rejected (correct) | non-food false positives | food accepted (correct) | food false negatives |',
    '|---|---|---|---|---|',
    `| Top-1 cosine | ${thresholdReport.top1Cosine.nonFood.rejected}/${thresholdReport.top1Cosine.nonFood.n} (${thresholdReport.top1Cosine.nonFood.rejectionPct}%) | ${thresholdReport.top1Cosine.nonFood.acceptedAsFood}/${thresholdReport.top1Cosine.nonFood.n} (${thresholdReport.top1Cosine.nonFood.falsePositivePct}%) | ${thresholdReport.top1Cosine.food.accepted}/${thresholdReport.top1Cosine.food.n} (${thresholdReport.top1Cosine.food.acceptancePct}%) | ${thresholdReport.top1Cosine.food.rejectedAsNonFood}/${thresholdReport.top1Cosine.food.n} (${thresholdReport.top1Cosine.food.falseNegativePct}%) |`,
    `| foodSimilarity | ${thresholdReport.foodSimilarity.nonFood.rejected}/${thresholdReport.foodSimilarity.nonFood.n} (${thresholdReport.foodSimilarity.nonFood.rejectionPct}%) | ${thresholdReport.foodSimilarity.nonFood.acceptedAsFood}/${thresholdReport.foodSimilarity.nonFood.n} (${thresholdReport.foodSimilarity.nonFood.falsePositivePct}%) | ${thresholdReport.foodSimilarity.food.accepted}/${thresholdReport.foodSimilarity.food.n} (${thresholdReport.foodSimilarity.food.acceptancePct}%) | ${thresholdReport.foodSimilarity.food.rejectedAsNonFood}/${thresholdReport.foodSimilarity.food.n} (${thresholdReport.foodSimilarity.food.falseNegativePct}%) |`,
    '',
    `Top-1 cosine FP: ${thresholdReport.top1Cosine.nonFood.falsePositives.map((x) => `${x.id} (${x.score})`).join(', ') || '_none_'}. FN: ${thresholdReport.top1Cosine.food.falseNegatives.map((x) => `${x.id} (${x.score})`).join(', ') || '_none_'}.`,
    `foodSimilarity FP: ${thresholdReport.foodSimilarity.nonFood.falsePositives.map((x) => `${x.id} (${x.score})`).join(', ') || '_none_'}. FN: ${thresholdReport.foodSimilarity.food.falseNegatives.map((x) => `${x.id} (${x.score})`).join(', ') || '_none_'}.`,
    '',
    '## Threshold sweep (score ≥ threshold ⇒ predicted food)',
    '',
    '| threshold | score | non-food rejected | food accepted | FP | FN |',
    '|---|---|---|---|---|---|',
    ...thresholdSweep.flatMap((s) => ['top1Cosine', 'foodSimilarity'].map((k) => {
      const r = s[k];
      return `| ${s.threshold} | ${k} | ${r.nonFood.rejected}/${r.nonFood.n} (${r.nonFood.rejectionPct}%) | ${r.food.accepted}/${r.food.n} (${r.food.acceptancePct}%) | ${r.nonFood.acceptedAsFood} | ${r.food.rejectedAsNonFood} |`;
    })),
    '',
    `Best sweep balance (mean of non-food rejection % and food acceptance %): Top-1 cosine threshold **${thresholdSweepBest.top1Cosine?.threshold}** (${thresholdSweepBest.top1Cosine?.balancePct}%), foodSimilarity threshold **${thresholdSweepBest.foodSimilarity?.threshold}** (${thresholdSweepBest.foodSimilarity?.balancePct}%). Production gate is Top-1 cosine ≥ ${BENCH_THRESHOLD}.`,
    '',
    '## Weak classes (n ≥ 4 and Top-3 < 70%)',
    '',
  ];
  if (weakClasses.length) {
    lines.push('| class | bucket | n | Top-1 | Top-3 |', '|---|---|---|---|---|');
    for (const c of weakClasses) lines.push(`| ${mdCell(c.label)} | ${c.bucket} | ${c.n} | ${c.top1Hits}/${c.n} (${c.top1Pct}%) | ${c.top3Hits}/${c.n} (${c.top3Pct}%) |`);
  } else {
    lines.push('_none — every class with n ≥ 4 reaches at least 70% Top-3._');
  }
  lines.push(
    '',
    '## Per-class accuracy (n ≥ 4, worst Top-3 first)',
    '',
  );
  const bigClasses = perClass.filter((c) => c.n >= 4);
  if (bigClasses.length) {
    lines.push('| class | bucket | n | Top-1 | Top-3 |', '|---|---|---|---|---|');
    for (const c of bigClasses) lines.push(`| ${mdCell(c.label)} | ${c.bucket} | ${c.n} | ${c.top1Hits}/${c.n} (${c.top1Pct}%) | ${c.top3Hits}/${c.n} (${c.top3Pct}%) |`);
  } else {
    lines.push('_none (no class with n ≥ 4 in this manifest)._');
  }
  lines.push(
    '',
    '## Misses (expected food not in Top-3)',
    '',
    misses.length ? '| id | bucket | expected | Top-1 (score) | Top-2 | Top-3 | foodSim |' : '_none_',
  );
  if (misses.length) lines.push('|---|---|---|---|---|---|---|');
  for (const m of misses) {
    const t = (i) => (m.top3[i] ? `${m.top3[i].foodId} (${m.top3[i].similarity})` : '–');
    lines.push(`| ${mdCell(m.id)} | ${m.bucket} | ${m.expectedIds.join(', ')} | ${t(0)} | ${t(1)} | ${t(2)} | ${m.foodSimilarity} |`);
  }
  lines.push('', '## All items', '', '| id | bucket | expected | Top-1 | sim | foodSim | labelSim | Top-1 hit | Top-3 hit |', '|---|---|---|---|---|---|---|---|---|');
  for (const i of items) {
    lines.push(i.error
      ? `| ${mdCell(i.id)} | ${i.bucket} | ${i.expectedIds.join(', ')} | ERROR: ${mdCell(i.error)} | – | – | – | – | – |`
      : `| ${mdCell(i.id)} | ${i.bucket} | ${i.expectedIds.join(', ') || '— (non-food)'} | ${i.top1?.foodId ?? '–'} | ${i.top1?.similarity ?? '–'} | ${i.foodSimilarity} | ${i.labelSimilarity} | ${i.expectedIds.length ? String(i.top1Hit) : '–'} | ${i.expectedIds.length ? String(i.top3Hit) : '–'} |`);
  }
  if (summary.errors.length) lines.push('', `Errors: ${summary.errors.join(', ')}`);
  lines.push('');
  fs.writeFileSync(path.join(benchDir, 'report.md'), lines.join('\n'));

  console.log(`\n[bench:vision] Top-1 ${fmtAcc(summary.overall)} · Top-3 ${fmtAcc3(summary.overall)} (food n=${summary.overall.n})`);
  console.log(`[bench:vision] de-everyday Top-1 ${fmtAcc(summary['de-everyday'])} Top-3 ${fmtAcc3(summary['de-everyday'])} | ru-east-europe Top-1 ${fmtAcc(summary['ru-east-europe'])} Top-3 ${fmtAcc3(summary['ru-east-europe'])} | curated de+ru Top-1 ${fmtAcc(summary.curated)} Top-3 ${fmtAcc3(summary.curated)}`);
  console.log(`[bench:vision] food101-real Top-1 ${fmtAcc(summary['food101-real'])} Top-3 ${fmtAcc3(summary['food101-real'])} | non-food n=${summary.nonFood.n} (${summary.nonFood.curated} curated + ${summary.nonFood.bulk} bulk)`);
  console.log(`[bench:vision] weak classes (n>=4, Top-3<70%): ${weakClasses.map((c) => `${c.label} ${c.top3Hits}/${c.n} (${c.top3Pct}%)`).join('; ') || 'none'}`);
  console.log(`[bench:vision] food Top-1 cosine: min=${distributions.food.top1Similarity.min} median=${distributions.food.top1Similarity.median} max=${distributions.food.top1Similarity.max}`);
  console.log(`[bench:vision] non-food Top-1 cosine: min=${distributions.nonFood.top1Similarity.min} median=${distributions.nonFood.top1Similarity.median} max=${distributions.nonFood.top1Similarity.max}`);
  console.log(`[bench:vision] food foodSimilarity: min=${distributions.food.foodSimilarity.min} median=${distributions.food.foodSimilarity.median} max=${distributions.food.foodSimilarity.max}`);
  console.log(`[bench:vision] non-food foodSimilarity: min=${distributions.nonFood.foodSimilarity.min} median=${distributions.nonFood.foodSimilarity.median} max=${distributions.nonFood.foodSimilarity.max}`);
  console.log(`[bench:vision] threshold: ${separable ? `separable in (${nfFoodMax}, ${fFoodMin}], midpoint ${threshold.suggestedMidpoint}` : `NOT separable (non-food max ${nfFoodMax} vs food min ${fFoodMin})`}`);
  for (const [label, r] of Object.entries(thresholdReport)) {
    console.log(`[bench:vision] @${BENCH_THRESHOLD} ${label}: non-food FP ${r.nonFood.acceptedAsFood}/${r.nonFood.n} (${r.nonFood.falsePositivePct}%) [${r.nonFood.falsePositives.map((x) => `${x.id}=${x.score}`).join(', ') || 'none'}] · food FN ${r.food.rejectedAsNonFood}/${r.food.n} (${r.food.falseNegativePct}%) [${r.food.falseNegatives.map((x) => `${x.id}=${x.score}`).join(', ') || 'none'}]`);
  }
  console.log('[bench:vision] threshold sweep @0.16/0.175/0.19/0.20 (non-food rej · food acc):');
  for (const s of thresholdSweep) {
    for (const k of ['top1Cosine', 'foodSimilarity']) {
      const r = s[k];
      console.log(`[bench:vision]   @${s.threshold} ${k}: non-food rejected ${r.nonFood.rejected}/${r.nonFood.n} (${r.nonFood.rejectionPct}%) FP=${r.nonFood.acceptedAsFood} · food accepted ${r.food.accepted}/${r.food.n} (${r.food.acceptancePct}%) FN=${r.food.rejectedAsNonFood}`);
    }
  }
  console.log(`[bench:vision] sweep best balance: top1Cosine @${thresholdSweepBest.top1Cosine?.threshold} (${thresholdSweepBest.top1Cosine?.balancePct}%) · foodSimilarity @${thresholdSweepBest.foodSimilarity?.threshold} (${thresholdSweepBest.foodSimilarity?.balancePct}%)`);
  console.log(`[bench:vision] misses (${misses.length}): ${misses.map((m) => `${m.id} -> ${m.top1?.foodId} (${m.top1?.similarity})`).join('; ') || 'none'}`);
  if (summary.errors.length) console.log(`[bench:vision] errors: ${summary.errors.join(', ')}`);
  console.log(`[bench:vision] wrote ${path.relative(rootDir, path.join(benchDir, 'results.json'))} + report.md`);
  if (summary.errors.length) process.exitCode = 1;
}

main().catch((err) => { console.error(`[bench:vision] FATAL: ${err.stack ?? err}`); process.exit(1); });
