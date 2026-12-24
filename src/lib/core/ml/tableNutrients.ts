import { editDistance, type OcrWord } from './tableLayout.ts';

export type Nutrient = 'carbs' | 'sugar' | 'fat' | 'protein' | 'fiber' | 'kcal';
export type RowKind = Nutrient | 'other';

/** Names on labels sold in Germany; prefixes shared by several languages are listed once. */
const NAMES: Record<RowKind, string[]> = {
  carbs: [
    'kohlenhydrate',
    'carbohydrate',
    'carbohydrates',
    'koolhydraten',
    'glucides',
    'carboidrati',
    'carbono',
    'kulhydrat',
    'karbohydrat',
    'kolhydrat',
    'kolhydrater',
    'węglowodany',
    'karbohydrater',
    'kulhydrater',
    'hiilihydraatteja',
    'hiilihydraattia',
    'ogljikovi',
    'ugljikohidrati',
    'ugljeni',
    'sacharidy',
    'szénhidrát',
    'углеводы',
  ],
  sugar: [
    'zucker',
    'sugars',
    'sugar',
    'sucres',
    'suikers',
    'zuccheri',
    'azúcares',
    'açúcares',
    'cukry',
    'cukrów',
    'sukkerarter',
    'sockerarter',
    'sladkorji',
    'šećeri',
    'сахара',
  ],
  fat: [
    'fett',
    'fat',
    'grasses',
    'vetten',
    'grassi',
    'grasas',
    'lípidos',
    'tłuszcz',
    'maščobe',
    'жиры',
  ],
  protein: [
    'eiweiß',
    'eiweiss',
    'eiweib',
    'protein',
    'proteins',
    'protéines',
    'proteine',
    'proteínas',
    'eiwitten',
    'białko',
    'beljakovine',
    'белки',
  ],
  fiber: [
    'ballaststoffe',
    'fibres',
    'fibre',
    'fiber',
    'fibra',
    'alimentaires',
    'vezels',
    'błonnik',
  ],
  kcal: ['energie', 'energy', 'énergie', 'brennwert', 'energia', 'энергетическая'],
  other: [
    'salz',
    'salt',
    'zout',
    'gesättigte',
    'fettsäuren',
    'saturates',
    'saturés',
    'saturi',
    'verzadigde',
    'referenzmenge',
    'reference',
    'erwachsenen',
    'enthält',
    'portionen',
    'vitamine',
    'calcium',
  ],
};
const EXACT_ONLY_LENGTH = 4;

/** What a single word names, tolerating misread letters. */
export function nutrientOf(text: string): RowKind | undefined {
  for (const part of text.toLowerCase().split(/[^\p{L}]+/u)) {
    if (part.length < 3) continue;
    let best: RowKind | undefined;
    let bestDistance = Infinity;
    for (const [kind, names] of Object.entries(NAMES) as [RowKind, string[]][]) {
      for (const name of names) {
        const allowed = name.length <= EXACT_ONLY_LENGTH ? 0 : Math.ceil(name.length / 5);
        if (Math.abs(name.length - part.length) > allowed) continue;
        const distance = editDistance(part, name);
        if (distance <= allowed && distance < bestDistance) {
          best = kind;
          bestDistance = distance;
        }
      }
    }
    if (best) return best;
  }
  return undefined;
}

/** A line of the table that names a nutrient, with the point where its values may start. */
export interface NutrientRow {
  kind: RowKind;
  row: OcrWord[];
  x: number;
  y: number;
}

/** Finds the rows (`layoutRows`) that name a nutrient, tolerating misread letters. */
export function findNutrientRows(rows: OcrWord[][]): NutrientRow[] {
  const found: NutrientRow[] = [];
  /** Line without any letters, right below the last named one */
  let numbers: OcrWord[] | undefined;
  for (const row of rows) {
    let kind: RowKind | undefined;
    let end: OcrWord | undefined;
    for (const word of row) {
      const own = nutrientOf(word.text);
      // The first name counts: "Fett, davon gesättigte Fettsäuren" belongs to the saturates
      if (own && (kind === undefined || own === 'other' || (kind === 'carbs' && own === 'sugar'))) {
        kind = own;
      }
      const isName = own !== undefined || (/\p{L}{3}/u.test(word.text) && !/\d/.test(word.text));
      if (isName) end = word;
    }
    if (kind && end) {
      const first = numbers?.[0];
      // Values centered between the two lines of a long name
      if (numbers && first && found.at(-1)?.kind === kind) {
        found.push({ kind, row: numbers, x: first.x0, y: (first.y0 + first.y1) / 2 });
      }
      found.push({ kind, row, x: end.x1, y: (end.y0 + end.y1) / 2 });
    }
    numbers = end ? undefined : row;
  }
  return found;
}
