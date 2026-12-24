// Nutrition values in running text, as most Russian labels print them: "белки – 5,4 г, жиры – 25,5 г,
// углеводы – 36,6 г ... 397,5 ккал". A value counts only if fat, protein and carbohydrates add up to the
// stated energy; nothing else in running text proves which number belongs to which name.
const NUMBER = '(\\d{1,3}(?:[.,]\\d{1,2})?)(?![\\d.,]*\\d)';
/** Name, then at most a few signs, "г", "не менее" or a second language, then the number */
const after = (names) => new RegExp(`(?<!\\p{L})(?:${names})(?!\\p{L})[^\\d;%]{0,28}?${NUMBER}\\s*(%|ккал|кдж|мг|m?g|г|r|9)?`, 'giu');
const NAMES = {
  carbs: after('углевод(?:ы|ов|а)?|вуглевод(?:и|ів)|въглехидрати|көмірсу(?:лар)?|көмірсутектер'),
  fat: after('жир(?:ы|ов|а|и|ів|у)?|мазнини|майлар|май'),
  protein: after('бел(?:ки|ков|ок|ка)|біл(?:ки|ків|ок)|белтъ(?:ци|чини)|протеини|ақуыз(?:дар)?'),
  fiber: after('клетчатка|пищевые волокна|клітковина|харчові волокна|влакнини'),
};
const KCAL = /(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:к?кал|kcal|ккaл)/giu;
const PER_100 = /(?<!\d)100\s*(?:гр?|g|мл|ml|r)(?!\p{L}{4})|(?<!\d)100(?:г|мл)/iu;
const value = (text) => Number(text.replace(',', '.'));

export function readProse(raw) {
  // Letters that look alike come from either alphabet
  const text = raw.replace(/\s+/g, ' ').replace(/(?<=\d)\s*,\s*(?=\d)/g, ',').replace(/(?<=[\s–-])[OО](?=\s?[гr;,])/g, '0')
    .replace(/[a-z](?=[а-я])|(?<=[а-я])[a-z]/giu, (c) => ({ a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', b: 'в' })[c.toLowerCase()] ?? c);
  if (!PER_100.test(text)) return null;
  const read = (regex) => [...text.matchAll(regex)].filter((m) => !['%', 'ккал', 'кдж', 'мг', 'mg'].includes(m[2]?.toLowerCase())).map((m) => value(m[1])).filter((v) => v <= 100);
  const kcals = [...text.matchAll(KCAL)].map((m) => value(m[1])).filter((v) => v <= 900);
  const [carbs, fat, protein, fiber] = [NAMES.carbs, NAMES.fat, NAMES.protein, NAMES.fiber].map(read);
  const found = new Set();
  for (const kcal of kcals) for (const c of carbs) for (const f of fat.length ? fat : [0]) for (const p of protein.length ? protein : [0]) for (const b of [0, ...fiber]) {
    if (!fat.length && !protein.length && (c < 3 || /жир|бел[ко]|білк/iu.test(text))) continue;
    if (c + f + p > 101) continue;
    if (Math.abs(4 * c + 9 * f + 4 * p + 2 * b - kcal) <= Math.max(3, kcal * 0.03)) found.add(c);
  }
  return found.size === 1 ? [...found][0] : null;
}
