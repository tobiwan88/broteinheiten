// Fetch German packaging photos + ground truth from Open Food Facts (API v2) into
// .cache/off-bench/ for the OCR benchmark. Image URLs are built directly from
// p.images.{nutrition,ingredients}_de.rev in /api/v2/search (one batch request per
// 100 products — no per-product /api/v2/product/ calls, so no 429 rate limits).
// Usage: node scripts/bench/fetch-off-labels.mjs [--scale=10] [--solid=N --drink=N --ingredients=N]
//        [--limit=N] [--force] [--set=holdout]   (defaults: 14 solid / 5 drink / 5 ingredients = 24;
//        --scale=10 => 140 / 40 / 20 = 200). --set=NAME writes to .cache/off-bench-NAME/ and leaves out
//        every product of the other sets, for labels the parser was not tuned on.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const UA = process.env.OFF_USER_AGENT ?? 'Broteinheiten-OCR-Benchmark/0.2 (+https://github.com/tobiwan88/broteinheiten)';
const SEARCH_URL = 'https://de.openfoodfacts.org/api/v2/search';
const TIMEOUT_MS = 15_000;
const MIN_BYTES = 15 * 1024;
const PAGE_SIZE = 100, MAX_PAGES = 30;
const DOWNLOAD_CONCURRENCY = 6;
const FIELDS = 'code,product_name,product_name_de,brands,nutriments,nutrition_data_per,images,categories_tags,countries_tags';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const setName = process.argv.find((arg) => /^--set=[a-z0-9-]+$/.test(arg))?.slice('--set='.length);
const BENCH_DIR = setName ? `.cache/off-bench-${setName}` : '.cache/off-bench';
const IMG_DIR = path.join(rootDir, BENCH_DIR, 'images');
const MANIFEST_PATH = path.join(rootDir, BENCH_DIR, 'manifest.json');

const opts = (() => {
  const o = { force: false, scale: null, limit: null, solid: null, drink: null, ingredients: null };
  const positive = (arg, name) => {
    const raw = arg.slice(arg.indexOf('=') + 1);
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) {
      console.error(`Invalid ${name} value: ${raw} (expected a positive integer, e.g. ${name}=10)`);
      process.exit(1);
    }
    return n;
  };
  for (const arg of process.argv.slice(2)) {
    if (arg === '--force') o.force = true;
    else if (arg.startsWith('--scale=')) o.scale = positive(arg, '--scale');
    else if (arg.startsWith('--solid=')) o.solid = positive(arg, '--solid');
    else if (arg.startsWith('--drink=')) o.drink = positive(arg, '--drink');
    else if (arg.startsWith('--ingredients=')) o.ingredients = positive(arg, '--ingredients');
    else if (arg.startsWith('--limit=')) o.limit = positive(arg, '--limit');
    else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node scripts/bench/fetch-off-labels.mjs [--scale=10] [--solid=N --drink=N --ingredients=N] [--limit=N] [--force] [--set=NAME]');
      console.log('Defaults: solid=14 drink=5 ingredients=5 (24). --scale=N multiplies the defaults (10 => 140/40/20 = 200).');
      process.exit(0);
    }
  }
  return o;
})();
// Targets: defaults 14/5/5; --scale=N => 14N solid / 4N drink / 2N ingredients (10 => 140/40/20 = 200).
// --solid/--drink/--ingredients override per bucket (--limit sets all three).
const targets = { solid: 14, drink: 5, ingredients: 5 };
if (opts.scale) { targets.solid = 14 * opts.scale; targets.drink = 4 * opts.scale; targets.ingredients = 2 * opts.scale; }
if (opts.limit) for (const k of Object.keys(targets)) targets[k] = opts.limit;
if (opts.solid) targets.solid = opts.solid;
if (opts.drink) targets.drink = opts.drink;
if (opts.ingredients) targets.ingredients = opts.ingredients;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const tags = (p, k) => (Array.isArray(p[k]) ? p[k] : []);
const isDe = (p) => tags(p, 'countries_tags').includes('en:germany');
const isBeverage = (p) => tags(p, 'categories_tags').includes('en:beverages');
const carbs = (p) => num(p.nutriments?.carbohydrates_100g);
const inRange = (v, lo, hi) => v !== null && v >= lo && v <= hi;

async function fetchOk(url, accept, attempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (err) {
      lastErr = err;
      await sleep(1000 * attempt);
    }
  }
  throw lastErr;
}

// /api/v2/search intermittently returns an HTML bot-wall (HTTP 503 / non-JSON) — retry with backoff.
async function fetchJson(url) {
  let lastErr;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const text = await (await fetchOk(url, 'application/json', 1)).text();
      if (!text.trimStart().startsWith('{')) throw new Error(`Non-JSON response for ${url}`);
      return JSON.parse(text);
    } catch (err) {
      lastErr = err;
      await sleep(1000 * attempt);
    }
  }
  throw lastErr;
}

function imageExt(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => buf[i] === b)) return '.png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}
function cachedFile(id) {
  for (const ext of ['.jpg', '.png', '.webp']) {
    const file = path.join(IMG_DIR, id + ext);
    if (fs.existsSync(file) && fs.statSync(file).size >= MIN_BYTES) return { file, ext };
  }
  return null;
}
async function downloadImage(url, id) {
  if (!opts.force) {
    const hit = cachedFile(id);
    if (hit) return hit;
  }
  const buf = Buffer.from(await (await fetchOk(url, 'image/jpeg,image/png,image/webp')).arrayBuffer());
  const ext = buf.length >= MIN_BYTES ? imageExt(buf) : null; // JPEG/PNG/WebP only, by magic bytes
  if (!ext) return null;
  const file = path.join(IMG_DIR, id + ext);
  fs.writeFileSync(file, buf);
  return { file, ext };
}

// OFF image CDN path: 13-digit codes split as 3/3/3/rest; shorter codes (<=8 digits) used as-is.
const formatOffCodePath = (code) => String(code).replace(/^(\d{3})(\d{3})(\d{3})(\d+)$/, '$1/$2/$3/$4');
const offImageUrl = (code, kind, rev) => `https://images.openfoodfacts.org/images/products/${formatOffCodePath(code)}/${kind}.${rev}.full.jpg`;
const deImageUrl = (p, kind) => {
  const rev = p.images?.[`${kind}_de`]?.rev;
  if (rev == null || rev === '') return null;
  return offImageUrl(String(p.code), `${kind}_de`, rev);
};

const solidPre = (p) => isDe(p) && p.nutrition_data_per !== '100ml' && !isBeverage(p) && inRange(carbs(p), 1, 95);
const drinkPre = (p) => isDe(p) && isBeverage(p) && inRange(carbs(p), 0, 25);
const BUCKETS = [
  { bucket: 'de-solid', target: targets.solid, type: 'nutrition', isLiquid: false, params: {}, pre: solidPre,
    ok: (p) => solidPre(p) && Boolean(deImageUrl(p, 'nutrition')), imageUrl: (p) => deImageUrl(p, 'nutrition') },
  { bucket: 'de-drink', target: targets.drink, type: 'nutrition', isLiquid: true, params: { categories_tags_en: 'beverages' },
    pre: drinkPre, ok: (p) => drinkPre(p) && Boolean(deImageUrl(p, 'nutrition')), imageUrl: (p) => deImageUrl(p, 'nutrition') },
  { bucket: 'de-ingredients-only', target: targets.ingredients, type: 'ingredients', params: {}, pre: isDe,
    isLiquid: (p) => p.nutrition_data_per === '100ml' || isBeverage(p),
    ok: (p) => {
      if (!isDe(p)) return false;
      const ing = p.images?.ingredients_de;
      const nut = p.images?.nutrition_de;
      if (ing?.rev == null || ing?.rev === '') return false;
      // Never grab a combined nutrition+ingredients photo: distinct uploads only (when both imgids exist).
      if (nut?.rev != null && ing.imgid != null && nut.imgid != null && String(ing.imgid) === String(nut.imgid)) return false;
      return true;
    },
    imageUrl: (p) => deImageUrl(p, 'ingredients') },
];

function searchUrl(def, page) {
  const url = new URL(SEARCH_URL);
  url.searchParams.set('countries_tags_en', 'germany');
  for (const [k, v] of Object.entries(def.params)) url.searchParams.set(k, v);
  url.searchParams.set('page_size', String(PAGE_SIZE));
  url.searchParams.set('page', String(page));
  url.searchParams.set('fields', FIELDS);
  return url.toString();
}

// Download a batch of candidate jobs with DOWNLOAD_CONCURRENCY parallel downloads.
async function downloadBatch(def, jobs, items, seenCodes) {
  const count = () => items.filter((i) => i.bucket === def.bucket).length;
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      if (count() >= def.target) return;
      let saved;
      try {
        saved = await downloadImage(job.imageUrl, job.id);
      } catch (err) {
        console.warn(`  skip ${job.code}: image download failed (${err.message})`);
        continue;
      }
      if (!saved) {
        console.warn(`  skip ${job.code}: image too small or not JPEG/PNG/WebP (${job.imageUrl})`);
        continue;
      }
      if (count() >= def.target || seenCodes.has(job.code)) continue;
      seenCodes.add(job.code);
      const name = (job.product.product_name_de || job.product.product_name || job.product.brands || job.code).trim();
      items.push({
        id: job.id, code: job.code, productName: name, bucket: def.bucket, type: def.type,
        isLiquid: typeof def.isLiquid === 'function' ? def.isLiquid(job.product) : def.isLiquid,
        groundTruth: { carbohydrates100g: carbs(job.product), sugars100g: num(job.product.nutriments?.sugars_100g) },
        imageUrl: job.imageUrl, localPath: `${BENCH_DIR}/images/${job.id}${saved.ext}`,
      });
      console.log(`  + ${job.id} (${fs.statSync(saved.file).size} B) ${name}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, jobs.length) }, worker));
}

async function collectBucket(def, items, seenCodes) {
  const count = () => items.filter((i) => i.bucket === def.bucket).length;
  const attempted = new Set();
  console.log(`[${def.bucket}] target ${def.target}, have ${count()}`);
  for (let page = 1; page <= MAX_PAGES && count() < def.target; page++) {
    const products = (await fetchJson(searchUrl(def, page))).products ?? [];
    if (!products.length) break;
    const jobs = [];
    for (const cand of products) {
      const code = String(cand.code ?? '').trim();
      if (!code || seenCodes.has(code) || attempted.has(code) || !def.pre(cand) || !def.ok(cand)) continue;
      attempted.add(code);
      jobs.push({ product: cand, code, id: `${code}-${def.type}`, imageUrl: def.imageUrl(cand) });
    }
    if (!jobs.length) { await sleep(500); continue; }
    // Bound this page's downloads to what is still needed (+ slack for too-small/failed images);
    // remaining candidates are compensated from later pages.
    const remaining = def.target - count();
    const batch = jobs.slice(0, remaining + Math.ceil(remaining * 0.35) + 4);
    await downloadBatch(def, batch, items, seenCodes);
    await sleep(500);
  }
  console.log(`[${def.bucket}] done: ${count()}/${def.target}`);
}
fs.mkdirSync(IMG_DIR, { recursive: true });
let items = [];
let fetchedAt = new Date().toISOString();
if (!opts.force && fs.existsSync(MANIFEST_PATH)) {
  try {
    const prev = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    fetchedAt = prev.fetchedAt ?? fetchedAt;
    items = (prev.items ?? []).filter((i) => i.localPath && fs.existsSync(path.join(rootDir, i.localPath)));
  } catch { items = []; }
}
// Prune cached items beyond current targets (e.g. re-running with a smaller scale after a larger fetch).
{
  const kept = [];
  const counts = {};
  for (const i of items) {
    const target = BUCKETS.find((b) => b.bucket === i.bucket)?.target ?? Infinity;
    counts[i.bucket] = (counts[i.bucket] ?? 0) + 1;
    if (counts[i.bucket] <= target) kept.push(i);
  }
  items = kept;
}
const seenCodes = new Set(items.map((i) => String(i.code)));
for (const dir of fs.readdirSync(path.join(rootDir, '.cache'))) {
  const manifest = path.join(rootDir, '.cache', dir, 'manifest.json');
  if (!/^off-bench(?:-|$)/.test(dir) || manifest === MANIFEST_PATH || !fs.existsSync(manifest)) continue;
  for (const item of JSON.parse(fs.readFileSync(manifest, 'utf8')).items ?? []) seenCodes.add(String(item.code));
}
try {
  for (const def of BUCKETS) await collectBucket(def, items, seenCodes);
} catch (error) {
  // Open Food Facts limits searches: keep what is there, the next run continues
  console.error(`Stopped early: ${error.message}`);
}

fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ fetchedAt, items }, null, 2) + '\n');
for (const def of BUCKETS) {
  const n = items.filter((i) => i.bucket === def.bucket).length;
  console.log(`${def.bucket}: ${n}/${def.target}`);
  if (n < def.target) process.exitCode = 1;
}
console.log(`Wrote ${items.length} items to ${MANIFEST_PATH}`);
