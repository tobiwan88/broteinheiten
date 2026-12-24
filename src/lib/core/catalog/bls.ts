import type { BlsEntry, FoodCategory, FoodItem } from '../../types/index.ts';
import { isRawFood, readEverydaySearch } from './everyday.ts';
import { normalizeSearchText, scoreFuzzyMatch } from './fuzzy.ts';

/**
 * Portionsgrößen [Klein, Mittel, Groß] in g bzw. ml. Die Klasse legt der Import je Eintrag fest
 * (`scripts/import-bls4.mjs`), damit hier kein Name geraten werden muss.
 */
export const PORTION_GRAMS = {
  pinch: [2, 5, 10],
  spoon: [10, 20, 35],
  snack: [15, 30, 60],
  slice: [30, 50, 80],
  small: [30, 60, 100],
  ice: [50, 100, 150],
  cake: [80, 130, 180],
  fruit: [100, 150, 220],
  vegetable: [80, 150, 250],
  dairy: [100, 150, 250],
  serving: [100, 180, 260],
  meal: [180, 280, 400],
  shot: [20, 40, 60],
  wine: [100, 150, 250],
  cup: [125, 200, 300],
  drink: [200, 300, 500],
} as const;

export type BlsPortionClass = keyof typeof PORTION_GRAMS;

export interface BlsCatalogEntry extends BlsEntry {
  /** Amtliche englische Bezeichnung. */
  nameEn?: string;
  portion?: BlsPortionClass;
}

/** Nur für Einträge ohne Portionsklasse. */
const CATEGORY_PORTION: Record<FoodCategory, BlsPortionClass> = {
  obst: 'fruit',
  gemuese: 'vegetable',
  backwaren: 'slice',
  kuchen: 'cake',
  suessigkeiten: 'snack',
  herzhaft: 'serving',
  auswaerts: 'meal',
  getraenke: 'drink',
};

/** Versioniert, weil frühere Kataloge dieselben Codes für andere Lebensmittel verwendeten. */
const ID_PREFIX = 'bls-v4-';

export function isBlsFoodId(id: string | undefined): boolean {
  return id !== undefined && id.startsWith(ID_PREFIX);
}

const BLS_CATALOG_URL = '/data/bls4-catalog.json';

let catalogCache: BlsCatalogEntry[] | null = null;
let loadPromise: Promise<BlsCatalogEntry[]> | null = null;

/**
 * Lädt den vollständigen BLS-4.0-Katalog lazy (in-memory gecacht, fehlerresistent).
 * Bei Netzwerk-/Parse-Fehlern wird ein leeres Array zurückgegeben und ein späterer
 * Neuversuch bleibt möglich.
 */
export async function loadBlsCatalog(): Promise<BlsCatalogEntry[]> {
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
        (item): item is BlsCatalogEntry =>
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

const RAW_WEIGHT = 0.6;
const EVERYDAY_SCORE = 300;
/** While still typing: before other words with this beginning, after foods that match in full. */
const EVERYDAY_PREFIX_SCORE = 115;

/** Reihenfolge nach Alltagsnutzen: übliche Lebensmittel zuerst, Rohware nach Zubereitetem. */
export function getEverydayRanking(
  query: string
): (food: { id?: string; nameDe: string; category: FoodCategory }, score: number) => number {
  const { foods, isPrefix, wantsRaw } = readEverydaySearch(query);
  return (food, score) => {
    const position = foods.findIndex(({ key }) => key === food.id || key === food.nameDe);
    if (position >= 0) {
      return isPrefix ? Math.max(score, EVERYDAY_PREFIX_SCORE - position) : EVERYDAY_SCORE - position;
    }
    return !wantsRaw && isRawFood(food) ? score * RAW_WEIGHT : score;
  };
}

/**
 * Durchsucht den BLS-4.0-Katalog. Tippfehler werden nur toleriert, wenn es keinen wörtlichen Treffer gibt.
 */
export function searchBlsCatalog<T extends BlsCatalogEntry>(
  entries: T[],
  query: string,
  category: FoodCategory | 'all' = 'all',
  limit = 30,
  translate: (name: string) => string = (name) => name
): T[] {
  const pool = category === 'all' ? entries : entries.filter((entry) => entry.category === category);
  const max = Math.max(0, limit);
  if (!normalizeSearchText(query)) return pool.slice(0, max);

  const weigh = getEverydayRanking(query);

  const rank = (typos: boolean) =>
    pool
      .map((entry) => {
        const translated = translate(entry.nameDe);
        const isExtraName = translated !== entry.nameDe && translated !== entry.nameEn;
        const aliases = isExtraName ? [...(entry.aliases ?? []), translated] : entry.aliases;
        return { entry, score: weigh(entry, scoreFuzzyMatch(query, entry.nameDe, aliases, typos, entry.nameEn)) };
      })
      .filter(({ score }) => score > 0);

  let hits = rank(false);
  if (hits.length === 0) hits = rank(true);

  return hits
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.entry.nameDe.length - b.entry.nameDe.length ||
        a.entry.nameDe.localeCompare(b.entry.nameDe, 'de')
    )
    .slice(0, max)
    .map(({ entry }) => entry);
}

/** Findet den Eintrag zu einer gespeicherten `FoodItem`-ID; IDs älterer Kataloge ergeben `undefined`. */
export function findBlsEntryById<T extends BlsCatalogEntry>(entries: T[], id: string): T | undefined {
  if (!isBlsFoodId(id)) return undefined;
  const code = id.slice(ID_PREFIX.length).toUpperCase();
  return entries.find((entry) => entry.code === code);
}

/**
 * Konvertiert einen BLS-4.0-Eintrag in ein vollständiges `FoodItem`,
 * sodass es direkt in Schritt 3 („So viele BE sind es“) genutzt werden kann.
 */
export function blsEntryToFoodItem(entry: BlsCatalogEntry): FoodItem {
  const [small, medium, large] = PORTION_GRAMS[entry.portion ?? CATEGORY_PORTION[entry.category]];
  return {
    id: `${ID_PREFIX}${entry.code.toLowerCase()}`,
    nameDe: entry.nameDe,
    nameEn: entry.nameEn,
    aliasesDe: entry.aliases,
    pack: 'de-core',
    category: entry.category,
    khPer100g: entry.khPer100g,
    sugarPer100g: entry.sugarPer100g,
    promptsEn: [],
    portions: [
      { label: 'Klein', grams: small },
      { label: 'Mittel', grams: medium },
      { label: 'Groß', grams: large },
    ],
    visionEnabled: false,
    isLiquid: entry.isLiquid,
  };
}
