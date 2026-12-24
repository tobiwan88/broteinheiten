import { editDistance, layoutRows, type OcrWord } from './tableLayout.ts';
import { nutrientOf } from './tableNutrients.ts';

export type LabelScript = 'latin' | 'cyrillic' | 'unclear';

/** Letters that exist in only one of the alphabets; "а" and "a" say nothing. */
const CYRILLIC_ONLY = /[бвгджзийклмнптфцчшщъыьэюяіїєґқңғүұөһ]/giu;
const LATIN_ONLY = /[bdfghijklmnqrstuvwzäöüßàâçéèêëîïôûñčšžłęąśćź]/giu;
const MIN_LETTERS = 8;

const countCyrillic = (text: string): number => text.match(CYRILLIC_ONLY)?.length ?? 0;

/** Whether there is Cyrillic text, beyond single misread letters. */
export const hasCyrillic = (text: string): boolean => countCyrillic(text) >= MIN_LETTERS;

/** Alphabet of a label from a sample of its lines. */
export function detectScript(lines: string[]): LabelScript {
  const text = lines.join('\n');
  const cyrillic = countCyrillic(text);
  const latin = text.match(LATIN_ONLY)?.length ?? 0;
  if (cyrillic + latin < MIN_LETTERS) return 'unclear';
  return cyrillic >= latin ? 'cyrillic' : 'latin';
}

/**
 * Names on Russian, Ukrainian, Belarusian and Bulgarian labels, each under a name the table reader
 * knows. That way it needs no second vocabulary, which would also change what Tesseract finds.
 */
const NAMES: Record<string, string[]> = {
  kohlenhydrate: [
    'углеводы',
    'углеводов',
    'углевод',
    'вуглеводи',
    'вуглеводів',
    'въглехидрати',
    'вугляводы',
  ],
  zucker: ['сахара', 'сахаров', 'сахар', 'цукри', 'цукрів', 'захари', 'захар'],
  // "иры": the recognizer loses the "Ж" of "Жиры"
  fett: ['жиры', 'иры', 'жиров', 'жири', 'жирів', 'мазнини', 'тлушчы'],
  fat: ['жир'],
  protein: [
    'белки',
    'белков',
    'белок',
    'білки',
    'білків',
    'белтъци',
    'белтъчини',
    'протеини',
    'бялкі',
  ],
  ballaststoffe: ['волокна', 'клетчатка', 'клетчатки', 'клітковина', 'влакнини'],
  energie: [
    'энергетическая',
    'калорийность',
    'калорийности',
    'энергия',
    'енергетична',
    'калорійність',
    'енергийна',
    'енергия',
  ],
  gesättigte: ['насыщенные', 'насыщенных', 'насичені', 'наситени', 'ненасыщенные', 'трансжиров'],
  salt: ['соль', 'соли', 'сіль', 'сол', 'натрий'],
  nährwerte: ['пищевая', 'ценность', 'поживна', 'цінність', 'хранителна', 'стойност'],
};

/** Latin letters that a Cyrillic word may contain because they look the same. */
const LOOKALIKES: Record<string, string> = {
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  i: 'і',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
};

/** Allows as many misread letters as the table reader does for Latin names. */
function translateName(part: string): string {
  const name = part.toLowerCase().replace(/[a-z]/g, (letter) => LOOKALIKES[letter] ?? letter);
  let best = part;
  let bestDistance = Infinity;
  for (const [latin, cyrillic] of Object.entries(NAMES)) {
    for (const known of cyrillic) {
      const allowed = known.length <= 4 ? 0 : Math.ceil(known.length / 5);
      if (Math.abs(known.length - name.length) > allowed) continue;
      const distance = editDistance(name, known);
      if (distance <= allowed && distance < bestDistance) {
        best = latin;
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** Puts nutrient names and units of a Cyrillic label into Latin ones; other words stay. */
export function translateTableText(text: string): string {
  return text
    .replace(/[кk][кk][аa][лl]/giu, 'kcal')
    .replace(/(?<=\d[\d.,Оо]*)[Оо]|(?<!\p{L})[Оо](?=[.,]?\d)/gu, '0')
    .replace(/(?<=\d\s*|^)(?:гр|г|r)\.?(?!\p{L})/gu, 'g')
    .replace(/(?<=\d\s*|^)мл\.?(?!\p{L})/gu, 'ml')
    .replace(/[\p{L}]+/gu, (part) =>
      part.length >= 3 && /\p{Script=Cyrillic}/u.test(part) ? translateName(part) : part
    );
}

/** "Углеводы: 15,8 г; калорийность: 63,2 ккал": which number belongs to which name is open. */
function isRunningText(row: OcrWord[]): boolean {
  const kinds = new Set(row.map(({ text }) => nutrientOf(text)));
  kinds.delete('other');
  kinds.delete(undefined);
  // "Углеводы, из них сахара" is one name
  if (kinds.has('carbs')) kinds.delete('sugar');
  return kinds.size > 1;
}

/**
 * Prepares the words of a Cyrillic label for the table reader. Many of these labels list their
 * values in sentences, which the reader would take for table rows; those lines are left out.
 */
export function translateTableWords(words: OcrWord[]): OcrWord[] {
  const translated = words.map((word) => ({ ...word, text: translateTableText(word.text) }));
  const running = new Set(layoutRows(translated).filter(isRunningText).flat());
  return translated.filter((word) => !running.has(word));
}
