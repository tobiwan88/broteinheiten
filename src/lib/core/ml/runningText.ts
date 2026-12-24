/**
 * Nutrition values in running text, as most Russian labels print them: "белки – 5,4 г, жиры – 25,5 г,
 * углеводы – 36,6 г ... 397,5 ккал". Nothing in such a sentence proves which number belongs to which
 * name, so a value counts only if fat, protein and carbohydrates add up to the stated energy.
 */

export interface RunningTextValue {
  khPer100g: number;
  kcalPer100g: number;
  isLiquid: boolean;
}

/** Name, then at most a few signs, "г", "не менее" or a second language, then the number */
const after = (names: string): RegExp =>
  new RegExp(
    `(?<!\\p{L})(?:${names})(?!\\p{L})[^\\d;%]{0,28}?(\\d{1,3}(?:[.,]\\d{1,2})?)(?![\\d.,]*\\d)\\s*(%|ккал|кдж|мг|m?g|г|r|9)?`,
    'giu'
  );
const CARBS = after('углевод(?:ы|ов|а)?|вуглевод(?:и|ів)|въглехидрати|көмірсу(?:лар)?|көмірсутектер');
const FAT = after('жир(?:ы|ов|а|и|ів|у)?|мазнини|майлар|май');
const PROTEIN = after('бел(?:ки|ков|ок|ка)|біл(?:ки|ків|ок)|белтъ(?:ци|чини)|протеини|ақуыз(?:дар)?');
const FIBER = after('клетчатка|пищевые волокна|клітковина|харчові волокна|влакнини');
const KCAL = /(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:к?кал|kcal|ккaл)/giu;
const PER_100_G = /(?<!\d)100\s*(?:гр?(?!\p{L})|g(?!\p{L})|r(?!\p{L}))/iu;
const PER_100_ML = /(?<!\d)100\s*(?:мл|ml)(?!\p{L})/iu;
const OTHER_UNITS = new Set(['%', 'ккал', 'кдж', 'мг', 'mg']);
/** Latin letters that stand for the Cyrillic ones they look like */
const LOOKALIKES: Record<string, string> = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', b: 'в' };

const toNumber = (text: string): number => Number(text.replace(',', '.'));

function normalize(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/(?<=\d)\s*,\s*(?=\d)/g, ',')
    .replace(/(?<=[\s–-])[OО](?=\s?[гr;,])/g, '0')
    .replace(/[a-z](?=[а-я])|(?<=[а-я])[a-z]/giu, (c) => LOOKALIKES[c.toLowerCase()] ?? c);
}

const amounts = (text: string, name: RegExp): number[] =>
  [...text.matchAll(name)]
    .filter((match) => !OTHER_UNITS.has(match[2]?.toLowerCase() ?? ''))
    .map((match) => toNumber(match[1] ?? ''))
    .filter((value) => value <= 100);

function readText(raw: string): RunningTextValue[] {
  const text = normalize(raw);
  const isLiquid = PER_100_ML.test(text);
  // Without a basis, or with two, the numbers could be per portion or for another state of the food
  if (isLiquid === PER_100_G.test(text)) return [];
  const energies = [...text.matchAll(KCAL)].map((m) => toNumber(m[1] ?? '')).filter((v) => v <= 900);
  const fat = amounts(text, FAT);
  const protein = amounts(text, PROTEIN);
  // Sugar and the like carry neither fat nor protein, but then the text must not name them at all
  const onlyCarbs = fat.length === 0 && protein.length === 0;
  if (onlyCarbs && /жир|бел[ко]|білк/iu.test(text)) return [];
  const fibers = [0, ...amounts(text, FIBER)];
  const found: RunningTextValue[] = [];
  for (const kcal of energies)
    for (const carbs of amounts(text, CARBS))
      for (const f of fat.length ? fat : [0])
        for (const p of protein.length ? protein : [0])
          for (const fiber of fibers) {
            if ((onlyCarbs && carbs < 3) || carbs + f + p > 101) continue;
            const energy = 4 * carbs + 9 * f + 4 * p + 2 * fiber;
            if (Math.abs(energy - kcal) <= Math.max(3, kcal * 0.03)) {
              found.push({ khPer100g: carbs, kcalPer100g: kcal, isLiquid });
            }
          }
  return found;
}

/** The one value that the readings of a label prove, if they do not prove different ones. */
export function readRunningText(texts: Iterable<string>): RunningTextValue | undefined {
  const found = [...texts].flatMap(readText);
  const [first] = found;
  return found.every(({ khPer100g }) => khPer100g === first?.khPer100g) ? first : undefined;
}
