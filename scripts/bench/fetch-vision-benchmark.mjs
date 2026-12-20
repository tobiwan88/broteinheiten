// Fetch real-world food & non-food photos for the MobileCLIP2 vision benchmark into
// .cache/vision-bench/images/ + manifest.json. Local e2e fixtures are copied; the rest
// are Wikimedia Commons photos (verified File: titles first, API search as fallback).
// Usage: node scripts/bench/fetch-vision-benchmark.mjs [--force]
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

function cachedFile(id) {
  for (const ext of ['.jpg', '.png', '.webp']) {
    const file = path.join(IMG_DIR, id + ext);
    if (fs.existsSync(file) && fs.statSync(file).size >= MIN_BYTES) return { file, ext };
  }
  return null;
}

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

async function downloadImage(url, id) {
  if (!force) {
    const hit = cachedFile(id);
    if (hit) return hit;
  }
  const buf = Buffer.from(await (await fetchOk(url, 'image/jpeg,image/png,image/webp')).arrayBuffer());
  const ext = buf.length >= MIN_BYTES ? imageExt(buf) : null;
  if (!ext) return null;
  const file = path.join(IMG_DIR, id + ext);
  fs.writeFileSync(file, buf);
  return { file, ext };
}

function validateExpectedIds() {
  const items = JSON.parse(fs.readFileSync(path.join(rootDir, 'static/models/food-embeddings.json'), 'utf8')).items ?? {};
  const all = [...LOCAL_FIXTURES, ...CONCEPTS];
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

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(items, null, 2) + '\n');
  const counts = {};
  for (const i of items) counts[i.bucket] = (counts[i.bucket] ?? 0) + 1;
  console.log(`\n[vision-bench:fetch] wrote ${items.length} items (${foodCount} foods in embeddings) -> ${path.relative(rootDir, MANIFEST_PATH)}`);
  console.log(`[vision-bench:fetch] buckets: ${JSON.stringify(counts)}`);
  if (missing.length) { console.error(`[vision-bench:fetch] MISSING: ${missing.join(', ')}`); process.exitCode = 1; }
}

main().catch((err) => { console.error(`[vision-bench:fetch] FATAL: ${err.stack ?? err}`); process.exit(1); });
