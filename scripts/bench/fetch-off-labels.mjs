// Fetch German packaging photos + ground truth from Open Food Facts (API v2) into
// .cache/off-bench/ for the OCR benchmark. Usage: node scripts/bench/fetch-off-labels.mjs
// [--limit=N per bucket] [--force]. Note: /api/v2/search drops image_*_url fields,
// so search candidates are enriched via /api/v2/product/<code>.json before download.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const UA = 'Broteinheiten-OCR-Benchmark/0.2 (+https://github.com/tobiwan88/broteinheiten)';
const SEARCH_URL = 'https://de.openfoodfacts.org/api/v2/search';
const PRODUCT_URL = (code) => `https://de.openfoodfacts.org/api/v2/product/${code}.json`;
const TIMEOUT_MS = 15_000;
const MIN_BYTES = 15 * 1024;
const PAGE_SIZE = 100, MAX_PAGES = 20;
const FIELDS = 'code,product_name,product_name_de,brands,nutriments,nutrition_data_per,image_nutrition_url,image_ingredients_url,selected_images,countries_tags,categories_tags';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IMG_DIR = path.join(rootDir, '.cache/off-bench/images');
const MANIFEST_PATH = path.join(rootDir, '.cache/off-bench/manifest.json');

const opts = (() => {
  const o = { limit: null, force: false };
  for (const arg of process.argv.slice(2)) {
    if (arg === '--force') o.force = true;
    else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice(8));
      if (Number.isInteger(n) && n > 0) o.limit = n;
    } else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node scripts/bench/fetch-off-labels.mjs [--limit=N] [--force]');
      process.exit(0);
    }
  }
  return o;
})();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const tags = (p, k) => (Array.isArray(p[k]) ? p[k] : []);
const isDe = (p) => tags(p, 'countries_tags').includes('en:germany');
const isBeverage = (p) => tags(p, 'categories_tags').includes('en:beverages');
const carbs = (p) => num(p.nutriments?.carbohydrates_100g);
const inRange = (v, lo, hi) => v !== null && v >= lo && v <= hi;
async function fetchOk(url, accept) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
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

// /api/v2/search intermittently returns an HTML bot-wall instead of JSON.
async function fetchJson(url) {
  const text = await (await fetchOk(url, 'application/json')).text();
  if (!text.trimStart().startsWith('{')) throw new Error(`Non-JSON response for ${url}`);
  return JSON.parse(text);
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
const deImageUrl = (p, kind) => {
  const url = p.selected_images?.[kind]?.display?.de;
  if (typeof url !== 'string' || !url) return null;
  return url.replace(/\.400\.jpg$/, '.full.jpg');
};
const solidPre = (p) => isDe(p) && p.nutrition_data_per !== '100ml' && !isBeverage(p) && inRange(carbs(p), 1, 95);
const drinkPre = (p) => isDe(p) && isBeverage(p) && inRange(carbs(p), 0, 25);
const BUCKETS = [
  { bucket: 'de-solid', target: 14, type: 'nutrition', isLiquid: false, params: {}, pre: solidPre,
    ok: (p) => solidPre(p) && Boolean(deImageUrl(p, 'nutrition')), imageUrl: (p) => deImageUrl(p, 'nutrition') },
  { bucket: 'de-drink', target: 5, type: 'nutrition', isLiquid: true, params: { categories_tags_en: 'beverages' },
    pre: drinkPre, ok: (p) => drinkPre(p) && Boolean(deImageUrl(p, 'nutrition')), imageUrl: (p) => deImageUrl(p, 'nutrition') },
  { bucket: 'de-ingredients-only', target: 5, type: 'ingredients', params: {}, pre: isDe,
    isLiquid: (p) => p.nutrition_data_per === '100ml' || isBeverage(p),
    ok: (p) => isDe(p) && Boolean(deImageUrl(p, 'ingredients')) && deImageUrl(p, 'ingredients') !== deImageUrl(p, 'nutrition'),
    imageUrl: (p) => deImageUrl(p, 'ingredients') },
];
for (const def of BUCKETS) if (opts.limit) def.target = opts.limit;

function searchUrl(def, page) {
  const url = new URL(SEARCH_URL);
  url.searchParams.set('countries_tags_en', 'germany');
  for (const [k, v] of Object.entries(def.params)) url.searchParams.set(k, v);
  url.searchParams.set('page_size', String(PAGE_SIZE));
  url.searchParams.set('page', String(page));
  url.searchParams.set('fields', FIELDS);
  return url.toString();
}
async function collectBucket(def, items, seenCodes) {
  const count = () => items.filter((i) => i.bucket === def.bucket).length;
  const attempted = new Set();
  console.log(`[${def.bucket}] target ${def.target}, have ${count()}`);
  for (let page = 1; page <= MAX_PAGES && count() < def.target; page++) {
    const products = (await fetchJson(searchUrl(def, page))).products ?? [];
    if (!products.length) break;
    for (const cand of products) {
      if (count() >= def.target) break;
      const code = String(cand.code ?? '').trim();
      if (!code || seenCodes.has(code) || attempted.has(code) || !def.pre(cand)) continue;
      attempted.add(code);
      const id = `${code}-${def.type}`;
      await sleep(200);
      let product;
      try {
        product = (await fetchJson(`${PRODUCT_URL(code)}?fields=${encodeURIComponent(FIELDS)}`)).product;
      } catch (err) {
        console.warn(`  skip ${code}: product fetch failed (${err.message})`);
        continue;
      }
      if (!product || !def.ok(product)) continue;
      const imageUrl = def.imageUrl(product);
      let saved;
      try {
        saved = await downloadImage(imageUrl, id);
      } catch (err) {
        console.warn(`  skip ${code}: image download failed (${err.message})`);
        continue;
      }
      if (!saved) {
        console.warn(`  skip ${code}: image too small or not JPEG/PNG/WebP (${imageUrl})`);
        continue;
      }
      const name = (product.product_name_de || product.product_name || product.brands || code).trim();
      items.push({
        id, code, productName: name, bucket: def.bucket, type: def.type,
        isLiquid: typeof def.isLiquid === 'function' ? def.isLiquid(product) : def.isLiquid,
        groundTruth: { carbohydrates100g: carbs(product), sugars100g: num(product.nutriments?.sugars_100g) },
        imageUrl, localPath: `.cache/off-bench/images/${id}${saved.ext}`,
      });
      seenCodes.add(code);
      console.log(`  + ${id} (${fs.statSync(saved.file).size} B) ${name}`);
      await sleep(150);
    }
    await sleep(300);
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
const seenCodes = new Set(items.map((i) => String(i.code)));
for (const def of BUCKETS) await collectBucket(def, items, seenCodes);

fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ fetchedAt, items }, null, 2) + '\n');
for (const def of BUCKETS) {
  const n = items.filter((i) => i.bucket === def.bucket).length;
  console.log(`${def.bucket}: ${n}/${def.target}`);
  if (n < def.target) process.exitCode = 1;
}
console.log(`Wrote ${items.length} items to ${MANIFEST_PATH}`);
