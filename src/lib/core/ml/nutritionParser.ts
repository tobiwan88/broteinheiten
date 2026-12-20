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
 * Extrahiert alle Gramm-Angaben (inkl. OCR-Fehler 'q' statt 'g') aus einem Textabschnitt.
 * Ein Token muss vor der OCR-Normalisierung mindestens eine echte Ziffer [0-9] enthalten,
 * damit reine Buchstaben (O, l, I, |) nie als 0 oder 1 fehlinterpretiert werden.
 */
function extractGramValues(text: string): number[] {
  const results: number[] = [];
  // Matches e.g. "52,4 g", "1O.5q", "<0,5 g", "79 г", "28 гр."
  const regex =
    /(?:<\s*)?([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gq9г](?![a-zA-Zа-яА-ЯёЁ])|gr\.?(?![a-zA-Zа-яА-ЯёЁ])|гр\.?(?![a-zA-Zа-яА-ЯёЁ]))?/gi;
  // Require explicit unit g/q/г/гр OR standalone decimal/integer inside a nutrition line
  const explicitRegex =
    /(?:<\s*)?([0-9OoIl|]{1,3}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:[gqг]|гр\.?)(?![a-zA-Zа-яА-ЯёЁ])/gi;

  let match: RegExpExecArray | null;
  while ((match = explicitRegex.exec(text)) !== null) {
    const token = match[1];
    if (!token || !hasRealDigit(token)) continue;
    const normalized = normalizeNumericToken(token);
    const num = Number.parseFloat(normalized);
    if (Number.isFinite(num) && num >= 0) {
      results.push(round1(num));
    }
  }

  if (results.length > 0) return results;

  // Fallback: allow unitless numbers (e.g. "Kohlenhydrate 52,4" when OCR dropped 'g')
  while ((match = regex.exec(text)) !== null) {
    const token = match[1];
    if (!token || !hasRealDigit(token)) continue;
    // Skip obvious percentages like "15%"
    const afterIdx = match.index + match[0].length;
    const afterChar = text.slice(afterIdx, afterIdx + 2).trim();
    if (afterChar.startsWith('%')) continue;
    // Avoid grabbing "100" from "100 g" labels if already stripped
    const normalized = normalizeNumericToken(token);
    const num = Number.parseFloat(normalized);
    if (Number.isFinite(num) && num >= 0 && num <= 100) {
      results.push(round1(num));
    }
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
    const val = Number.parseFloat(normalizeNumericToken(kcalMatch[1]));
    if (Number.isFinite(val) && val >= 0 && val <= 950) {
      return Math.round(val);
    }
  }

  // Fallback: kJ / кДж only -> convert to kcal (1 kcal ≈ 4.184 kJ)
  const kjMatch = line.match(
    /([0-9OoIl|]{2,4}(?:[.,][0-9OoIl|]{1,2})?)\s*(?:k[Jj]|кДж)(?![a-zA-Zа-яА-ЯёЁ])/
  );
  if (kjMatch?.[1] && hasRealDigit(kjMatch[1])) {
    const kj = Number.parseFloat(normalizeNumericToken(kjMatch[1]));
    if (Number.isFinite(kj) && kj > 0 && kj <= 4000) {
      return Math.round(kj / 4.184);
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
  'hidratos\\s+de\\s+carbono',
  'carb[o0]idrati',
  'ogljikovi\\s+hidrati',
  'w[eę]glowodany',
  'углев[оo0]д(?:ы|[оo0]в|а)?',
  '\\bkh\\b',
];

const CARB_LABEL_REGEX = new RegExp(`(?:${CARB_LABEL_SYNONYMS.join('|')})`, 'i');
const CARB_SYNONYM_CHAIN_REGEX = new RegExp(
  `^(?:[\\s/,;:\\-–•·|]+(?:${CARB_LABEL_SYNONYMS.join('|')}))+`,
  'i'
);
const MULTI_COLUMN_TABLE_REGEX =
  /(?:porti[o0]n|serving|%\s*(?:ri|ar|nrv|vnr)|\b(?:ri|ar|nrv|vnr)\b|(?:je|pro|per)\s*st[üu]ck)/i;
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

    // 4. Energy (kcal)
    if (kcalPer100g === undefined && (ENERGY_LABEL_REGEX.test(line) || /\bkcal\b|ккал/i.test(line))) {
      let kcal = extractKcalFromLine(line);
      if (kcal === undefined && lines[i + 1]) {
        kcal = extractKcalFromLine(lines[i + 1] ?? '');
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
  };
}
