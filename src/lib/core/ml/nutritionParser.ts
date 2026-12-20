import type { ParsedIngredients } from '../../types/index.ts';

export type { ParsedIngredients };

export interface ParsedNutrition {
  khPer100g?: number;
  sugarPer100g?: number;
  fiberPer100g?: number;
  kcalPer100g?: number;
  servingGrams?: number;
  khPerServing?: number;
  isLiquid?: boolean;
  detectedLines: string[];
  warnings: string[];
  ingredients?: ParsedIngredients;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function hasRealDigit(token: string): boolean {
  return /[0-9]/.test(token);
}

/**
 * Normalisiert typische OCR-Fehler innerhalb numerischer Ausdrücke:
 * O/o -> 0, l/I/| -> 1, Komma -> Punkt, q -> g nach Zahlen.
 */
function normalizeNumericToken(raw: string): string {
  return raw
    .replace(/[Oo]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
}

/**
 * Extrahiert Gramm-Angaben (inkl. OCR-Fehler 'q'/'9' statt 'g') strikt von links nach rechts.
 * Springt niemals über einen beschädigten oder unplausiblen Spalte-1-Wert (100 g) hinweg
 * in Spalte 2 (Portion). Ein Token muss vor der OCR-Normalisierung mindestens eine echte
 * Ziffer [0-9] enthalten, damit reine Buchstaben (O, l, I, |) nie als 0 oder 1 gelten.
 */
function extractGramValues(text: string): number[] {
  const results: number[] = [];
  // Strictly left-to-right token scan: capture optional '<', numeric token, and optional unit
  const tokenRegex =
    /(?:<\s*)?([0-9OoIl|]+(?:[.,][0-9OoIl|]+)?)(?:\s*([gq9г](?![a-zA-Zа-яА-ЯёЁ])|gr\.?(?![a-zA-Zа-яА-ЯёЁ])|гр\.?(?![a-zA-Zа-яА-ЯёЁ])))?/gi;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    const rawMatch = match[0];
    const token = match[1];
    const unit = match[2];
    if (!token) continue;

    if (!hasRealDigit(token)) {
      // A pure pipe '|' table border (e.g. "Kohlenhydrate | 949") must not eat
      // the following digit as a phantom unit '9'.
      if (/^[|]+$/.test(token) && unit === '9') {
        tokenRegex.lastIndex = match.index + token.length;
        continue;
      }
      // If a misread OCR token with a unit (e.g. "Og", "l g") occupies column 1, stop.
      if (results.length === 0 && unit !== undefined) {
        return [];
      }
      continue;
    }

    const matchStart = match.index;
    const charBefore = matchStart > 0 ? (text[matchStart - 1] ?? '') : '';
    const afterIdx = match.index + rawMatch.length;
    const afterTrimmed = text.slice(afterIdx, afterIdx + 2).trim();

    // Skip percentages like "15%"
    if (afterTrimmed.startsWith('%')) {
      if (results.length === 0) return [];
      continue;
    }

    // First token glued to a leading letter (e.g. "W575") is corrupted OCR — never skip to column 2
    if (results.length === 0 && /[a-zA-Zа-яА-ЯёЁ]/.test(charBefore)) {
      return [];
    }

    const normalized = normalizeNumericToken(token);
    if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
      if (results.length === 0) return [];
      break;
    }

    // Leading-zero multi-digit integer (e.g. "099" for 0,9 g, "039" for 0,3 g)
    // is a lost decimal — never interpret as 99 g / 39 g or skip to column 2.
    if (/^0[0-9]+$/.test(normalized)) {
      if (results.length === 0) return [];
      break;
    }

    // Reject truncated bare single-digit unitless integers in column 1 (e.g. "Kohlenhydrate 3")
    if (
      results.length === 0 &&
      unit === undefined &&
      !/[.,]/.test(normalized) &&
      normalized.length === 1 &&
      !/^[a-zA-Zа-яА-ЯёЁ]/.test(afterTrimmed)
    ) {
      return [];
    }

    const num = Number.parseFloat(normalized);
    if (!Number.isFinite(num) || num < 0) {
      if (results.length === 0) return [];
      break;
    }

    // First token > 100 (e.g. "7209", "949", "575") means column 1 is mangled — abort
    if (results.length === 0 && num > 100) {
      return [];
    }

    // For a subsequent (portion) token, stop at implausible values
    if (results.length > 0 && num > 200) {
      break;
    }

    results.push(round1(num));
  }

  return results;
}

function stripHeaderUnits(segment: string): string {
  return segment
    .replace(/\bpro\s*100\s*(?:[gq]|m[lI1|])(?:\s*\/\s*m[lI1|])?/gi, ' ')
    .replace(/\bper\s*100\s*(?:[gq]|m[lI1|])\b/gi, ' ')
    .replace(/на\s*100\s*(?:г|гр\.?|мл)(?![a-zA-Zа-яА-ЯёЁ])/gi, ' ')
    .replace(/\b100\s*(?:[gqг]|гр\.?|m[lI1|]|мл)(?![a-zA-Zа-яА-ЯёЁ])/gi, ' ')
    .replace(/\b[0-9]{1,3}\s*%/g, ' ');
}

function isLikelyValueOnlyLine(line: string): boolean {
  const cleaned = line.trim();
  if (!cleaned || !hasRealDigit(cleaned)) return false;
  return /^(?:<\s*)?[0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?\s*(?:[gqг]|гр\.?)?$/i.test(cleaned);
}

function extractKcalFromLine(line: string): number | undefined {
  // Prefer explicit kcal (e.g. "1540 kJ / 368 kcal", "368kcal", "320 ккал")
  const kcalMatch = line.match(
    /([0-9OoIl|]{1,4}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:kcal|ккал)(?![a-zA-Zа-яА-ЯёЁ])/i
  );
  if (kcalMatch?.[1] && hasRealDigit(kcalMatch[1])) {
    const normalized = normalizeNumericToken(kcalMatch[1]);
    if (/^\d+(?:\.\d+)?$/.test(normalized)) {
      const val = Number.parseFloat(normalized);
      if (Number.isFinite(val) && val >= 0 && val <= 950) {
        return Math.round(val);
      }
    }
  }

  // Fallback: kJ / кДж only -> convert to kcal (1 kcal ≈ 4.184 kJ)
  const kjMatch = line.match(
    /([0-9OoIl|]{2,4}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:k[Jj]|кДж)(?![a-zA-Zа-яА-ЯёЁ])/
  );
  if (kjMatch?.[1] && hasRealDigit(kjMatch[1])) {
    const normalized = normalizeNumericToken(kjMatch[1]);
    if (/^\d+(?:\.\d+)?$/.test(normalized)) {
      const kj = Number.parseFloat(normalized);
      if (Number.isFinite(kj) && kj > 0 && kj <= 4000) {
        return Math.round(kj / 4.184);
      }
    }
  }

  return undefined;
}

function extractServingGrams(lines: string[]): number | undefined {
  const patterns: RegExp[] = [
    // e.g. "Portion (30 g)", "pro Portion: 25g", "Portionsgröße 40 g"
    /porti[o0]n(?:sgr[öo]ße|sgr[öo]sse)?[^0-9OoIl|]{0,20}([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gq]|m[lI1|])\b/i,
    // e.g. "Порция (40 г)", "на порцию 35 г"
    /(?:на\s+)?порци[яию][^0-9OoIl|]{0,20}([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gqг]|гр\.?|m[lI1|]|мл)(?![a-zA-Zа-яА-ЯёЁ])/i,
    // e.g. "Serving size: 30 g", "per 25g serving"
    /serving(?:\s*size)?[^0-9OoIl|]{0,20}([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gq]|m[lI1|])\b/i,
    /\b(?:per|pro)\s*([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gq]|m[lI1|])\s*(?:serving|porti[o0]n)\b/i,
    // e.g. "1 Riegel = 25 g", "1 Stück (15 g)", "1 шт. = 50 г"
    /\b1\s*(?:riegel|st[üu]ck|scheibe|becher|packung|t[üu]te|keks|bar|piece|slice|шт\.?|штук[аи]?)\s*(?:=|ca\.?|\()?\s*([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gqг]|гр\.?|m[lI1|]|мл)(?![a-zA-Zа-яА-ЯёЁ])/i,
    // Column header like "pro 30 g", "per 40g", "на 30 г" (not 100g)
    /(?:^|\s)(?:pro|per|на)\s*([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gqг]|гр\.?|m[lI1|]|мл)(?![a-zA-Zа-яА-ЯёЁ])/i,
  ];

  for (const line of lines) {
    for (const pattern of patterns) {
      const match = line.match(pattern);
      const token = match?.[1];
      if (!token || !hasRealDigit(token)) continue;
      const grams = Number.parseFloat(normalizeNumericToken(token));
      if (Number.isFinite(grams) && grams > 0 && grams !== 100 && grams <= 1000) {
        return round1(grams);
      }
    }
  }
  return undefined;
}

const CARB_LABEL_SYNONYMS = [
  'k[o0]hlenhydrate?',
  'k[o0]h1enhydrate?',
  'carb[o0]hydrates?',
  'total\\s+carb(?:s|ohydrates?)?',
  'glucides?',
  'k[o0][o0]lhydraten',
  'kulhydrat(?:er)?',
  'karbohydrat(?:er)?',
  'kolhydrat(?:er)?',
  'hidratos\\s+de\\s+carbono',
  'carb[o0]idrati',
  'ogljikovi\\s+hidrati',
  'w[eę]glowodany',
  'углев[оo0]д(?:ы|[оo0]в|а)?',
];

const CARB_LABEL_REGEX = new RegExp(
  `(?:${CARB_LABEL_SYNONYMS.join('|')}|^\\s*kh(?:\\s*[:/]|\\s*$))`,
  'i'
);
const CARB_SYNONYM_CHAIN_REGEX = new RegExp(
  `^(?:[\\s/,;:\\-–•·|]+(?:${CARB_LABEL_SYNONYMS.join('|')}))+`,
  'i'
);
const MULTI_COLUMN_TABLE_REGEX =
  /(?:porti[o0]n|serving|%\s*(?:ri|ar|nrv|vnr)|\b(?:ri|ar|nrv|vnr)\b|(?:je|pro|per)\s*st[üu]ck)/i;
const REFERENCE_INTAKE_LINE_REGEX =
  /(?:referenzmenge|reference\s*intake|referentie-?inname|ingest[ao]\s+de\s+refer|apport\s+de\s+r[ée]f[ée]rence|durchschnittlichen?\s+erwachsenen|8[\s.,]?400\s*k[Jj3]|2[\s.,]?000\s*kcal)/i;
const SUGAR_LABEL_REGEX =
  /(?:dav[o0]n\s*zucker|of\s*which\s*sugars?|в\s*т(?:[оo0]м)?\.?\s*ч(?:исле)?\.?\s*сахар(?:а|[оo0]в)?|\bzucker\b|\bsugars?\b|сахар(?:а|[оo0]в)?)/i;
const FIBER_LABEL_REGEX =
  /(?:ballastst[o0]ffe?|dieta?ry\s*fib(?:er|re)|\bfib(?:er|re)\b|пищев(?:ые|их)\s*в[оo0]л[оo0]кн(?:а|[оo0])?|клетчатк(?:а|и)?)/i;
const ENERGY_LABEL_REGEX =
  /(?:energie|brennwert|energy|calories|kcal|энергетическ(?:ая|ой)\s*ценност[ьи]|калорийност[ьи]|ккал|кдж)/i;

function stripLeadingCarbSynonyms(segment: string): string {
  return segment.replace(CARB_SYNONYM_CHAIN_REGEX, ' ');
}

function findFirstGramTokenIndex(text: string): number {
  const tokenRegex = /(?:<\s*)?([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match[1] && hasRealDigit(match[1])) {
      return match.index;
    }
  }
  return -1;
}

function hasGarbageGapBeforeFirstValue(remainder: string): boolean {
  const firstIdx = findFirstGramTokenIndex(remainder);
  if (firstIdx <= 0) return false;
  const gap = remainder.slice(0, firstIdx);
  // Allow parenthesized unit indicators like "(g)", "(gr.)", "(г)"
  const cleanedGap = gap.replace(/\(\s*(?:[gq]|gr\.?|г|гр\.?)\s*\)/gi, ' ');
  return /[a-zA-Zа-яА-ЯёЁ]/.test(cleanedGap);
}

const INGREDIENTS_HEADER_WITH_PUNCT_REGEX =
  /(?:^|[\r\n]|[.!?]\s+)[ \t]*(?:zutaten(?:verzeichnis)?|ingredients|состав)\s*[:.;\-–]\s*/i;
const INGREDIENTS_HEADER_NO_PUNCT_REGEX =
  /(?:^|[\r\n])[ \t]*(?:zutaten(?:verzeichnis)?|ingredients|состав)\s+(?=[^\r\n]*[,;])/i;
const INGREDIENTS_STOP_REGEX =
  /(?:^|[\r\n]|[.;]\s*|\s+)(?:durchschnittliche\s+n[äa]hrwerte|n[äa]hrwert(?:e|angaben|information(?:en)?|tabelle)?|energie|brennwert|nutrition(?:al)?(?:\s+facts|\s+information)?|пищевая\s+ценность|энергетическая\s+ценность|kann\s+spuren|may\s+contain|может\s+содержать|mindestens\s+haltbar|trocken\s+lagern|k[üu]hl\s+(?:und\s+trocken\s+)?lagern|best\s+before|store\s+in|хранить|срок\s+годности)(?=$|[\s:.;,!?/()])/i;

const NEGATED_SUGAR_REGEX =
  /ohne\s+zuckerzusatz|zuckerfrei|sugar[- ]?free|no\s+added\s+sugar|без\s+(?:добавления\s+)?сахара/i;

const CARB_DRIVER_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: 'Glukosesirup',
    pattern:
      /glukose\s*-?\s*(?:fruktose\s*-?\s*)?sirup|glucose\s*(?:fructose\s*)?syrup|fruktose\s*-?\s*glukose\s*-?\s*sirup|fructosesirup|сироп/i,
  },
  { label: 'Maltodextrin', pattern: /maltodextrin|мальтодекстрин/i },
  { label: 'Dextrose', pattern: /dextrose|traubenzucker|декстроза/i },
  { label: 'Laktose', pattern: /la[ck]tose|milchzucker|лактоза/i },
  { label: 'Honig', pattern: /(?:^|[\s\-/(])honig|honey|м[её]д/i },
  { label: 'Zucker', pattern: /zucker|sugar|saccharose|fruktose|fructose|сахар/i },
  {
    label: 'Weizenmehl',
    pattern:
      /weizen(?:vollkorn)?mehl|wheat\s*flour|пшеничн\S*\s+мук|мук\S*\s+пшеничн/i,
  },
  {
    label: 'Roggenmehl',
    pattern: /roggen(?:vollkorn)?mehl|rye\s*flour|ржан\S*\s+мук|мук\S*\s+ржан/i,
  },
  { label: 'Dinkelmehl', pattern: /dinkel(?:vollkorn)?mehl|spelt\s*flour/i },
  { label: 'Stärke', pattern: /st[äa]rke|starch|крахмал/i },
  { label: 'Mais', pattern: /mais(?:mehl|grieß|griess)?|corn|кукуруз/i },
  { label: 'Mehl', pattern: /mehl|flour|мук[аие]/i },
  { label: 'Hafer', pattern: /hafer|\boats?\b|овсян|овес|овёс/i },
  { label: 'Reis', pattern: /(?:^|[\s\-/(])reis(?![a-zäöüß])|vollkornreis|\brice\b|рис/i },
  { label: 'Kartoffeln', pattern: /kartoffel|potato|картоф/i },
  { label: 'Sirup', pattern: /sirup|syrup/i },
];

const LOW_CARB_HINT_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: 'ohne Zuckerzusatz',
    pattern: /ohne\s+zuckerzusatz|no\s+added\s+sugar|без\s+добавления\s+сахара|без\s+сахара/i,
  },
  { label: 'zuckerfrei', pattern: /zuckerfrei|sugar[- ]?free/i },
  { label: 'Süßungsmittel', pattern: /s[üu][ßs]ungsmittel|sweetener|подсластител/i },
  { label: 'Erythrit', pattern: /erythrit(?:ol)?|эритрит/i },
  { label: 'Stevia', pattern: /stevia|steviol|стеви/i },
  { label: 'Xylit', pattern: /xylit(?:ol)?|birkenzucker|ксилит/i },
  { label: 'Sucralose', pattern: /sucralose|сукралоз/i },
  { label: 'Aspartam', pattern: /aspartam|аспартам/i },
];

const MAX_INGREDIENTS = 20;
const MAX_CARB_DRIVERS = 5;
const MAX_LOW_CARB_HINTS = 3;

function splitOutsideParens(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (ch === '(' || ch === '[') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === ',' || ch === ';') && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function cleanIngredientItem(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—•·*:,;.]+/, '')
    .replace(/[\s.,;:]+$/, '')
    .trim();
}

/**
 * Extrahiert eine Zutatenliste (DE/EN/RU) ohne jemals KH-Werte zu erfinden.
 */
export function parseIngredientsSection(rawText: string): ParsedIngredients | undefined {
  const headerMatch =
    INGREDIENTS_HEADER_WITH_PUNCT_REGEX.exec(rawText) ??
    INGREDIENTS_HEADER_NO_PUNCT_REGEX.exec(rawText);
  if (!headerMatch) return undefined;

  let section = rawText.slice(headerMatch.index + headerMatch[0].length);
  const stopMatch = INGREDIENTS_STOP_REGEX.exec(section);
  if (stopMatch) {
    section = section.slice(0, stopMatch.index);
  }

  const rawParts = splitOutsideParens(section);
  const seen = new Set<string>();
  const items: string[] = [];

  for (const part of rawParts) {
    const cleaned = cleanIngredientItem(part);
    if (cleaned.length < 2 || cleaned.length > 60) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(cleaned);
    if (items.length >= MAX_INGREDIENTS) break;
  }

  if (items.length === 0) return undefined;

  const carbDrivers: string[] = [];
  const seenDrivers = new Set<string>();
  for (const item of items) {
    if (NEGATED_SUGAR_REGEX.test(item)) continue;
    for (const rule of CARB_DRIVER_RULES) {
      if (rule.pattern.test(item)) {
        if (!seenDrivers.has(rule.label)) {
          seenDrivers.add(rule.label);
          carbDrivers.push(rule.label);
        }
        break;
      }
    }
    if (carbDrivers.length >= MAX_CARB_DRIVERS) break;
  }

  const lowCarbHints: string[] = [];
  const seenHints = new Set<string>();
  for (const rule of LOW_CARB_HINT_RULES) {
    if (rule.pattern.test(section) || items.some((item) => rule.pattern.test(item))) {
      if (!seenHints.has(rule.label)) {
        seenHints.add(rule.label);
        lowCarbHints.push(rule.label);
      }
      if (lowCarbHints.length >= MAX_LOW_CARB_HINTS) break;
    }
  }

  return {
    items,
    carbDrivers,
    lowCarbHints,
  };
}

/**
 * Deterministischer Parser für deutsche, EU-mehrsprachige, englische & kyrillische/russische Nährwerttabellen (OCR-fehlertolerant).
 */
export function parseNutritionText(rawText: string): ParsedNutrition {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const detectedLines: string[] = [];
  const warnings: string[] = [];

  let khPer100g: number | undefined;
  let khPerServing: number | undefined;
  let sugarPer100g: number | undefined;
  let fiberPer100g: number | undefined;
  let kcalPer100g: number | undefined;

  const isLiquid = /\b100\s*(?:m[lI1|]|мл)(?![a-zA-Zа-яА-ЯёЁ])/i.test(rawText);
  const hasTableMultiColumn = MULTI_COLUMN_TABLE_REGEX.test(rawText);
  const servingGrams = extractServingGrams(lines);

  const getValuesAfterLabel = (
    lineIdx: number,
    labelMatchEnd: number,
    endLimit?: number,
    options?: { stripCarbSynonyms?: boolean; guardMultiColumnGap?: boolean }
  ): number[] => {
    const currentLine = lines[lineIdx] ?? '';
    const sliced =
      endLimit !== undefined
        ? currentLine.slice(labelMatchEnd, endLimit)
        : currentLine.slice(labelMatchEnd);
    let remainder = stripHeaderUnits(sliced);
    if (options?.stripCarbSynonyms) {
      remainder = stripLeadingCarbSynonyms(remainder);
    }

    if (options?.guardMultiColumnGap) {
      const lineHasPercent = /(?:[0-9Il|]\s*%)/.test(currentLine);
      if ((hasTableMultiColumn || lineHasPercent) && hasGarbageGapBeforeFirstValue(remainder)) {
        return [];
      }
    }

    let values = extractGramValues(remainder);

    // Handle split OCR lines: label on line i, value on line i+1
    if (values.length === 0 && endLimit === undefined) {
      const nextLine = lines[lineIdx + 1];
      if (nextLine && isLikelyValueOnlyLine(nextLine)) {
        values = extractGramValues(nextLine);
      }
    }
    return values;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const sugarMatchOnLine = SUGAR_LABEL_REGEX.exec(line);

    // 1. Carbohydrates (allow inline sugar later on the same line, skip sugar-only lines)
    if (khPer100g === undefined) {
      const carbMatch = CARB_LABEL_REGEX.exec(line);
      if (carbMatch && (!sugarMatchOnLine || carbMatch.index < sugarMatchOnLine.index)) {
        const endLimit = sugarMatchOnLine ? sugarMatchOnLine.index : undefined;
        const values = getValuesAfterLabel(i, carbMatch.index + carbMatch[0].length, endLimit, {
          stripCarbSynonyms: true,
          guardMultiColumnGap: true,
        });
        const first = values[0];
        if (first !== undefined) {
          if (first <= 100) {
            khPer100g = first;
            detectedLines.push(line);
            const second = values[1];
            if (second !== undefined && second <= 200) {
              khPerServing = second;
            }
          } else {
            warnings.push(`Unplausibler Kohlenhydratwert (${first} g) wurde ignoriert.`);
          }
        }
      }
    }

    // 2. Sugar ("davon Zucker" / "of which sugars" / "в том числе сахара")
    if (sugarPer100g === undefined) {
      const sugarMatch = sugarMatchOnLine;
      if (sugarMatch) {
        const values = getValuesAfterLabel(i, sugarMatch.index + sugarMatch[0].length);
        const first = values[0];
        if (first !== undefined) {
          if (first <= 100) {
            sugarPer100g = first;
            if (!detectedLines.includes(line)) detectedLines.push(line);
          } else {
            warnings.push(`Unplausibler Zuckerwert (${first} g) wurde ignoriert.`);
          }
        }
      }
    }

    // 3. Fiber ("Ballaststoffe" / "Fiber")
    if (fiberPer100g === undefined) {
      const fiberMatch = FIBER_LABEL_REGEX.exec(line);
      if (fiberMatch) {
        const values = getValuesAfterLabel(i, fiberMatch.index + fiberMatch[0].length);
        const first = values[0];
        if (first !== undefined && first <= 100) {
          fiberPer100g = first;
          if (!detectedLines.includes(line)) detectedLines.push(line);
        }
      }
    }

    // 4. Energy (kcal) — ignore EU reference-intake footnotes like "(8400 kJ / 2000 kcal)"
    if (
      kcalPer100g === undefined &&
      !REFERENCE_INTAKE_LINE_REGEX.test(line) &&
      (ENERGY_LABEL_REGEX.test(line) || /\bkcal\b|ккал/i.test(line))
    ) {
      let kcal = extractKcalFromLine(line);
      const nextLine = lines[i + 1];
      if (kcal === undefined && nextLine && !REFERENCE_INTAKE_LINE_REGEX.test(nextLine)) {
        kcal = extractKcalFromLine(nextLine);
      }
      if (kcal !== undefined) {
        kcalPer100g = kcal;
        if (!detectedLines.includes(line)) detectedLines.push(line);
      }
    }
  }

  // Inline cross-line check: e.g. "Kohlenhydrate 52 g davon Zucker 12 g" / "Углеводы 79 г, в т.ч. сахара 68 г"
  if (khPer100g !== undefined && sugarPer100g === undefined) {
    const inlineSugar = rawText.match(
      /(?:dav[o0]n\s*zucker|of\s*which\s*sugars?|в\s*т(?:[оo0]м)?\.?\s*ч(?:исле)?\.?\s*сахар(?:а|[оo0]в)?|сахар(?:а|[оo0]в)?)[^0-9OoIl|]{0,12}([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gqг]|гр\.?)(?![a-zA-Zа-яА-ЯёЁ])/i
    );
    if (inlineSugar?.[1] && hasRealDigit(inlineSugar[1])) {
      const val = Number.parseFloat(normalizeNumericToken(inlineSugar[1]));
      if (Number.isFinite(val) && val >= 0 && val <= 100) {
        sugarPer100g = round1(val);
      }
    }
  }

  // Physics-backed energy & liquid plausibility check (1 g carb ≈ 4 kcal; proportional margin 10–25 kcal)
  const maxKcalExcess =
    kcalPer100g !== undefined ? Math.min(25, Math.max(10, Math.round(kcalPer100g * 0.15))) : 25;
  if (
    khPer100g !== undefined &&
    kcalPer100g !== undefined &&
    khPer100g * 4 > kcalPer100g + maxKcalExcess
  ) {
    khPer100g = undefined;
    khPerServing = undefined;
    warnings.push('Erkannter Kohlenhydratwert passt nicht zur Kalorienangabe – bitte kurz prüfen.');
  } else if (
    isLiquid &&
    khPer100g !== undefined &&
    khPer100g > 25 &&
    (kcalPer100g === undefined || khPer100g * 4 > kcalPer100g + 25)
  ) {
    khPer100g = undefined;
    khPerServing = undefined;
    warnings.push('Erkannter Kohlenhydratwert passt nicht zur Kalorienangabe – bitte kurz prüfen.');
  }

  if (khPer100g !== undefined && khPerServing === undefined && servingGrams !== undefined) {
    khPerServing = round1((servingGrams * khPer100g) / 100);
  }

  if (khPer100g !== undefined && sugarPer100g !== undefined && sugarPer100g > khPer100g) {
    warnings.push('Hinweis: Erkannter Zuckerwert ist höher als Kohlenhydrate – bitte kurz prüfen.');
  }

  if (isLiquid) {
    warnings.push('Werte scheinen sich auf 100 ml zu beziehen (Getränk/Flüssigkeit).');
  }

  if (khPer100g === undefined) {
    warnings.push('Kohlenhydrate pro 100 g konnten nicht sicher erkannt werden.');
  }

  const ingredients = parseIngredientsSection(rawText);

  return {
    khPer100g,
    sugarPer100g,
    fiberPer100g,
    kcalPer100g,
    servingGrams,
    khPerServing,
    isLiquid: isLiquid || undefined,
    detectedLines,
    warnings,
    ...(ingredients ? { ingredients } : {}),
  };
}
