// Automatic script choice, composed from separate runs: script pass -> matching reader -> (retry) other reader.
//   node scripts/bench/ppocr/evaluate-routes.mjs <script tag> <cyrillic tag> <latin tag,latin tag...> [--strict] [--prose]
// Table names in Cyrillic need the run with the extended app copy, see add-cyrillic-names.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProse } from './prose.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const json = (file) => JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8'));
const [scriptTag, cyrTag, latinTags] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const strict = process.argv.includes('--strict');
const prose = process.argv.includes('--prose');
const load = (tag) => json(`.cache/ppocr-results/${tag}.json`).items.map((r) => [`${r.set}/${r.id}`, r]);
const cyrillic = new Map(load(cyrTag));
const latin = new Map(latinTags.split(',').flatMap(load));
const printed = { ...json('scripts/bench/printed-labels.json').khPer100g, ...json('scripts/bench/ppocr/printed-values.json').khPer100g };
const manifests = {};
const truth = ({ set, id }) => {
  manifests[set] ??= new Map(json(`.cache/${set === 'main' ? 'off-bench' : `off-bench-${set}`}/manifest.json`).items.map((i) => [i.id, i]));
  if (id in printed) return printed[id];
  const item = manifests[set].get(id);
  return item.type === 'ingredients' ? null : item.groundTruth.carbohydrates100g;
};
const value = (r) => {
  if (!r) return undefined;
  if (r.kh != null && !(strict && r.support !== 'table')) return r.kh;
  const found = new Set(prose ? (r.texts ?? []).map(readProse).filter((v) => v !== null) : []);
  return found.size === 1 ? [...found][0] : null;
};
const table = {};
let unmeasured = 0;
for (const [key, item] of load(scriptTag)) {
  const { cyrillic: c, latin: l } = item.scripts;
  const isCyrillic = c + l >= 8 && c / (c + l) >= 0.5;
  const c1 = value(cyrillic.get(key)), l1 = value(latin.get(key));
  const [first, second] = isCyrillic ? [c1, l1] : [l1, c1];
  if (first === undefined || second === undefined && first === null) unmeasured++;
  const kh = truth(item);
  const group = ['ru', 'layout-cyr'].includes(item.set) ? 'russian sets' : 'latin sets';
  for (const [name, v] of Object.entries({ 'always Latin': l1, 'one pass': first, 'with retry': first ?? second })) {
    const row = ((table[group] ??= {})[name] ??= { correct: 0, wrong: 0, none: 0 });
    row[v == null ? 'none' : kh != null && Math.abs(v - kh) <= 0.5 ? 'correct' : 'wrong']++;
  }
}
for (const [group, rows] of Object.entries(table)) for (const [name, n] of Object.entries(rows)) console.log(group.padEnd(13), name.padEnd(13), JSON.stringify(n));
console.log(`${unmeasured} photos where a needed reader was not run (counted as none)`);
