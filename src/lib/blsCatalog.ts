import type { BlsEntry, FoodCategory, FoodItem, FoodPortion } from '../types/index.ts';

const BLS_CATALOG_URL = '/data/bls4-catalog.json';

let catalogCache: BlsEntry[] | null = null;
let loadPromise: Promise<BlsEntry[]> | null = null;

/**
 * Lädt den kompakten BLS-4.0-Hintergrundkatalog lazy (in-memory gecacht, fehlerresistent).
 * Bei Netzwerk-/Parse-Fehlern wird ein leeres Array zurückgegeben und ein späterer
 * Neuversuch bleibt möglich.
 */
export async function loadBlsCatalog(): Promise<BlsEntry[]> {
  if (catalogCache) return catalogCache;
  if (loadPromise) return loadPromise;

  loadPromise = fetch(BLS_CATALOG_URL)
    .then(async (resp) => {
      if (!resp.ok) {
        throw new Error(`BLS-Katalog nicht ladbar (HTTP ${resp.status})`);
      }
      const data: unknown = await resp.json();
      if (!Array.isArray(data)) {
        throw new Error('BLS-Katalog hat ein ungültiges Format (kein Array).');
      }
      const valid = data.filter(
        (item): item is BlsEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as BlsEntry).code === 'string' &&
          typeof (item as BlsEntry).nameDe === 'string' &&
          typeof (item as BlsEntry).khPer100g === 'number' &&
          Number.isFinite((item as BlsEntry).khPer100g)
      );
      catalogCache = valid;
      return valid;
    })
    .catch((err) => {
      console.warn('[blsCatalog] Fehler beim Laden des BLS-4.0-Katalogs:', err);
      loadPromise = null;
      return [];
    });

  return loadPromise;
}

/**
 * Normalisiert deutsche Suchbegriffe inkl. Umlaut- und ß-Toleranz (ä/oe/ue/ss)
 * sowie Entfernung von Diakritika für schnelles, fehlertolerantes Matching.
 */
function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

/**
 * Durchsucht den BLS-4.0-Katalog mit Umlaut-Toleranz und Token-Prefix-Scoring.
 */
export function searchBlsCatalog(
  entries: BlsEntry[],
  query: string,
  category: FoodCategory | 'all' = 'all',
  limit = 30
): BlsEntry[] {
  const pool =
    category === 'all' ? entries : entries.filter((entry) => entry.category === category);

  const normQuery = normalizeText(query);
  if (!normQuery) {
    return pool.slice(0, Math.max(0, limit));
  }

  const queryTokens = tokenize(normQuery);
  const scored: { entry: BlsEntry; score: number }[] = [];

  for (const entry of pool) {
    const normName = normalizeText(entry.nameDe);
    const nameTokens = tokenize(normName);
    const normAliases = (entry.aliases ?? []).map(normalizeText).filter(Boolean);
    const aliasTokens = normAliases.flatMap(tokenize);
    const allTokens = [...nameTokens, ...aliasTokens];

    let score = 0;

    // Exact / prefix matches on full query
    if (normName === normQuery) {
      score += 120;
    } else if (normName.startsWith(normQuery)) {
      score += 80;
    } else if (normName.includes(normQuery)) {
      score += 45;
    }

    if (normAliases.some((a) => a === normQuery)) {
      score += 100;
    } else if (normAliases.some((a) => a.startsWith(normQuery))) {
      score += 65;
    } else if (normAliases.some((a) => a.includes(normQuery))) {
      score += 35;
    }

    // Token-prefix scoring: every query token should match some word prefix or substring
    let allTokensMatched = true;
    for (const qToken of queryTokens) {
      if (nameTokens.some((t) => t === qToken)) {
        score += 32;
      } else if (nameTokens.some((t) => t.startsWith(qToken))) {
        score += 22;
      } else if (aliasTokens.some((t) => t === qToken)) {
        score += 26;
      } else if (aliasTokens.some((t) => t.startsWith(qToken))) {
        score += 18;
      } else if (allTokens.some((t) => t.includes(qToken))) {
        score += 8;
      } else {
        allTokensMatched = false;
        break;
      }
    }

    if (!allTokensMatched) continue;

    // Slight boost for shorter, cleaner canonical names
    score += Math.max(0, 12 - Math.floor(entry.nameDe.length / 6));
    scored.push({ entry, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.entry.nameDe.localeCompare(b.entry.nameDe, 'de');
  });

  return scored.slice(0, Math.max(0, limit)).map((item) => item.entry);
}

function getDefaultPortions(entry: BlsEntry): FoodPortion[] {
  const lower = entry.nameDe.toLowerCase();

  if (entry.isLiquid || entry.category === 'getraenke') {
    return [
      { label: 'Klein', grams: 200, description: '1 kleines Glas (200 ml)' },
      { label: 'Mittel', grams: 300, description: '1 normales Glas (300 ml)' },
      { label: 'Groß', grams: 500, description: '1 großes Glas (500 ml)' },
    ];
  }

  // Spreads, jams, honey, sauces, dips, pesto, sugar, ketchup
  if (
    /marmelade|konfituere|konfitüre|gelee|honig|nuss-nougat|nutella|erdnussbutter|ahornsirup|ketchup|sauce|soße|mayonnaise|remoulade|pesto|senf|balsamico|zucker|aufstrich/.test(
      lower
    )
  ) {
    return [
      { label: 'Klein', grams: 10, description: '1 TL / dünn (10 g)' },
      { label: 'Mittel', grams: 20, description: '1 EL / 1 Portion (20 g)' },
      { label: 'Groß', grams: 35, description: 'großzügig (35 g)' },
    ];
  }

  switch (entry.category) {
    case 'obst':
      return [
        { label: 'Klein', grams: 100, description: 'kleine Portion / Handvoll' },
        { label: 'Mittel', grams: 150, description: 'normale Portion (150 g)' },
        { label: 'Groß', grams: 220, description: 'große Schale (220 g)' },
      ];
    case 'gemuese':
      return [
        { label: 'Klein', grams: 80, description: 'kleine Beilage (80 g)' },
        { label: 'Mittel', grams: 150, description: 'normale Beilage (150 g)' },
        { label: 'Groß', grams: 250, description: 'große Portion (250 g)' },
      ];
    case 'backwaren':
      if (/knaeckebrot|knäckebrot|zwieback/.test(lower)) {
        return [
          { label: 'Klein', grams: 15, description: '1 Scheibe (ca. 15 g)' },
          { label: 'Mittel', grams: 30, description: '2 Scheiben (ca. 30 g)' },
          { label: 'Groß', grams: 50, description: '3–4 Scheiben (ca. 50 g)' },
        ];
      }
      if (/flocken|muesli|müsli|couscous|bulgur|quinoa|hirse|polenta/.test(lower)) {
        return [
          { label: 'Klein', grams: 30, description: '3 EL trocken (30 g)' },
          { label: 'Mittel', grams: 50, description: 'kleine Schüssel trocken (50 g)' },
          { label: 'Groß', grams: 80, description: 'große Schüssel trocken (80 g)' },
        ];
      }
      return [
        { label: 'Klein', grams: 30, description: '1 dünne Scheibe / kl. Stück' },
        { label: 'Mittel', grams: 50, description: '1 normale Scheibe / Brötchen' },
        { label: 'Groß', grams: 80, description: '1 dicke Scheibe / gr. Stück' },
      ];
    case 'kuchen':
      return [
        { label: 'Klein', grams: 80, description: 'kleines Stück (80 g)' },
        { label: 'Mittel', grams: 130, description: 'normales Stück (130 g)' },
        { label: 'Groß', grams: 180, description: 'großes Stück (180 g)' },
      ];
    case 'suessigkeiten':
      return [
        { label: 'Klein', grams: 15, description: 'kleine Portion (15 g)' },
        { label: 'Mittel', grams: 30, description: 'Handvoll / Riegel (30 g)' },
        { label: 'Groß', grams: 60, description: 'größere Portion (60 g)' },
      ];
    case 'auswaerts':
      return [
        { label: 'Klein', grams: 180, description: 'kleine Portion (180 g)' },
        { label: 'Mittel', grams: 280, description: 'normale Portion (280 g)' },
        { label: 'Groß', grams: 400, description: 'große Portion (400 g)' },
      ];
    case 'herzhaft':
    default:
      if (/kaese|käse|schinken|salami|wurst/.test(lower)) {
        return [
          { label: 'Klein', grams: 30, description: '1 Scheibe (30 g)' },
          { label: 'Mittel', grams: 60, description: '2 Scheiben (60 g)' },
          { label: 'Groß', grams: 100, description: 'große Portion (100 g)' },
        ];
      }
      return [
        { label: 'Klein', grams: 100, description: 'kleine Portion (100 g)' },
        { label: 'Mittel', grams: 180, description: 'normale Portion (180 g)' },
        { label: 'Groß', grams: 260, description: 'große Portion (260 g)' },
      ];
  }
}

/**
 * Konvertiert einen BLS-4.0-Hintergrundeintrag in ein vollständiges `FoodItem`,
 * sodass es direkt in Schritt 3 („So viele BE sind es“) genutzt werden kann.
 */
export function blsEntryToFoodItem(entry: BlsEntry): FoodItem {
  return {
    id: `bls-${entry.code.toLowerCase()}`,
    nameDe: entry.nameDe,
    aliasesDe: entry.aliases,
    pack: 'de-core',
    category: entry.category,
    khPer100g: entry.khPer100g,
    sugarPer100g: entry.sugarPer100g,
    promptsEn: [],
    portions: getDefaultPortions(entry),
    visionEnabled: false,
    isLiquid: entry.isLiquid,
  };
}
