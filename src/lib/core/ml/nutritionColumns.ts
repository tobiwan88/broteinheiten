import { round1 } from '../be/calculator.ts';
import { parseOcrNumber, type OcrCell } from './ocrNumbers.ts';

/** Portionsgröße laut Etikett. */
export interface Serving {
  amount: number;
  unit: 'g' | 'ml';
}

/**
 * Bezug der Wertspalten einer Zeile:
 * - `per100`: 100-g-Spalte zuerst, `per100-only`: nur 100 g genannt oder gar kein Bezug lesbar
 * - `serving`: Portion zuerst, danach 100 g, `serving-only`: nur Portionsbezug
 * - `ambiguous`: Portion genannt, aber nicht als Spaltenkopf erkennbar
 * - `two-bases`: 100-g- und 100-ml-Spalte, z. B. Pulver und zubereitet
 */
export type Columns =
  | 'per100'
  | 'per100-only'
  | 'serving'
  | 'serving-only'
  | 'ambiguous'
  | 'two-bases';

export interface ResolvedRow {
  per100?: number;
  perServing?: number;
  /** Gedruckter Portionswert widerspricht der gelesenen Portionsgröße (z. B. "167 g" statt "16,7 g"). */
  servingMismatch?: true;
  /** Die gedruckte Portionsspalte bestätigt den Wert je 100 g. */
  confirmed?: true;
}

const PER_WORD = '(?:(?<!\\p{L})(?:pro|per|je|pour|par|por|na|на|в)(?!\\p{L}))';
const HUNDRED = '(?<![\\d.,])1[0Oo]{2}';
const MASS_UNIT = '(?:gramm?|grams?|gr\\.?|гр\\.?|[gqг])';
const VOLUME_UNIT = '(?:m[lI1|]|мл)';
/** Hinter "100" ist auch ein abgeschnittenes "m" eindeutig Milliliter. */
const HUNDRED_ML = `${HUNDRED}\\s*(?:m[lI1|]?|мл)(?!\\p{L})`;
const SERVING_WORD = '(?:porti[o0]n(?!en)|serving(?!s|\\s*suggestion)|порци[яюией])';
const PIECE_WORD =
  '(?:riegel|st[üu]ck|scheibe|becher|packung|t[üu]te|keks|glas|flasche|dose|bar|piece|slice|шт\\.?|штук[аи]?)';

const PER_100_REGEX = new RegExp(
  `${HUNDRED}\\s*(?:${MASS_UNIT}|9)(?![\\p{L}\\d])|${HUNDRED_ML}|${PER_WORD}\\s*${HUNDRED}(?!\\d|\\s*%)`,
  'iu'
);
export const PER_100_ML_REGEX = new RegExp(HUNDRED_ML, 'iu');
const PER_WORD_100_REGEX = new RegExp(`${PER_WORD}\\s*${HUNDRED}(?!\\d|\\s*%)`, 'iu');
const SLASH_100_REGEX = new RegExp(`/\\s*${HUNDRED}(?!\\d|\\s*%)`, 'u');
const PER_SERVING_REGEX = new RegExp(
  `(?:${PER_WORD}|/)\\s*(?:1\\s*|eine[rn]?\\s+|одну\\s+)?(?:${SERVING_WORD}(?!\\s*size)|${PIECE_WORD}(?!\\p{L}))`,
  'iu'
);
/** "je Tasse", "pro 1/2 Pizza": großgeschriebenes Wort hinter dem Bezugswort, auch ohne bekannte Größe. */
const PER_NOUN_REGEX =
  /(?<!\p{L})(?:[Jj]e|JE|[Pp]ro|PRO|[Pp]er|PER)\s+(?:(?:\d{1,2}(?:\s*\/\s*\d{1,2})?|[½¼¾⅓⅔]|(?:ein|halbe?)[ers]*)\s+)?(?!Nähr|Durchs|Gramm|Tag(?!\p{L}))\p{Lu}\p{L}{2,}/u;
const SERVING_WORD_REGEX = new RegExp(SERVING_WORD, 'iu');
const SERVING_NAME_REGEX = new RegExp(
  `porti[o0]n(?:en|sgr[öo](?:ß|ss)e)?|serving|порци\\p{L}|(?:(?<!\\d)1|${PER_WORD})\\s*${PIECE_WORD}`,
  'iu'
);
const SERVING_SIZE_REGEX = /serving\s*size/i;
const SIZE_DECLARATION_REGEX = /serving\s*size|porti[o0]nsgr|размер\s+порции/i;
const PACKAGE_WEIGHT_REGEX = /netto|net\s*w|f[üu]llmenge|abtropfgewicht|масса\s+нетто/i;
const NUTRIENT_LABEL_REGEX =
  /k[o0]h[l1]enhydrat|carb[o0]?hydrat|total\s+carb|glucides|углев[оo0]д|zucker|sugar|сахар|ballastst|fib(?:er|re)|energi|energy|brennwert|calories|kcal|ккал|(?<!\p{L})(?:fett|fat|total\s+fat)(?!\p{L})|eiwei|protein|salz|жир|белк/iu;
const GLUED_AMOUNT_PREFIX_REGEX =
  /(?:porti[o0]n|serving|порци\p{L}|(?<!\p{L})(?:a|à|ca|je|pro|per))$/iu;
const AMOUNT_REGEX = new RegExp(
  `([0-9OoIl]+(?:[.,][0-9OoIl]+)?)\\s*(?:(${VOLUME_UNIT})|${MASS_UNIT})(?![\\p{L}\\d])`,
  'giu'
);

const HUNDRED_REGEX = new RegExp(HUNDRED, 'u');
const SIZED_LEAD_REGEX = new RegExp(`${PER_WORD}|(?<![\\d.,/])1(?=\\s*\\p{L})`, 'giu');

const PER_100_UNIT_REGEX = new RegExp(
  `(${HUNDRED_ML})|${HUNDRED}\\s*(?:${MASS_UNIT}|9)(?![\\p{L}\\d])`,
  'giu'
);
const PREPARATION_REGEX = /zubereitet|gekocht|prepared|cooked|as\s+sold|pr[ée]par[ée]|приготовл/iu;

interface Amount extends Serving {
  index: number;
  end: number;
}

/** Mengenangaben wie "30 g" / "(250 ml)"; beschädigte, geteilte oder Bereichsangaben entfallen. */
function findAmounts(text: string): Amount[] {
  const amounts: Amount[] = [];
  for (const match of text.matchAll(AMOUNT_REGEX)) {
    const before = text.slice(0, match.index);
    if (/[\d.,]\s?$|\d\s?[-–x×]\s?$/i.test(before) && !/\p{L}\.\s?$/u.test(before)) continue;
    if (/\p{L}$/u.test(before) && !GLUED_AMOUNT_PREFIX_REGEX.test(before)) continue;
    const amount = parseOcrNumber(match[1] ?? '');
    if (amount === undefined || amount <= 0 || amount > 1000) continue;
    amounts.push({
      amount: round1(amount),
      unit: match[2] ? 'ml' : 'g',
      index: match.index,
      end: match.index + match[0].length,
    });
  }
  return amounts;
}

interface SizedServing extends Amount {
  /** Beginn der ganzen Angabe; `end` schließt die Klammer ein */
  start: number;
  /** "1 Riegel = 25 g" erklärt nur die Größe, "je Riegel (25 g)" ist eine Spalte */
  hasPerWord: boolean;
}

/** "je 1/2 Pizza (175 g)", "pro Beutel (40 g)", "1 Tasse = 200 ml": jede Einheit mit genannter Größe. */
function findSizedServing(line: string): SizedServing | undefined {
  for (const { index: start, 0: lead } of line.matchAll(SIZED_LEAD_REGEX)) {
    const from = start + lead.length;
    for (const size of findAmounts(line)) {
      if (size.index < from) continue;
      const gap = line.slice(from, size.index);
      if (gap.length > 40 || /[|;%]/.test(gap) || HUNDRED_REGEX.test(gap)) break;
      if (!/\p{L}{2}/u.test(gap) || !/[(=[]\s*(?:(?:ca|entspricht)\.?\s*)?$/iu.test(gap)) continue;
      if (size.amount === 100 || NUTRIENT_LABEL_REGEX.test(gap)) break;
      const close = /^\s*[)\]]/.exec(line.slice(size.end))?.[0].length ?? 0;
      return { ...size, start, end: size.end + close, hasPerWord: lead !== '1' };
    }
  }
  return undefined;
}

/** Teil einer Zeile vor dem ersten Nährstoffnamen, also ohne Messwerte. */
function headerPart(line: string): string {
  const index = line.search(NUTRIENT_LABEL_REGEX);
  return index < 0 ? line : line.slice(0, index);
}

/** Position der 100-g/ml-Angabe; "/100" ohne Einheit zählt nur vor Nährstoffnamen ("kJ/100 kcal"). */
function findPer100(line: string): number {
  if (PACKAGE_WEIGHT_REGEX.test(line)) return -1;
  const header = headerPart(line);
  const inHeader = header.search(PER_100_REGEX);
  if (inHeader >= 0) return inHeader;
  const slash = header.search(SLASH_100_REGEX);
  if (slash >= 0) return slash;
  return line.search(PER_WORD_100_REGEX);
}

/** Größenspalte wie "pro 30 g", "/50g" oder "100 ml | 250 ml". */
function findSizeColumn(line: string): Amount | undefined {
  if (PACKAGE_WEIGHT_REGEX.test(line)) return undefined;
  const header = headerPart(line);
  const besideHundred = findPer100(line) >= 0;
  return findAmounts(header).find(({ amount, index, end }) => {
    if (amount === 100) return false;
    const before = header.slice(0, index);
    return (
      new RegExp(`${PER_WORD}\\s*$`, 'iu').test(before) ||
      /^[\s|/]*1[0Oo]{2}(?!\d)/.test(header.slice(end)) ||
      (besideHundred && (/[|/:]\s*$/.test(before) || /(?:^|100\s*(?:g|ml?))\s*$/i.test(before)))
    );
  });
}

export function mentionsPer100(lines: string[]): boolean {
  return lines.some((line) => findPer100(line) >= 0);
}

export function findServing(lines: string[]): Serving | undefined {
  const pick = ({ amount, unit }: Amount): Serving => ({ amount, unit });

  for (const line of lines) {
    const header = headerPart(line);
    const name = SERVING_NAME_REGEX.exec(header);
    if (!name) continue;
    const nameEnd = name.index + name[0].length;
    const amounts = findAmounts(header);
    const after = amounts.find(({ index }) => index >= nameEnd);
    if (after && after.amount !== 100) {
      const gap = header.slice(nameEnd, after.index);
      if (gap.length <= 40 && !/enth|contain|содерж/i.test(gap)) return pick(after);
    }
    // "per 25g serving", "30 g Portion"
    const before = amounts.find(
      ({ end, amount }) =>
        amount !== 100 && end <= name.index && /^[\s-]*$/.test(header.slice(end, name.index))
    );
    if (before) return pick(before);
  }
  for (const line of lines) {
    const column = findSizedServing(line) ?? findSizeColumn(line);
    if (column) return pick(column);
  }
  return undefined;
}

function findPerServing(line: string): number {
  const sized = findSizedServing(line);
  const found = [
    line.search(PER_SERVING_REGEX),
    sized && (sized.hasPerWord || findPer100(line) >= 0) ? sized.start : -1,
    headerPart(line).search(PER_NOUN_REGEX),
  ].filter((at) => at >= 0);
  return found.length > 0 ? Math.min(...found) : -1;
}

/** Bestimmt aus den Kopfzeilen, worauf sich die Werte der Zeile `row` beziehen. */
export function readColumns(lines: string[], row: number): Columns {
  let hundred: number | undefined;
  let serving: number | undefined;
  let bareServing = false;
  let nutrientsSinceHeader = false;

  for (let i = 0; i <= row; i++) {
    const line = lines[i] ?? '';
    const hundredAt = findPer100(line);
    const sizeAt = findSizeColumn(line)?.index ?? -1;
    const perServingAt = findPerServing(line);
    const wordAt = SIZE_DECLARATION_REGEX.test(line)
      ? -1
      : headerPart(line).search(SERVING_WORD_REGEX);
    const servingAts = [perServingAt, sizeAt, hundredAt >= 0 ? wordAt : -1].filter((at) => at >= 0);

    if (hundredAt < 0 && servingAts.length === 0) {
      if (wordAt >= 0) bareServing = true;
      if (NUTRIENT_LABEL_REGEX.test(line)) nutrientsSinceHeader = true;
      continue;
    }
    // Neuer Kopf unter bereits gelesenen Werten oder Kopf mit beiden Spalten: ersetzt den alten
    if (nutrientsSinceHeader || (hundredAt >= 0 && servingAts.length > 0)) {
      hundred = undefined;
      serving = undefined;
      nutrientsSinceHeader = false;
    }
    const lineOffset = i * 10_000;
    if (hundredAt >= 0) hundred ??= lineOffset + hundredAt;
    if (servingAts.length > 0) serving ??= lineOffset + Math.min(...servingAts);
  }

  if (hundred !== undefined && serving !== undefined) return hundred < serving ? 'per100' : 'serving';
  if (serving !== undefined) return 'serving-only';
  if (hundred !== undefined || mentionsPer100(lines)) return 'per100-only';
  if (lines.some((line) => SERVING_SIZE_REGEX.test(line))) return 'serving-only';
  const servingBelow = lines.some((line) => findPerServing(line) >= 0 || findSizeColumn(line));
  return bareServing || servingBelow ? 'ambiguous' : 'per100-only';
}

export interface Basis {
  /** Einheit der ersten 100-g/ml-Spalte; fehlt, wenn über der Zeile keine genannt ist. */
  unit?: 'g' | 'ml';
  /** Sowohl eine 100-g- als auch eine 100-ml-Spalte. */
  mixed: boolean;
  /** Zwei 100-g-Spalten für verschiedene Zustände (roh und gekocht): Der Wert wäre nicht zuzuordnen. */
  unclear: boolean;
}

/** Bestimmt aus den Kopfzeilen über `row`, ob sich die Spalten auf Gramm oder Milliliter beziehen. */
export function readBasis(lines: string[], row: number): Basis {
  let units: ('g' | 'ml')[] = [];
  let header = '';
  let nutrientsSinceHeader = false;

  for (let i = 0; i <= row; i++) {
    const line = lines[i] ?? '';
    if (findPer100(line) >= 0) {
      if (nutrientsSinceHeader) {
        units = [];
        header = '';
        nutrientsSinceHeader = false;
      }
      const part = headerPart(line) || line;
      units.push(...[...part.matchAll(PER_100_UNIT_REGEX)].map((match) => (match[1] ? 'ml' : 'g')));
    }
    if (NUTRIENT_LABEL_REGEX.test(line)) nutrientsSinceHeader = true;
    else header += `${line}\n`;
  }

  const mixed = new Set(units).size > 1;
  return {
    unit: units[0],
    mixed,
    unclear: !mixed && units.length > 1 && PREPARATION_REGEX.test(header),
  };
}

const INLINE_PER_100_REGEX = new RegExp(
  `(?:${PER_WORD}|/)\\s*${HUNDRED}\\s*(?:${MASS_UNIT}|${VOLUME_UNIT})(?![\\p{L}\\d])`,
  'giu'
);
const INLINE_PER_SERVING_REGEX = new RegExp(
  `${PER_WORD}\\s*(?:1\\s*)?${SERVING_WORD}(?:\\s*\\([^)]*\\))?`,
  'giu'
);

/** Entfernt Bezugsangaben und Prozentwerte aus einer Wertzeile; "100 g" ohne Bezugswort bleibt ein Wert. */
export function stripColumnHeaders(text: string): string {
  const serving = findSizedServing(text);
  const values = serving ? `${text.slice(0, serving.start)} ${text.slice(serving.end)}` : text;
  return values
    .replace(INLINE_PER_100_REGEX, ' ')
    .replace(INLINE_PER_SERVING_REGEX, ' ')
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ');
}

/**
 * Ordnet die Zellen einer Zeile dem 100-g- und Portionsbezug zu. Zwei Werte müssen zur Portionsgröße
 * passen, sobald die Spaltenfolge nicht eindeutig ist; sonst gibt es keinen Wert statt eines falschen.
 */
export function resolveRow(
  cells: OcrCell[],
  columns: Columns,
  serving: Serving | undefined,
  maxPer100: number
): ResolvedRow {
  const [first, second] = cells;
  if (!first) return {};
  const a = first.value;
  const b = second?.value;
  const certain = first.certain && second?.certain === true;

  const matches = (per100: number, perServing: number): boolean =>
    serving !== undefined &&
    Math.abs((per100 * serving.amount) / 100 - perServing) <= Math.max(0.6, perServing * 0.05);
  // Zwei ganze Zahlen können beide ihr Komma verloren haben ("4,2 g 1,3 g" als "42 g 13 g")
  const confirms = (per100: number, perServing: number): boolean =>
    serving !== undefined &&
    perServing >= 2 &&
    !(Number.isInteger(per100) && Number.isInteger(perServing)) &&
    Math.abs((per100 * serving.amount) / 100 - perServing) <=
      (Number.isInteger(perServing) ? 0.5 : Math.max(0.1, perServing * 0.03));
  const result = (per100: number, perServing?: number): ResolvedRow => {
    if (per100 > maxPer100) return {};
    return {
      per100: round1(per100),
      ...(perServing !== undefined && certain && confirms(per100, perServing)
        ? { confirmed: true }
        : {}),
      ...(perServing !== undefined ? { perServing: round1(perServing) } : {}),
    };
  };
  const fromServing = (): ResolvedRow => {
    const perServing = round1(a);
    if (!serving) return { perServing };
    const per100 = round1((a / serving.amount) * 100);
    return per100 > maxPer100 ? {} : { per100, perServing };
  };

  const forward = b !== undefined && certain && matches(a, b);
  const reversed = b !== undefined && certain && matches(b, a);

  const mismatch: ResolvedRow =
    serving && b !== undefined && certain && !forward && !reversed ? { servingMismatch: true } : {};

  switch (columns) {
    case 'per100':
      if (reversed && !forward) return {};
      return { ...result(a, forward || (!serving && certain) ? b : undefined), ...mismatch };
    case 'serving':
      if (second === null) return fromServing();
      if (b === undefined || (serving ? !matches(b, a) : !certain)) return mismatch;
      // Ohne Portionsgröße ist ein kleinerer 100-g-Wert eher eine verlesene Spaltenfolge
      if (!serving && b < a) return {};
      return result(b, a);
    case 'serving-only':
      if (forward && !reversed) return result(a, b);
      // Ein zweiter Wert ohne Spaltenkopf: Die 100-g-Angabe wurde vermutlich nicht erkannt
      return b !== undefined && certain ? {} : fromServing();
    case 'ambiguous':
      if (forward !== reversed) return forward ? result(a, b) : result(b ?? a, a);
      return serving && a > serving.amount ? result(a) : {};
    case 'two-bases':
      // Fehlt eine Spalte, ist offen, welche übrig blieb
      return certain ? result(a) : {};
    case 'per100-only':
      if (reversed && !forward) return result(b ?? a, a);
      // Zweite, größere Gramm-Spalte ohne Kopf: Reihenfolge unbekannt
      if (b !== undefined && certain && !forward && b > a && b <= maxPer100) return {};
      return { ...result(a, forward ? b : undefined), ...mismatch };
  }
}
