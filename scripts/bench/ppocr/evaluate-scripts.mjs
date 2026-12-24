// How well `run.mjs --reader=script:...` tells Latin from Cyrillic labels.
//   node scripts/bench/ppocr/evaluate-scripts.mjs <tag> [share of Cyrillic letters, default 0.5]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const json = (file) => JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8'));
const labels = json('scripts/bench/ppocr/script-labels.json');
const threshold = Number(process.argv[3] ?? 0.5);
const truth = ({ set, id }) => {
  const code = id.split('-')[0];
  const listed = ['latin', 'mixed', 'other'].find((kind) => labels[kind].includes(code));
  // Not listed: layout-cyr names the values in both scripts, the German sets are Latin
  return listed ?? { ru: 'cyrillic', 'layout-cyr': 'mixed' }[set] ?? 'latin';
};
const table = {};
for (const item of json(`.cache/ppocr-results/${process.argv[2]}.json`).items) {
  const { cyrillic, latin } = item.scripts;
  const total = cyrillic + latin;
  const found = total < 8 ? 'too little text' : cyrillic / total >= threshold ? 'cyrillic' : 'latin';
  const kind = truth(item);
  ((table[kind] ??= {})[found] ??= []).push(item);
}
for (const [kind, row] of Object.entries(table)) console.log(kind.padEnd(9), Object.entries(row).map(([k, v]) => `${k} ${v.length}`).join(', '));
for (const [kind, other] of [['latin', 'cyrillic'], ['cyrillic', 'latin'], ['latin', 'too little text'], ['cyrillic', 'too little text']]) {
  for (const item of table[kind]?.[other] ?? []) console.log(`${kind} taken for ${other}: ${item.set}/${item.id} ${JSON.stringify(item.scripts)} ${item.text.slice(0, 90)}`);
}
