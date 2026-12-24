import type { ParsedIngredients } from '../../types/index.ts';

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
