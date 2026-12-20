import type { BlsEntry, FoodItem } from '../../types/index.ts';
import { blsEntryToFoodItem, searchBlsCatalog } from '../catalog/bls.ts';
import { FOODS } from '../catalog/foods.ts';
import { normalizeSearchText, scoreFuzzyMatch, tokenizeSearchText } from '../catalog/fuzzy.ts';

const BOILERPLATE_WORDS = new Set(
  [
    'nährwerte',
    'nährwertangaben',
    'nährwertinformationen',
    'zutaten',
    'zutatenverzeichnis',
    'energie',
    'brennwert',
    'kohlenhydrate',
    'davon',
    'zucker',
    'ballaststoffe',
    'eiweiß',
    'fett',
    'salz',
    'portion',
    'kcal',
    'mindestens',
    'haltbar',
    'lagerung',
    'lagern',
    'trocken',
    'kühl',
    'gewicht',
    'netto',
    'brutto',
    'füllmenge',
    'bio',
    'frisch',
    'klasse',
    'herkunft',
    'ursprung',
    'deutschland',
    'spanien',
    'china',
    'italien',
    'supermarkt',
    'gmbh',
    'euro',
    'eur',
    'preis',
    'artikel',
    'ingredients',
    'nutrition',
    'energy',
    'protein',
    'serving',
    'packung',
    'stück',
    'inhalt',
  ].map(normalizeSearchText)
);

const IGNORED_LINE_REGEX =
  /^\s*(?:zutaten(?:verzeichnis)?|ingredients|состав|kann\s+spuren|may\s+contain|может\s+содержать|mindestens\s+haltbar|best\s+before)/i;

const ALPHABETIC_WORD_REGEX = /^\p{L}+$/u;
const MAX_CANDIDATES = 40;
const MIN_CATALOG_SCORE = 85;

interface CandidatePhrase {
  raw: string;
  normalized: string;
  isBigram: boolean;
}

interface ScoredMatch {
  item: FoodItem;
  score: number;
  normalizedName: string;
}

function extractCandidates(rawText: string): CandidatePhrase[] {
  const seen = new Set<string>();
  const candidates: CandidatePhrase[] = [];

  const pushCandidate = (raw: string, isBigram: boolean) => {
    const normalized = normalizeSearchText(raw);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    candidates.push({ raw, normalized, isBigram });
  };

  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    if (candidates.length >= MAX_CANDIDATES) break;
    if (IGNORED_LINE_REGEX.test(line)) continue;

    const words = line
      .split(/[\s,.;:!?()[\]{}/|\\"'„“‚‘«»*+–—-]+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 0);

    const eligibleBigramTokens: string[] = [];

    for (const word of words) {
      if (!ALPHABETIC_WORD_REGEX.test(word)) {
        eligibleBigramTokens.length = 0;
        continue;
      }

      const norm = normalizeSearchText(word);
      if (!norm || BOILERPLATE_WORDS.has(norm)) {
        eligibleBigramTokens.length = 0;
        continue;
      }

      if (word.length >= 4 && word.length <= 35) {
        pushCandidate(word, false);
        if (candidates.length >= MAX_CANDIDATES) break;
      }

      if (word.length >= 3 && word.length <= 30) {
        eligibleBigramTokens.push(word);
        if (eligibleBigramTokens.length >= 2) {
          const prev = eligibleBigramTokens[eligibleBigramTokens.length - 2];
          if (prev) {
            pushCandidate(`${prev} ${word}`, true);
            if (candidates.length >= MAX_CANDIDATES) break;
          }
        }
      } else {
        eligibleBigramTokens.length = 0;
      }
    }
  }

  return candidates;
}

function scoreBlsCandidate(candidate: CandidatePhrase, entry: BlsEntry): number {
  const normName = normalizeSearchText(entry.nameDe);
  const nameTokens = tokenizeSearchText(normName);
  const query = candidate.normalized;

  if (normName === query) {
    return candidate.isBigram ? 1020 : 1000;
  }

  if (candidate.isBigram) {
    if (normName.startsWith(`${query} `)) return 960;
    if (normName.includes(` ${query} `) || normName.endsWith(` ${query}`)) return 900;
    return 0;
  }

  if (normName.startsWith(`${query} `)) return 920;
  if (nameTokens.includes(query)) return 860;
  if (query.length >= 5 && normName.startsWith(query)) return 800;

  return 0;
}

function scoreCatalogCandidate(candidate: CandidatePhrase, food: FoodItem): number {
  const normName = normalizeSearchText(food.nameDe);
  const normAliases = (food.aliasesDe ?? []).map(normalizeSearchText).filter(Boolean);
  const query = candidate.normalized;

  if (normName === query) {
    return candidate.isBigram ? 1040 : 1020;
  }
  if (normAliases.includes(query)) {
    return candidate.isBigram ? 990 : 970;
  }

  const baseScore = scoreFuzzyMatch(candidate.raw, food.nameDe, food.aliasesDe ?? []);
  if (baseScore < MIN_CATALOG_SCORE) return 0;

  if (normName.startsWith(`${query} `)) return candidate.isBigram ? 980 : 940;
  const nameTokens = tokenizeSearchText(normName);
  if (!candidate.isBigram && nameTokens.includes(query)) return 890;

  return 700 + Math.min(150, baseScore);
}

/**
 * Sucht eindeutige Lebensmittel-Treffer in freiem OCR-Text (z. B. Schildern/Verpackungsvorderseiten).
 * Nutzt zuerst den kuratierten Katalog und ergänzend BLS 4.0.
 */
export function matchFoodsInOcrText(
  rawText: string,
  blsEntries: BlsEntry[],
  limit = 3
): FoodItem[] {
  if (limit <= 0 || rawText.trim().length < 3) return [];

  const candidates = extractCandidates(rawText);
  if (candidates.length === 0) return [];

  const bestByName = new Map<string, ScoredMatch>();

  const record = (item: FoodItem, score: number) => {
    if (score <= 0) return;
    const normalizedName = normalizeSearchText(item.nameDe);
    const existing = bestByName.get(normalizedName);
    // Prefer higher score, then shorter canonical name
    if (
      !existing ||
      score > existing.score ||
      (score === existing.score && item.nameDe.length < existing.item.nameDe.length)
    ) {
      bestByName.set(normalizedName, { item, score, normalizedName });
    }
  };

  for (const candidate of candidates) {
    for (const food of FOODS) {
      const score = scoreCatalogCandidate(candidate, food);
      if (score > 0) record(food, score);
    }

    if (blsEntries.length > 0) {
      const blsHits = searchBlsCatalog(blsEntries, candidate.raw, 'all', 3);
      for (const entry of blsHits) {
        const score = scoreBlsCandidate(candidate, entry);
        if (score > 0) {
          record(blsEntryToFoodItem(entry), score);
        }
      }
    }
  }

  return Array.from(bestByName.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.nameDe.localeCompare(b.item.nameDe, 'de');
    })
    .slice(0, limit)
    .map((m) => m.item);
}
