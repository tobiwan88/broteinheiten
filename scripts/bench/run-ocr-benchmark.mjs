// OCR benchmark over OFF labels (.cache/off-bench/manifest.json). Runs the real production path in
// Chrome: runOcr() from src/lib/core/ml/ocr.ts with canvas preprocessing, retries and plausibility
// checks. Run `npm run bench:ocr:fetch` first, then `npm run bench:ocr` (`--smoke` for one image,
// `--workers=8` for the number of parallel pages, `--save-baseline` to compare later runs with,
// `--set=holdout` for the labels in .cache/off-bench-holdout/).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const setName = process.argv.find((a) => /^--set=[a-z0-9-]+$/.test(a))?.slice('--set='.length);
const benchDir = path.join(rootDir, '.cache', setName ? `off-bench-${setName}` : 'off-bench');
const manifestPath = path.join(benchDir, 'manifest.json');
const smoke = process.argv.includes('--smoke');
const workersArg = process.argv.find((a) => a.startsWith('--workers='));
const workersCount = workersArg ? Number(workersArg.slice('--workers='.length)) : 4;
const saveBaseline = process.argv.includes('--save-baseline');
const baselinePath = path.join(benchDir, 'baseline.json');
if (!Number.isInteger(workersCount) || workersCount < 1 || workersCount > 16) { console.error(`[bench:ocr] Invalid --workers value: ${workersArg?.slice('--workers='.length)} (expected an integer 1-16, e.g. --workers=4)`); process.exit(1); }
const num = (v) =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined;
const pickNum = (o, ks) => ks.map((k) => num(o?.[k])).find((n) => n !== undefined);
const pickStr = (o, ks) => ks.map((k) => o?.[k]).find((v) => typeof v === 'string' && v);
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

// Tolerate the fetch script's field naming (gtKh/khPer100g/..., image|path|file, bucket|category).
function normalizeItem(item) {
  const nested = [item.groundTruth, item.expected, item.nutrition, item.gt];
  const gtKh =
    pickNum(item, ['gtKh', 'khPer100g', 'groundTruthKh', 'expectedKh', 'carbsPer100g', 'carbohydrates100g', 'kh', 'gt']) ??
    nested.map((n) => pickNum(n, ['carbohydrates100g', 'khPer100g', 'kh', 'carbsPer100g', 'value'])).find((n) => n !== undefined);
  const image = pickStr(item, ['imagePath', 'image', 'path', 'localPath', 'file', 'filename']);
  const id = pickStr(item, ['id', 'code', 'barcode']) ?? (image ? path.basename(image) : 'unknown');
  const type = pickStr(item, ['type', 'kind']) ?? (gtKh !== undefined ? 'nutrition' : 'ingredients');
  const bucket = pickStr(item, ['bucket', 'category', 'group', 'subset']) ?? (/drink|getr/i.test(`${id} ${image ?? ''}`) ? 'de-drink' : type);
  const gtLiquid = [item.gtIsLiquid, item.expectedIsLiquid, item.isLiquidGt].find((v) => typeof v === 'boolean');
  return { id, type, bucket, image, gtKh, expectedLiquid: gtLiquid ?? (bucket === 'de-drink' ? true : undefined) };
}

function loadItems() {
  if (smoke) {
    // e2e/fixtures/label-de.png: "Kohlenhydrate 52,0 g" (pro 100 g)
    return [normalizeItem({ id: 'smoke-label-de', type: 'nutrition', bucket: 'de-food', gtKh: 52, image: 'e2e/fixtures/label-de.png' })];
  }
  const fail = (msg) => { console.error(msg); process.exit(1); };
  if (!fs.existsSync(manifestPath)) fail(`[bench:ocr] No manifest at ${path.relative(rootDir, manifestPath)}.\nRun \`npm run bench:ocr:fetch\` first.`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const raw = Array.isArray(manifest) ? manifest : manifest.items ?? manifest.results ?? manifest.data;
  if (!Array.isArray(raw) || !raw.length) fail('[bench:ocr] manifest.json has no items[] — re-run `npm run bench:ocr:fetch`.');
  return raw.map(normalizeItem);
}

function resolveImage(image) {
  if (!image) return path.join(benchDir, 'missing.jpg');
  const candidates = path.isAbsolute(image) ? [image] : [path.join(rootDir, image), path.join(benchDir, image), path.join(benchDir, path.basename(image))];
  return candidates.find((c) => fs.existsSync(c)) ?? candidates[0];
}

function classify(type, predictedKh, gtKh) {
  if (type === 'ingredients') return predictedKh === undefined ? 'SAFE_REJECT' : 'DANGEROUS_HALLUCINATION';
  if (predictedKh === undefined) return 'SAFE_FALLBACK';
  if (gtKh === undefined) return 'NO_GT';
  const diff = Math.abs(predictedKh - gtKh);
  return diff <= 0.5 ? 'EXACT' : diff <= 1.5 ? 'CLOSE' : 'DANGEROUS_FP';
}

function countBy(list, key) {
  const counts = {};
  for (const r of list) counts[r[key]] = (counts[r[key]] ?? 0) + 1;
  return counts;
}

function summarize(list) {
  const statuses = countBy(list, 'status');
  const times = list.map((r) => r.ms).filter((n) => typeof n === 'number').sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const medianMs = times.length ? round1(times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2) : null;
  return {
    count: list.length,
    statuses,
    percentages: Object.fromEntries(Object.entries(statuses).map(([k, v]) => [k, list.length ? Math.round((v / list.length) * 1000) / 10 : 0])),
    medianMs,
    p95Ms: times.length ? times[Math.max(0, Math.ceil(0.95 * times.length) - 1)] : null,
  };
}

const groupBy = (list, key) => {
  const groups = {};
  for (const r of list) (groups[r[key]] ??= []).push(r);
  return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, summarize(v)]));
};

/** Values read off the pack by eye where they differ from Open Food Facts, whose data stays untouched. */
const printedLabels = JSON.parse(fs.readFileSync(new URL('./printed-labels.json', import.meta.url), 'utf8')).khPer100g;

function classifyPrinted(item, predictedKh) {
  const printedKh = printedLabels[item.id];
  if (predictedKh === undefined) return 'NONE';
  const expected = printedKh ?? (item.type === 'ingredients' ? undefined : item.gtKh);
  return expected !== undefined && Math.abs(predictedKh - expected) <= 0.5 ? 'CORRECT' : 'WRONG';
}

const IMAGE_ROUTE = '/__bench-image/';

/** Serves the app's modules and static files without SvelteKit: enough for runOcr(), and no reloads. */
async function startServer(images) {
  const server = await createServer({
    configFile: false,
    root: rootDir,
    publicDir: 'static',
    cacheDir: path.join(rootDir, '.cache', 'vite-bench'),
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { entries: [], include: ['tesseract.js'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [{
      name: 'bench-pages',
      configureServer: ({ middlewares }) => {
        middlewares.use((req, res, next) => {
          if (req.url === '/') return res.setHeader('Content-Type', 'text/html').end('<!doctype html><title>bench</title>');
          if (!req.url?.startsWith(IMAGE_ROUTE)) return next();
          const image = images[Number(req.url.slice(IMAGE_ROUTE.length))];
          if (!image || !fs.existsSync(image)) return res.writeHead(404).end();
          res.end(fs.readFileSync(image));
        });
      },
    }],
  });
  await server.listen();
  return { server, url: `http://127.0.0.1:${server.httpServer.address().port}/` };
}

async function recognizeItem(page, item, index) {
  const base = { id: item.id, type: item.type, bucket: item.bucket, image: item.image ?? null, gtKh: item.gtKh ?? null, printedKh: printedLabels[item.id] ?? null, expectedLiquid: item.expectedLiquid ?? null };
  try {
    const reading = await page.evaluate(async ([ocrModule, imageUrl]) => {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error(`Image missing (HTTP ${response.status})`);
      const { runOcr } = await import(ocrModule);
      return runOcr(await response.blob());
    }, ['/src/lib/core/ml/ocr.ts', IMAGE_ROUTE + index]);
    return {
      ...base,
      status: classify(item.type, reading.khPer100g, item.gtKh),
      printedStatus: classifyPrinted(item, reading.khPer100g),
      predictedKh: reading.khPer100g ?? null,
      diff: reading.khPer100g !== undefined && item.gtKh !== undefined ? round1(reading.khPer100g - item.gtKh) : null,
      isLiquid: reading.isLiquid === true,
      warnings: reading.warnings,
      ms: reading.elapsedMs,
      rawText: reading.rawText.slice(0, 1200),
    };
  } catch (err) {
    return { ...base, status: 'ERROR', printedStatus: 'ERROR', predictedKh: null, diff: null, isLiquid: false, warnings: [String(err?.message ?? err)], ms: null, rawText: '' };
  }
}

async function main() {
  const items = loadItems();
  fs.mkdirSync(benchDir, { recursive: true });
  const results = new Array(items.length);
  const { server, url } = await startServer(items.map((item) => resolveImage(item.image)));
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
  try {
    let next = 0;
    let done = 0;
    const runPage = async () => {
      const page = await browser.newPage();
      await page.goto(url);
      while (next < items.length) {
        const i = next++;
        const r = (results[i] = await recognizeItem(page, items[i], i));
        done++;
        console.log(`[${done}/${items.length}] ${r.id} (${r.bucket}/${r.type}) -> ${r.status} (${r.ms ?? '-'} ms)`);
      }
      await page.close();
    };
    await Promise.all(Array.from({ length: Math.min(workersCount, items.length) }, runPage));
  } finally {
    await browser.close();
    await server.close();
  }

  const liquidOn = (list) => list.filter((r) => r.isLiquid === (r.expectedLiquid ?? true)).length;
  const drink = results.filter((r) => r.bucket === 'de-drink');
  const liquidKnown = results.filter((r) => r.expectedLiquid !== null);
  const drinkCorrect = liquidOn(drink);
  const summary = {
    overall: summarize(results),
    printed: countBy(results, 'printedStatus'),
    perType: groupBy(results, 'type'),
    perBucket: groupBy(results, 'bucket'),
    liquid: {
      'de-drink': { count: drink.length, correct: drinkCorrect, accuracyPct: drink.length ? Math.round((drinkCorrect / drink.length) * 1000) / 10 : null },
      explicitGroundTruth: { count: liquidKnown.length, correct: liquidOn(liquidKnown) },
    },
  };
  const fmt = (label, s) => `${label}: n=${s.count} median=${s.medianMs ?? '-'}ms p95=${s.p95Ms ?? '-'}ms ` + Object.entries(s.statuses).map(([k, v]) => `${k}=${v} (${s.percentages[k]}%)`).join(' ');
  const summaryLines = [
    fmt('overall', summary.overall),
    `against the printed label: ${Object.entries(summary.printed).map(([k, v]) => `${k}=${v}`).join(' ')}`,
    ...Object.entries(summary.perType).map(([k, v]) => fmt(`type=${k}`, v)),
    ...Object.entries(summary.perBucket).map(([k, v]) => fmt(`bucket=${k}`, v)),
    `liquid de-drink: ${drinkCorrect}/${drink.length} correct (${summary.liquid['de-drink'].accuracyPct ?? '-'}%)`,
  ];

  let baseline = null;
  try { if (fs.existsSync(baselinePath)) baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')); } catch { baseline = null; }
  if (baseline) {
    const b = baseline.overall?.statuses ?? baseline.summary?.overall?.statuses ?? baseline.statuses ?? {};
    const c = summary.overall.statuses;
    const ec = (s) => (s.EXACT ?? 0) + (s.CLOSE ?? 0);
    summaryLines.push(`Delta vs baseline: DANGEROUS_FP ${b.DANGEROUS_FP ?? 0} -> ${c.DANGEROUS_FP ?? 0}, EXACT+CLOSE ${ec(b)} -> ${ec(c)}, SAFE_FALLBACK ${b.SAFE_FALLBACK ?? 0} -> ${c.SAFE_FALLBACK ?? 0}`);
  }
  if (saveBaseline) fs.writeFileSync(baselinePath, `${JSON.stringify(summary, null, 2)}\n`);

  const failures = results.filter((r) => !['EXACT', 'SAFE_REJECT'].includes(r.status) || r.printedStatus === 'WRONG');
  const cell = (v) => String(v ?? '-').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 160);
  const failureTable = failures.length
    ? ['| id | bucket | type | status | printed | predicted | gt | diff | ms | rawText (start) |', '|---|---|---|---|---|---|---|---|---|---|',
      ...failures.map((r) => `| ${cell(r.id)} | ${cell(r.bucket)} | ${cell(r.type)} | ${cell(r.status)} | ${cell(r.printedStatus)} | ${r.predictedKh ?? '-'} | ${r.gtKh ?? '-'} | ${r.diff ?? '-'} | ${r.ms ?? '-'} | ${cell(r.rawText)} |`)].join('\n')
    : 'None — every item was EXACT or SAFE_REJECT.';
  const report = [
    '# OCR Benchmark (OFF labels, production path in Chrome)', '',
    `- Generated: ${new Date().toISOString()}`,
    '- Path: runOcr() in src/lib/core/ml/ocr.ts',
    '- status: against Open Food Facts; printed: against printed-labels.json where Open Food Facts differs from the pack',
    `- Workers: ${workersCount}`,
    `- Items: ${results.length}`, '', '## Summary', '', '```', ...summaryLines, '```', '',
    `## Failures / edge cases (${failures.length})`, '', failureTable, '',
    'Full per-item rawText excerpts (1200 chars), warnings and timings: `results.json`.', '',
  ].join('\n');

  fs.writeFileSync(path.join(benchDir, 'results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), workers: workersCount, summary, items: results }, null, 2));
  fs.writeFileSync(path.join(benchDir, 'report.md'), report);
  console.log('\n[bench:ocr] Summary');
  for (const line of summaryLines) console.log(`  ${line}`);
  console.log(`[bench:ocr] Workers: ${workersCount}`);
  if (saveBaseline) console.log(`[bench:ocr] Saved baseline to ${path.relative(rootDir, baselinePath)}`);
  console.log(`[bench:ocr] Wrote ${path.relative(rootDir, path.join(benchDir, 'results.json'))} and report.md`);
}

main().catch((err) => { console.error('[bench:ocr] Failed:', err); process.exit(1); });
