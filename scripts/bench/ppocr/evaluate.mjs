// Compares and combines the results of run.mjs.
//   node scripts/bench/ppocr/evaluate.mjs <reader A tag> <reader B tag> [--sets=a,b] [--list]
// A: today's reader, B: second reader. Reference: value printed on the pack (printed-*.json), else the manifest's.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProse } from './prose.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const tags = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const only = process.argv.find((a) => a.startsWith('--sets='))?.slice(7).split(',');
// Of reader B, only values the table itself proves (columns or energy balance), no plain-text readings
const strict = process.argv.includes('--strict');
// --guarded: also no value when a line next to the carbohydrates holds nothing but a number. On curved
// packs values slip into the next row, and such a line is what is left over.
const guarded = process.argv.includes('--guarded');
const CARBS = /kohlenh|glucid|carbo|w[ęe]glo|sachar|углев|вуглев|хидрат/i;
const BARE_NUMBER = /^[<\s]*\d{1,3}([.,]\d{1,2})?\s*[gq98г]?$/i;
const hasSlipped = (r) => (r.texts ?? [r.rawText]).some((text) => {
  const lines = text.split('\n');
  return lines.some((line, i) => CARBS.test(line) && (BARE_NUMBER.test(lines[i - 1] ?? '') || BARE_NUMBER.test(lines[i + 1] ?? '')));
});
// --prose: also values from running text that close the energy balance (Russian labels), for both readers
const prose = process.argv.includes('--prose');
const inProse = (r) => {
  const found = new Set((r?.texts ?? []).map(readProse).filter((v) => v !== null));
  return found.size === 1 ? [...found][0] : null;
};
const accepted = (r) => (r && ((strict || guarded) && r.support !== 'table' || guarded && hasSlipped(r)) ? null : r?.kh);
const list = process.argv.includes('--list');
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const optional = (file) => (fs.existsSync(file) ? json(file).khPer100g : {});
const printed = { ...json(path.join(here, '../printed-labels.json')).khPer100g, ...optional(path.join(here, 'printed-values.json')) };

const truths = new Map();
export function truthOf(set, id) {
  if (!truths.has(set)) {
    const dir = set === 'main' ? 'off-bench' : `off-bench-${set}`;
    truths.set(set, new Map(json(path.join(root, '.cache', dir, 'manifest.json')).items.map((i) => [i.id, i])));
  }
  const item = truths.get(set).get(id);
  if (id in printed) return { item, kh: printed[id] };
  return { item, kh: item.type === 'ingredients' ? null : item.groundTruth.carbohydrates100g };
}

const load = (tag) => new Map(json(path.join(root, '.cache/ppocr-results', `${tag}.json`)).items.map((r) => [`${r.set}/${r.id}`, r]));
const [a, b] = tags.map(load);
const keys = [...a.keys()].filter((k) => (!b || b.has(k)) && (!only || only.includes(k.split('/')[0])));
const same = (x, y) => x != null && y != null && Math.abs(x - y) <= 0.2 + 1e-9;
const strategies = {
  [`A ${tags[0]}`]: (x) => x,
  ...(b && {
    [`B ${tags[1]}`]: (_, y) => y,
    'only if A = B': (x, y) => (same(x, y) ? x : null),
    'A, else B': (x, y) => x ?? y,
    'A or B, none if they differ': (x, y) => (x != null && y != null && !same(x, y) ? null : x ?? y),
  }),
};
const wrongs = {};
console.log(`${keys.length} photos`);
for (const [name, pick] of Object.entries(strategies)) {
  const n = { correct: 0, wrong: 0, none: 0 };
  wrongs[name] = [];
  for (const key of keys) {
    const ra = a.get(key), rb = b?.get(key);
    const value = pick(ra.kh ?? (prose ? inProse(ra) : null), accepted(rb) ?? (prose ? inProse(rb) : null));
    const { kh } = truthOf(ra.set, ra.id);
    // Unreadable or missing on the photo: every value is wrong
    const verdict = value == null ? 'none' : kh != null && Math.abs(value - kh) <= 0.5 ? 'correct' : 'wrong';
    n[verdict]++;
    if (verdict === 'wrong') wrongs[name].push(`${key} read ${value} expected ${kh}`);
  }
  console.log(`${name.padEnd(48)} correct ${String(n.correct).padStart(4)}  wrong ${String(n.wrong).padStart(3)}  none ${String(n.none).padStart(4)}`);
}
if (list) for (const [name, lines] of Object.entries(wrongs)) console.log(`\n${name}\n  ${lines.join('\n  ')}`);
for (const [tag, r] of tags.map((t, i) => [t, [a, b][i]])) {
  const ms = [...r.values()].map((x) => x.ms).filter(Number.isFinite).sort((x, y) => x - y);
  console.log(`${tag}: median ${ms[ms.length >> 1]} ms, p95 ${ms[Math.floor(ms.length * 0.95)]} ms`);
}
