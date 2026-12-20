// Fetch real-world food & non-food photos for the MobileCLIP2 vision benchmark into
// .cache/vision-bench/images/ + manifest.json. Local e2e fixtures are copied; the rest
// are Wikimedia Commons photos (verified File: titles first, API search as fallback).
// Default is the 42-photo curated set (DE everyday + RU/East-Europe + 8 non-food).
// --scale=10 appends a ~10x bulk set via the HuggingFace datasets-server rows API:
// 25 cleanly-mapped ethz/food101 classes x12 photos (bucket `food101-real`) plus
// 14 allowlisted non-food tiny-imagenet classes x4 photos (`non-food-bulk`), for
// 42 + 300 + 56 = 398 photos total. All bulk images are cached on disk by id, so
// re-runs without --force do not re-download.
// Usage: node scripts/bench/fetch-vision-benchmark.mjs [--scale=10] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'Broteinheiten-Vision-Bench/1.0 (+https://commons.wikimedia.org/wiki/User:BroteinheitenBench)';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const TIMEOUT_MS = 20_000;
const MIN_BYTES = 15 * 1024;
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const benchDir = path.join(rootDir, '.cache', 'vision-bench');
const IMG_DIR = path.join(benchDir, 'images');
const MANIFEST_PATH = path.join(benchDir, 'manifest.json');
const force = process.argv.includes('--force');
// --scale=<n>: n>=10 enables the HF bulk set (see header); default 1 = curated only.
const scale = (() => {
  const arg = process.argv.find((a) => a.startsWith('--scale='));
  if (!arg) return 1;
  const n = Number(arg.slice('--scale='.length));
  if (!Number.isFinite(n) || n < 1) { console.error(`[vision-bench:fetch] invalid --scale "${arg}" (expected e.g. --scale=10)`); process.exit(1); }
  return n;
})();
const BULK = scale >= 10;
const HF_ROWS_URL = 'https://datasets-server.huggingface.co/rows';
const FOOD101_PER_CLASS = 12; // 25 classes x 12 = 300 photos
const FOOD101_SPARE = 4; // extra candidates per class so a failed download still leaves 12
const NONFOOD_BULK_PER_CLASS = 4; // 14 classes x 4 = 56 photos
const NONFOOD_BULK_SPARE = 2;
const FOOD101_MIN_BYTES = 8 * 1024; // Food-101 images are 512px-side JPEGs
const TINY_MIN_BYTES = 1024; // tiny-imagenet images are 64x64 JPEGs (~1-6 KB) — the curated 15 KB floor would reject them all

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Real e2e fixtures reused as-is (ids are sample ids, expectedIds are food-embedding ids).
const LOCAL_FIXTURES = [
  { id: 'apple', from: 'e2e/fixtures/apple.jpg', bucket: 'de-everyday', expectedIds: ['apfel'] },
  { id: 'banana', from: 'e2e/fixtures/banana.jpg', bucket: 'de-everyday', expectedIds: ['banane'] },
  { id: 'pretzel', from: 'e2e/fixtures/pretzel.jpg', bucket: 'de-everyday', expectedIds: ['laugenbrezel'] },
  // e2e/fixtures/chocolate.jpg literally depicts assorted pralines, not a chocolate bar.
  { id: 'chocolate', from: 'e2e/fixtures/chocolate.jpg', bucket: 'de-everyday', expectedIds: ['praline', 'schokolade', 'konfety'] },
  { id: 'kaki', from: 'e2e/fixtures/offline/kaki.jpg', bucket: 'de-everyday', expectedIds: ['kaki'] },
  { id: 'lemon', from: 'e2e/fixtures/offline/lemon.jpg', bucket: 'de-everyday', expectedIds: ['zitrone'] },
  { id: 'nonfood-mug', from: 'e2e/fixtures/offline/nonfood-mug.jpg', bucket: 'non-food', expectedIds: [] },
  { id: 'nonfood-desk-mug', from: 'e2e/fixtures/offline/nonfood-desk-mug.png', bucket: 'non-food', expectedIds: [] },
];

// Fetched concepts. fallbackTitles are verified Commons File: pages (resolved via
// prop=imageinfo, no search) and are tried FIRST — search ranking happily returns potato
// flowers for "boiled potatoes" or a still-life painting for "empty table". The API
// search queries are the fallback if every known title fails to download.
const CONCEPTS = [
  { id: 'mandarine', bucket: 'de-everyday', expectedIds: ['mandarine', 'orange'],
    queries: ['clementine fruit close-up', 'Clementines fruit'],
    fallbackTitles: ['File:Clementines (01014)s.jpg', 'File:Clementines (01005)s.jpg'] },
  { id: 'croissant', bucket: 'de-everyday', expectedIds: ['croissant'], deny: ['pain au chocolat', 'chocolatine'],
    queries: ['croissant pastry', 'Croissant'],
    fallbackTitles: ['File:Croissant hk jp.jpg', 'File:Croissant 3.jpg', 'File:Croissant In Austria.jpg'] },
  { id: 'broetchen', bucket: 'de-everyday', expectedIds: ['broetchen', 'franzbroetchen'],
    queries: ['Brötchen', 'bread roll bakery', 'Semmel'],
    fallbackTitles: ['File:13-08-31-Kochtreffen-Wien-RalfR-N3S 7849-024.jpg', 'File:(20251216) Französische Milchbrötchen 01.jpg'] },
  { id: 'kartoffel', bucket: 'de-everyday', expectedIds: ['kartoffel'],
    queries: ['boiled potatoes', 'gekochte Kartoffeln'],
    fallbackTitles: ['File:Boiled, floury potatoes (5299865427).jpg', 'File:Boiled potatoes with salt - Massachusetts.jpg'] },
  { id: 'reis', bucket: 'de-everyday', expectedIds: ['reis'],
    queries: ['cooked rice bowl', 'bowl of rice'],
    fallbackTitles: ['File:A bowl of rice.jpg', 'File:Ceramic bowl full of white rice.jpg'] },
  { id: 'nudeln-spaghetti', bucket: 'de-everyday', expectedIds: ['nudeln', 'gebratene-nudeln'],
    queries: ['spaghetti plate', 'Spaghetti aglio e olio'],
    fallbackTitles: ['File:Aglio e olio e prezzemolo.jpg', 'File:Plat de Spaghetti blanc.jpg'] },
  { id: 'pizza', bucket: 'de-everyday', expectedIds: ['pizza'],
    queries: ['pizza', 'Margherita pizza'],
    fallbackTitles: ['File:Margherita Originale.JPG', 'File:A pizza in a plate.jpg'] },
  { id: 'apfelkuchen', bucket: 'de-everyday', expectedIds: ['apfelkuchen', 'stueck-kuchen'],
    queries: ['apple pie', 'apple cake'],
    fallbackTitles: ['File:Apple cake with vanilla ice cream 2.jpg', 'File:Apple pie and custard Newgate Street Hatfield Hertfordshire England.jpg'] },
  { id: 'pelmeni', bucket: 'ru-east-europe', expectedIds: ['pelmeni'],
    queries: ['pelmeni', 'meat dumplings Russia'],
    fallbackTitles: ['File:Dumplings. Meat dumplings. Russia.jpg', 'File:Gastronomía rusa en Buenos Aires - Pelmeni.jpg', 'File:DumplingsSourCreme.jpg'] },
  { id: 'bliny', bucket: 'ru-east-europe', expectedIds: ['bliny', 'pfannkuchen'],
    queries: ['blini pancakes', 'Blini'],
    fallbackTitles: ['File:Blini with beef.jpg', 'File:Blini Tanya.jpg'] },
  { id: 'syrniki', bucket: 'ru-east-europe', expectedIds: ['syrniki'],
    queries: ['syrniki', 'Russian syrniki'],
    fallbackTitles: ['File:Syrniki.jpg', 'File:Syrniki with fruits.jpg'] },
  { id: 'gretschka', bucket: 'ru-east-europe', expectedIds: ['gretschka', 'kasha'],
    queries: ['buckwheat porridge', 'gretschka kasha'],
    fallbackTitles: ['File:Каша із зеленої гречки.jpg'] },
  { id: 'borschtsch', bucket: 'ru-east-europe', expectedIds: ['borschtsch'],
    queries: ['borscht soup', 'Borscht'],
    fallbackTitles: ['File:Borscht with bread.jpg', 'File:Borscht (5302373738).jpg', 'File:"Borshch".JPG'] },
  { id: 'sefir', bucket: 'ru-east-europe', expectedIds: ['sefir'], deny: ['marshmallows'],
    queries: ['zefir marshmallow', 'zefir Russian sweet'],
    fallbackTitles: ['File:Зефир бело-розовый.jpg', 'File:Zefir in chocolate coat.JPG', 'File:Zefyrai.JPG'] },
  { id: 'birne', bucket: 'de-everyday', expectedIds: ['birne'],
    queries: ['pear fruit', 'Pears fruit'],
    fallbackTitles: ['File:Pears.jpg', 'File:Pear fruit.jpg', 'File:Birne.jpg'] },
  { id: 'weintrauben', bucket: 'de-everyday', expectedIds: ['weintrauben'],
    queries: ['grapes bunch fruit', 'Weintrauben'],
    fallbackTitles: ['File:Weintrauben.jpg', 'File:Grapes.jpg', 'File:Red grapes.jpg'] },
  { id: 'erdbeeren', bucket: 'de-everyday', expectedIds: ['erdbeeren'],
    queries: ['strawberries fruit', 'fresh strawberries'],
    fallbackTitles: ['File:Strawberries.jpg', 'File:Fresh strawberries.jpg', 'File:Organic-strawberries Canada.jpg'] },
  { id: 'pommes', bucket: 'de-everyday', expectedIds: ['pommes'],
    queries: ['french fries', 'Pommes frites'],
    fallbackTitles: ['File:French fries.jpg', 'File:French Fries.JPG'] },
  { id: 'scheibe-brot', bucket: 'de-everyday', expectedIds: ['scheibe-brot'],
    queries: ['sliced bread loaf', 'white bread slices'],
    fallbackTitles: ['File:Bread.jpg', 'File:Fresh made bread 05.jpg', 'File:White bread.jpg'] },
  { id: 'kaese', bucket: 'de-everyday', expectedIds: ['kaese'],
    queries: ['cheese wedge', 'cheese platter'],
    fallbackTitles: ['File:Cheese.jpg', 'File:Cheese platter.jpg'] },
  { id: 'joghurt', bucket: 'de-everyday', expectedIds: ['joghurt'],
    queries: ['yoghurt bowl', 'yogurt cup'],
    fallbackTitles: ['File:Joghurt.jpg', 'File:Yogurt.jpg', 'File:Yoghurt and spoon.jpg'] },
  { id: 'schnitzel', bucket: 'de-everyday', expectedIds: ['schnitzel'],
    queries: ['Wiener Schnitzel', 'schnitzel plate'],
    fallbackTitles: ['File:Schnitzel.jpg', 'File:Wiener Schnitzel.jpg'] },
  { id: 'doener-kebab', bucket: 'de-everyday', expectedIds: ['doener-kebab'],
    queries: ['doner kebab', 'Döner kebab'],
    fallbackTitles: ['File:Döner kebab.jpg', 'File:Doener.jpg', 'File:Doner Kebab.jpg'] },
  { id: 'muesli', bucket: 'de-everyday', expectedIds: ['muesli'],
    queries: ['muesli bowl', 'oatmeal porridge bowl'],
    fallbackTitles: ['File:Muesli.jpg', 'File:Müsli.jpg', 'File:Fresh-muesli.jpg', 'File:Customised Muesli Bowl.jpg'] },
  { id: 'wareniki', bucket: 'ru-east-europe', expectedIds: ['wareniki'],
    queries: ['vareniki dumplings', 'wareniki'],
    fallbackTitles: ['File:Vareniki.jpg', 'File:Varenyky.jpg'] },
  { id: 'olivier-salat', bucket: 'ru-east-europe', expectedIds: ['olivier-salat'],
    queries: ['Olivier salad Russian', 'Russian Olivier salad'],
    fallbackTitles: ['File:Olivier salad.jpg', 'File:Russian Olivier salad.jpg'] },
  { id: 'plov', bucket: 'ru-east-europe', expectedIds: ['plov'],
    queries: ['plov rice pilaf', 'Uzbek plov dish'],
    fallbackTitles: ['File:Plov.jpg', 'File:Plat de osh palov, servi au restaurant Boukhara, Lyon, oct 2021.jpg'] },
  { id: 'prjaniki', bucket: 'ru-east-europe', expectedIds: ['prjaniki'],
    queries: ['pryaniki Russian gingerbread', 'Tula pryaniki'],
    fallbackTitles: ['File:Prjaniki.jpg', 'File:Tula Pryaniki 02.jpg'] },
  { id: 'nonfood-chair', bucket: 'non-food', expectedIds: [],
    queries: ['empty chair', 'wooden chair'],
    fallbackTitles: ['File:Chair.jpg', 'File:Empty chair.jpg', 'File:Rattan chair.jpg'] },
  { id: 'nonfood-book', bucket: 'non-food', expectedIds: [],
    queries: ['stack of books', 'pile of books'],
    fallbackTitles: ['File:Stack of books.jpg', 'File:Books.jpg'] },
  { id: 'nonfood-keyboard', bucket: 'non-food', expectedIds: [],
    queries: ['computer keyboard', 'QWERTY keyboard'],
    fallbackTitles: ['File:Computer keyboard.jpg', 'File:QWERTY keyboard.jpg'] },
  { id: 'nonfood-empty-plate', bucket: 'non-food', expectedIds: [],
    queries: ['empty plate fork', 'empty dinner plate'],
    fallbackTitles: ['File:Empty plate with fork.jpg', 'File:Plate.jpg'] },
  { id: 'nonfood-hand', bucket: 'non-food', expectedIds: [],
    queries: ['human hand', 'hand holding'],
    fallbackTitles: ['File:Hand and power stone bracelets.jpg'] },
  { id: 'nonfood-empty-table', bucket: 'non-food', expectedIds: [],
    queries: ['empty wooden table', 'empty tables restaurant'],
    fallbackTitles: ['File:Empty tables under pendant light.jpg', 'File:Table et bancs02.jpg'] },
];

// --- Bulk set (--scale=10) ---------------------------------------------------
// ethz/food101 `validation` class -> food-embeddings.json ids. ONLY classes with a
// genuine matching id are mapped (every expectedId is validated against
// food-embeddings.json below; the embeddings hold exact ids such as `kugel-eis`,
// `bratwurst-broetchen`, `stueck-kuchen` — there is no generic `salat`, `eis`,
// `hotdog`, `wurst`, `pudding` or `schokokuchen`, so caesar/greek salads,
// chocolate_mousse/panna_cotta, tiramisu, steak/grilled_salmon, tacos/nachos etc.
// are deliberately NOT mapped rather than forced onto a wrong id).
const FOOD101_MAP = {
  pizza: ['pizza'],
  hamburger: ['burger'],
  french_fries: ['pommes'],
  spaghetti_bolognese: ['nudeln'],
  spaghetti_carbonara: ['nudeln'],
  lasagna: ['lasagne'],
  macaroni_and_cheese: ['nudeln'],
  waffles: ['waffel'],
  pancakes: ['pfannkuchen', 'bliny'],
  apple_pie: ['apfelkuchen', 'stueck-kuchen'],
  cheesecake: ['kaesekuchen'],
  chocolate_cake: ['stueck-kuchen', 'sahnetorte'], // no `schokokuchen` id — generic cake ids only
  ice_cream: ['kugel-eis'],
  donuts: ['berliner'],
  dumplings: ['pelmeni', 'wareniki'],
  gyoza: ['pelmeni', 'wareniki'],
  sushi: ['sushi'],
  fried_rice: ['reis'],
  risotto: ['reis'],
  hot_dog: ['bratwurst-broetchen'], // sausage in a roll — the closest genuine id (no `hotdog` id)
  pad_thai: ['gebratene-nudeln', 'nudeln'],
  gnocchi: ['kloesse-knoedel'],
  ravioli: ['maultaschen', 'pelmeni'],
  cheese_plate: ['kaese'],
  fish_and_chips: ['fischstaebchen', 'pommes'],
};

// zh-plus/tiny-imagenet `valid` non-food ALLOWLIST (synset id -> human name, per the
// ImageNet synset_words mapping). Positive allowlist only: every food synset in the
// 200 (guacamole, ice cream, ice lolly, drumstick, pretzel, mashed potato, cauliflower,
// bell pepper, lemon, banana, pomegranate, meat loaf, pizza, potpie, espresso, mushroom,
// orange, ...) and food-adjacent classes (beer/pop bottle, butcher shop, confectionery,
// frying pan, wok, plate, teapot, wooden spoon, dining table) is excluded by omission.
const NONFOOD_BULK_CLASSES = [
  { wnid: 'n03085013', slug: 'computer-keyboard', name: 'computer keyboard' },
  { wnid: 'n04099969', slug: 'rocking-chair', name: 'rocking chair' },
  { wnid: 'n03637318', slug: 'lampshade', name: 'lampshade' },
  { wnid: 'n06596364', slug: 'comic-book', name: 'comic book' },
  { wnid: 'n04285008', slug: 'sports-car', name: 'sports car' },
  { wnid: 'n03100240', slug: 'convertible', name: 'convertible' },
  { wnid: 'n02917067', slug: 'bullet-train', name: 'bullet train' },
  { wnid: 'n04146614', slug: 'school-bus', name: 'school bus' },
  { wnid: 'n02094433', slug: 'yorkshire-terrier', name: 'Yorkshire terrier' },
  { wnid: 'n02123045', slug: 'tabby-cat', name: 'tabby cat' },
  { wnid: 'n02132136', slug: 'brown-bear', name: 'brown bear' },
  { wnid: 'n02056570', slug: 'king-penguin', name: 'king penguin' },
  { wnid: 'n02793495', slug: 'barn', name: 'barn' },
  { wnid: 'n04311004', slug: 'steel-arch-bridge', name: 'steel arch bridge' },
];

// Titles matching these (lowercase substring) are never photos of the wanted subject.
const DENY = ['moldy', 'linguistique', 'logo', 'diagram', 'dissection', 'polydactyly',
  'mutilated', 'tick', 'foot of', 'infant', 'flower', 'still life', 'painting',
  '.svg', '.ogg', '.wav', '.mp3'];

function imageExt(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => buf[i] === b)) return '.png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}

function cachedFile(id, minBytes = MIN_BYTES) {
  for (const ext of ['.jpg', '.png', '.webp']) {
    const file = path.join(IMG_DIR, id + ext);
    if (fs.existsSync(file) && fs.statSync(file).size >= minBytes) return { file, ext };
  }
  return null;
}

const relPath = (file) => path.relative(rootDir, file).split(path.sep).join('/');

async function fetchOk(url, accept) {
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 429) throw new Error('HTTP 429 rate-limited');
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (err) {
      lastErr = err;
      const wait = /429/.test(String(err?.message ?? '')) ? 4000 * attempt : 1500 * attempt;
      if (attempt < 5) await sleep(wait);
    }
  }
  throw lastErr;
}

// Commons API JSON; the search backend sometimes answers HTTP 200 with a
// cirrussearch-too-busy error body — treat that as retryable.
async function commonsJson(params) {
  const url = `${COMMONS_API}?${new URLSearchParams({ format: 'json', ...params })}`;
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const data = await (await fetchOk(url, 'application/json')).json();
      if (data?.error) throw new Error(`Commons API ${data.error.code}: ${data.error.info ?? ''}`);
      return data;
    } catch (err) {
      lastErr = err;
      if (attempt < 5) await sleep(3000 * attempt);
    }
  }
  throw lastErr;
}

function usableCandidate(title, info, extraDeny = []) {
  if (!info || !['image/jpeg', 'image/png', 'image/webp'].includes(info.mime)) return null;
  if ((info.width ?? 0) < 400 || (info.height ?? 0) < 300) return null;
  if ((info.size ?? 0) < MIN_BYTES) return null;
  const lower = title.toLowerCase();
  if ([...DENY, ...extraDeny].some((d) => lower.includes(d))) return null;
  const url = info.thumburl ?? info.url;
  if (!url) return null;
  return { title, url, pageUrl: info.descriptionurl ?? url, width: info.width, height: info.height };
}

async function searchCandidates(query, extraDeny = []) {
  const data = await commonsJson({
    action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '12',
    prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: '1024',
  });
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  return pages.map((p) => usableCandidate(p.title, p.imageinfo?.[0], extraDeny)).filter(Boolean);
}

async function titleCandidates(titles, extraDeny = []) {
  const data = await commonsJson({
    action: 'query', titles: titles.join('|'), prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: '1024',
  });
  const byTitle = new Map(Object.values(data?.query?.pages ?? {}).map((p) => [p.title, p]));
  return titles.map((t) => { const p = byTitle.get(t); return p ? usableCandidate(p.title, p.imageinfo?.[0], extraDeny) : null; }).filter(Boolean);
}

async function downloadImage(url, id, minBytes = MIN_BYTES) {
  if (!force) {
    const hit = cachedFile(id, minBytes);
    if (hit) return hit;
  }
  const buf = Buffer.from(await (await fetchOk(url, 'image/jpeg,image/png,image/webp')).arrayBuffer());
  const ext = buf.length >= minBytes ? imageExt(buf) : null;
  if (!ext) return null;
  const file = path.join(IMG_DIR, id + ext);
  fs.writeFileSync(file, buf);
  return { file, ext };
}

// --- HuggingFace datasets-server bulk fetching --------------------------------
// Pages of <=100 rows are fetched in parallel batches until every wanted class
// reaches its quota (order-agnostic: works whether rows are class-sorted blocks
// or shuffled). Returns Map<labelName, [{rowIdx, label, src}]> in row order.
// Single-attempt fetch + own jittered retries: the datasets-server rate-limits
// bursty parallel page scans (HTTP 429), so hfPage backs off generously instead
// of relying on fetchOk's short Commons-oriented retry loop.
async function hfPage(dataset, config, split, offset) {
  const qs = new URLSearchParams({ dataset, config, split, offset: String(offset), length: '100' });
  const url = `${HF_ROWS_URL}?${qs.toString()}`;
  let lastErr;
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 429) throw new Error('HTTP 429 rate-limited');
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt < 12) await sleep(Math.min(2500 * attempt, 20000) + Math.random() * 500);
    }
  }
  throw lastErr;
}

async function scanHfClasses({ dataset, config, split, quotaByClass }) {
  const byClass = new Map([...quotaByClass.keys()].map((c) => [c, []]));
  const totalQuota = [...quotaByClass.values()].reduce((a, b) => a + b, 0);
  const found = () => [...byClass.values()].reduce((a, arr) => a + arr.length, 0);
  const done = () => found() >= totalQuota;
  let scanned = 0;
  let names = null;
  const collect = (page) => {
    if (!names) names = (page.features ?? []).find((f) => f.type?.names)?.type?.names ?? [];
    scanned += page.rows?.length ?? 0;
    for (const entry of page.rows ?? []) {
      const labelName = names[entry.row?.label];
      const bucket = byClass.get(labelName);
      if (!bucket || bucket.length >= quotaByClass.get(labelName)) continue;
      const src = entry.row?.image?.src;
      if (src) bucket.push({ rowIdx: entry.row_idx, label: labelName, src });
    }
  };
  const first = await hfPage(dataset, config, split, 0);
  const total = first.num_rows_total ?? 0;
  collect(first);
  const offsets = [];
  for (let o = 100; o < total; o += 100) offsets.push(o);
  const BATCH = 4; // gentle: larger bursts trip the datasets-server 429 limiter
  for (let i = 0; i < offsets.length && !done(); i += BATCH) {
    const pages = await Promise.all(offsets.slice(i, i + BATCH).map((o) => hfPage(dataset, config, split, o)));
    for (const page of pages) collect(page);
    console.log(`[hf] ${dataset}:${split} scanned ${scanned}/${total} rows — ${found()}/${totalQuota} wanted candidates`);
    await sleep(200);
  }
  console.log(`[hf] ${dataset}:${split} scan complete: ${scanned}/${total} rows, ${found()}/${totalQuota} candidates`);
  return byClass;
}

// Run fn over items with bounded concurrency; results preserve input order.
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) || 1 }, worker));
  return out;
}

function validateExpectedIds() {
  const items = JSON.parse(fs.readFileSync(path.join(rootDir, 'static/models/food-embeddings.json'), 'utf8')).items ?? {};
  const all = [
    ...LOCAL_FIXTURES, ...CONCEPTS,
    ...Object.entries(FOOD101_MAP).map(([cls, expectedIds]) => ({ id: `food101:${cls}`, expectedIds })),
  ];
  const invalid = all.flatMap((c) => c.expectedIds.filter((id) => !(id in items)).map((id) => `${c.id}:${id}`));
  if (invalid.length) throw new Error(`expectedIds not in food-embeddings.json: ${invalid.join(', ')}`);
  return Object.keys(items).length;
}

function previousSourceUrls() {
  try {
    const prev = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const list = Array.isArray(prev) ? prev : prev.items ?? [];
    return new Map(list.map((i) => [i.id, i.sourceUrl]));
  } catch { return new Map(); }
}

async function main() {
  const foodCount = validateExpectedIds();
  fs.mkdirSync(IMG_DIR, { recursive: true });
  const prevSources = previousSourceUrls();
  const items = [];
  const missing = [];

  for (const fx of LOCAL_FIXTURES) {
    const src = path.join(rootDir, fx.from);
    const hit = !force ? cachedFile(fx.id) : null;
    let file = hit?.file;
    if (!file) {
      if (!fs.existsSync(src)) { console.warn(`[local] MISSING ${fx.from}`); missing.push(fx.id); continue; }
      const ext = path.extname(fx.from).toLowerCase();
      file = path.join(IMG_DIR, fx.id + ext);
      fs.copyFileSync(src, file);
    }
    if (fs.statSync(file).size < MIN_BYTES) { console.warn(`[local] too small: ${file}`); missing.push(fx.id); continue; }
    items.push({ id: fx.id, expectedIds: fx.expectedIds, bucket: fx.bucket,
      localPath: path.relative(rootDir, file).split(path.sep).join('/'), sourceUrl: fx.from });
    console.log(`[local] ${fx.id} <- ${fx.from}`);
  }

  for (const concept of CONCEPTS) {
    const rel = (file) => path.relative(rootDir, file).split(path.sep).join('/');
    if (!force) {
      const hit = cachedFile(concept.id);
      if (hit) {
        items.push({ id: concept.id, expectedIds: concept.expectedIds, bucket: concept.bucket,
          localPath: rel(hit.file), sourceUrl: prevSources.get(concept.id) ?? 'cached (previous run)' });
        console.log(`[commons] ${concept.id} cached`);
        continue;
      }
    }
    let done = false;
    const tryCandidates = async (candidates, how) => {
      for (const cand of candidates) {
        try {
          const got = await downloadImage(cand.url, concept.id);
          if (!got) continue;
          items.push({ id: concept.id, expectedIds: concept.expectedIds, bucket: concept.bucket,
            localPath: rel(got.file), sourceUrl: cand.pageUrl });
          console.log(`[commons] ${concept.id} (${how}: ${cand.title}, ${cand.width}x${cand.height})`);
          return true;
        } catch (err) { console.warn(`[commons] ${concept.id} download failed (${cand.title}): ${err.message}`); }
      }
      return false;
    };
    try { done = await tryCandidates(await titleCandidates(concept.fallbackTitles, concept.deny ?? []), 'known File:'); }
    catch (err) { console.warn(`[commons] ${concept.id} known titles failed: ${err.message}`); }
    for (const query of concept.queries) {
      if (done) break;
      try { done = await tryCandidates(await searchCandidates(query, concept.deny ?? []), `search "${query}"`); }
      catch (err) { console.warn(`[commons] ${concept.id} search "${query}" failed: ${err.message}`); }
      await sleep(1200);
    }
    if (!done) { console.warn(`[commons] NO IMAGE for ${concept.id}`); missing.push(concept.id); }
    await sleep(1200);
  }

  if (BULK) {
    // -- Food-101 validation photos (bucket `food101-real`) --
    console.log(`[hf] --scale=${scale}: scanning ethz/food101 validation for ${Object.keys(FOOD101_MAP).length} mapped classes (quota ${FOOD101_PER_CLASS}/class + ${FOOD101_SPARE} spare)`);
    const foodQuota = new Map(Object.keys(FOOD101_MAP).map((c) => [c, FOOD101_PER_CLASS + FOOD101_SPARE]));
    const foodByClass = await scanHfClasses({ dataset: 'ethz/food101', config: 'default', split: 'validation', quotaByClass: foodQuota });
    const foodCandidates = [];
    for (const [cls, expectedIds] of Object.entries(FOOD101_MAP)) {
      foodByClass.get(cls).forEach((cand, idx) => {
        foodCandidates.push({ ...cand, className: cls, expectedIds, id: `food101-${cls}-${String(idx + 1).padStart(2, '0')}` });
      });
    }
    const foodResults = await pool(foodCandidates, 6, async (cand) => {
      try {
        const got = await downloadImage(cand.src, cand.id, FOOD101_MIN_BYTES);
        return got ? { cand, file: got.file } : { cand, file: null };
      } catch (err) {
        console.warn(`[hf] ${cand.id} download failed (row ${cand.rowIdx}): ${err.message}`);
        return { cand, file: null };
      }
    });
    const foodTaken = new Map();
    for (const r of foodResults) { // input order preserved by pool()
      if (!r.file) continue;
      const taken = foodTaken.get(r.cand.className) ?? 0;
      if (taken >= FOOD101_PER_CLASS) continue;
      foodTaken.set(r.cand.className, taken + 1);
      items.push({
        id: r.cand.id, label: r.cand.className, expectedIds: r.cand.expectedIds, bucket: 'food101-real',
        localPath: relPath(r.file),
        sourceUrl: `https://huggingface.co/datasets/ethz/food101 (split=validation row_idx=${r.cand.rowIdx} label=${r.cand.className})`,
      });
    }
    for (const cls of Object.keys(FOOD101_MAP)) {
      const taken = foodTaken.get(cls) ?? 0;
      console.log(`[hf] food101 ${cls}: ${taken}/${FOOD101_PER_CLASS}`);
      if (taken < FOOD101_PER_CLASS) { console.warn(`[hf] food101 SHORTFALL ${cls}: ${taken}/${FOOD101_PER_CLASS}`); missing.push(`food101-${cls} (${taken}/${FOOD101_PER_CLASS})`); }
    }

    // -- Tiny-ImageNet non-food photos (bucket `non-food-bulk`) --
    console.log(`[hf] --scale=${scale}: scanning zh-plus/tiny-imagenet valid for ${NONFOOD_BULK_CLASSES.length} allowlisted non-food classes (quota ${NONFOOD_BULK_PER_CLASS}/class + ${NONFOOD_BULK_SPARE} spare)`);
    const nfQuota = new Map(NONFOOD_BULK_CLASSES.map((c) => [c.wnid, NONFOOD_BULK_PER_CLASS + NONFOOD_BULK_SPARE]));
    const nfByClass = await scanHfClasses({ dataset: 'zh-plus/tiny-imagenet', config: 'default', split: 'valid', quotaByClass: nfQuota });
    const nfCandidates = [];
    for (const def of NONFOOD_BULK_CLASSES) {
      nfByClass.get(def.wnid).forEach((cand, idx) => {
        nfCandidates.push({ ...cand, def, id: `nonfood-bulk-${def.slug}-${String(idx + 1).padStart(2, '0')}` });
      });
    }
    const nfResults = await pool(nfCandidates, 6, async (cand) => {
      try {
        const got = await downloadImage(cand.src, cand.id, TINY_MIN_BYTES);
        return got ? { cand, file: got.file } : { cand, file: null };
      } catch (err) {
        console.warn(`[hf] ${cand.id} download failed (row ${cand.rowIdx}): ${err.message}`);
        return { cand, file: null };
      }
    });
    const nfTaken = new Map();
    for (const r of nfResults) {
      if (!r.file) continue;
      const taken = nfTaken.get(r.cand.def.wnid) ?? 0;
      if (taken >= NONFOOD_BULK_PER_CLASS) continue;
      nfTaken.set(r.cand.def.wnid, taken + 1);
      items.push({
        id: r.cand.id, label: r.cand.def.name, expectedIds: [], bucket: 'non-food-bulk',
        localPath: relPath(r.file),
        sourceUrl: `https://huggingface.co/datasets/zh-plus/tiny-imagenet (split=valid row_idx=${r.cand.rowIdx} label=${r.cand.def.wnid} ${r.cand.def.name})`,
      });
    }
    for (const def of NONFOOD_BULK_CLASSES) {
      const taken = nfTaken.get(def.wnid) ?? 0;
      console.log(`[hf] nonfood-bulk ${def.name} (${def.wnid}): ${taken}/${NONFOOD_BULK_PER_CLASS}`);
      if (taken < NONFOOD_BULK_PER_CLASS) { console.warn(`[hf] nonfood-bulk SHORTFALL ${def.name}: ${taken}/${NONFOOD_BULK_PER_CLASS}`); missing.push(`nonfood-bulk-${def.slug} (${taken}/${NONFOOD_BULK_PER_CLASS})`); }
    }
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(items, null, 2) + '\n');
  const counts = {};
  for (const i of items) counts[i.bucket] = (counts[i.bucket] ?? 0) + 1;
  console.log(`\n[vision-bench:fetch] wrote ${items.length} items (scale=${scale}${BULK ? ', bulk on' : ''}; ${foodCount} foods in embeddings) -> ${path.relative(rootDir, MANIFEST_PATH)}`);
  console.log(`[vision-bench:fetch] buckets: ${JSON.stringify(counts)}`);
  if (missing.length) { console.error(`[vision-bench:fetch] MISSING: ${missing.join(', ')}`); process.exitCode = 1; }
}

main().catch((err) => { console.error(`[vision-bench:fetch] FATAL: ${err.stack ?? err}`); process.exit(1); });
