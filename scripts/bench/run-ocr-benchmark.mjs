// OCR benchmark over OFF labels (.cache/off-bench/manifest.json). Uses the EXACT production
// parser + config from src/lib/core/ml/ocr.ts: deu+eng, OEM.LSTM_ONLY, local static/tessdata, gzip.
// Run `npm run bench:ocr:fetch` first, then `npm run bench:ocr` (add `--smoke` for a 1-image check,
// `--workers=4` to run items on a pool of concurrent tesseract.js workers).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorker, OEM } from 'tesseract.js';
import { parseNutritionText } from '../../src/lib/core/ml/nutritionParser.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const benchDir = path.join(rootDir, '.cache', 'off-bench');
const manifestPath = path.join(benchDir, 'manifest.json');
const smoke = process.argv.includes('--smoke');
const psmArg = process.argv.find((a) => a.startsWith('--psm='));
const psm = psmArg ? psmArg.slice('--psm='.length) : null;
const workersArg = process.argv.find((a) => a.startsWith('--workers='));
const workersCount = workersArg ? Number(workersArg.slice('--workers='.length)) : 1;
const saveBaseline = process.argv.includes('--save-baseline');
const baselinePath = path.join(benchDir, 'baseline.json');
if (psm !== null && !/^\d+$/.test(psm)) { console.error(`[bench:ocr] Invalid --psm value: ${psm} (expected e.g. --psm=6)`); process.exit(1); }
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

function summarize(list) {
  const statuses = {};
  for (const r of list) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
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

async function recognizeItem(worker, item) {
  const base = { id: item.id, type: item.type, bucket: item.bucket, image: item.image ?? null, gtKh: item.gtKh ?? null, expectedLiquid: item.expectedLiquid ?? null };
  try {
    const started = performance.now();
    const { data } = await worker.recognize(resolveImage(item.image));
    const parsed = parseNutritionText(data.text ?? '');
    return {
      ...base,
      status: classify(item.type, parsed.khPer100g, item.gtKh),
      predictedKh: parsed.khPer100g ?? null,
      diff: parsed.khPer100g !== undefined && item.gtKh !== undefined ? round1(parsed.khPer100g - item.gtKh) : null,
      isLiquid: parsed.isLiquid === true,
      warnings: parsed.warnings,
      ms: Math.round(performance.now() - started),
      rawText: (data.text ?? '').slice(0, 1200),
    };
  } catch (err) {
    return { ...base, status: 'ERROR', predictedKh: null, diff: null, isLiquid: false, warnings: [String(err?.message ?? err)], ms: null, rawText: '' };
  }
}

async function main() {
  const items = loadItems();
  fs.mkdirSync(benchDir, { recursive: true });
  const results = new Array(items.length);
  const workers = [];
  try {
    const created = await Promise.all(
      Array.from({ length: workersCount }, async () => {
        const worker = await createWorker('deu+eng', OEM.LSTM_ONLY, {
          langPath: path.join(rootDir, 'static', 'tessdata'),
          gzip: true,
          cacheMethod: 'none',
        });
        if (psm !== null) await worker.setParameters({ tessedit_pageseg_mode: String(psm) });
        workers.push(worker);
        return worker;
      }),
    );
    let next = 0;
    let done = 0;
    const runPool = async (worker) => {
      while (true) {
        const i = next++;
        if (i >= items.length) return;
        const r = await recognizeItem(worker, items[i]);
        results[i] = r;
        done++;
        console.log(`[${done}/${items.length}] ${r.id} (${r.bucket}/${r.type}) -> ${r.status} (${r.ms ?? '-'} ms)`);
      }
    };
    await Promise.all(created.map(runPool));
  } finally {
    await Promise.allSettled(workers.map((w) => w.terminate()));
  }

  const liquidOn = (list) => list.filter((r) => r.isLiquid === (r.expectedLiquid ?? true)).length;
  const drink = results.filter((r) => r.bucket === 'de-drink');
  const liquidKnown = results.filter((r) => r.expectedLiquid !== null);
  const drinkCorrect = liquidOn(drink);
  const summary = {
    overall: summarize(results),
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

  const failures = results.filter((r) => !['EXACT', 'SAFE_REJECT'].includes(r.status));
  const cell = (v) => String(v ?? '-').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 160);
  const failureTable = failures.length
    ? ['| id | bucket | type | status | predicted | gt | diff | ms | rawText (start) |', '|---|---|---|---|---|---|---|---|---|',
      ...failures.map((r) => `| ${cell(r.id)} | ${cell(r.bucket)} | ${cell(r.type)} | ${cell(r.status)} | ${r.predictedKh ?? '-'} | ${r.gtKh ?? '-'} | ${r.diff ?? '-'} | ${r.ms ?? '-'} | ${cell(r.rawText)} |`)].join('\n')
    : 'None — every item was EXACT or SAFE_REJECT.';
  const report = [
    '# OCR Benchmark (OFF labels, production parser + deu+eng LSTM)', '',
    `- Generated: ${new Date().toISOString()}`,
    '- Parser: src/lib/core/ml/nutritionParser.ts | Tesseract: deu+eng, OEM.LSTM_ONLY, static/tessdata (gzip), cacheMethod=none',
    `- PSM: ${psm ?? 'default (3)'}${psm ? ' (via --psm)' : ' (tesseract default)'}`,
    `- Workers: ${workersCount}`,
    `- Items: ${results.length}`, '', '## Summary', '', '```', ...summaryLines, '```', '',
    `## Failures / edge cases (${failures.length})`, '', failureTable, '',
    'Full per-item rawText excerpts (1200 chars), warnings and timings: `results.json`.', '',
  ].join('\n');

  fs.writeFileSync(path.join(benchDir, 'results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), psm: psm ? Number(psm) : null, workers: workersCount, summary, items: results }, null, 2));
  fs.writeFileSync(path.join(benchDir, 'report.md'), report);
  console.log('\n[bench:ocr] Summary');
  for (const line of summaryLines) console.log(`  ${line}`);
  console.log(`[bench:ocr] PSM: ${psm ?? 'default (3)'}`);
  console.log(`[bench:ocr] Workers: ${workersCount}`);
  if (saveBaseline) console.log(`[bench:ocr] Saved baseline to ${path.relative(rootDir, baselinePath)}`);
  console.log(`[bench:ocr] Wrote ${path.relative(rootDir, path.join(benchDir, 'results.json'))} and report.md`);
}

main().catch((err) => { console.error('[bench:ocr] Failed:', err); process.exit(1); });
