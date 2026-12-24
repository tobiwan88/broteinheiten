import type { BlsEntry, FoodItem } from '../../types/index.ts';
import { blsEntryToFoodItem } from '../catalog/bls.ts';
import { FOODS } from '../catalog/foods.ts';
import { normalizeSearchText, scoreFuzzyMatch } from '../catalog/fuzzy.ts';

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
/** Allein kein Lebensmittel: "Rote Linsen" soll nicht "Rote Grütze" finden. */
const COLOR_WORD_REGEX = /^(?:rot|weiss|gruen|gelb|schwarz|braun|blau)(?:e[rsnm]?)?$/;
const MAX_CANDIDATES = 40;
/**
 * Nur ganze Wörter im Namenskern (ab 130) oder ganze Aliasse zählen. Wortenden (120) nicht:
 * "Brot" auf einer Packung ist kein Beleg für "Vollkornbrot".
 */
const MIN_CATALOG_SCORE = 125;
/** "Apfelsaft naturtrüb" belegt mehr als "Apfelsaft" allein. */
const BIGRAM_BONUS = 20;
/** Bei gleichem Treffer gewinnt der kuratierte Katalog vor BLS 4.0. */
const CURATED_BONUS = 5;

interface CandidatePhrase {
  text: string;
  isBigram: boolean;
}

interface ScoredMatch {
  item: FoodItem;
  score: number;
}

function extractCandidates(rawText: string): CandidatePhrase[] {
  const seen = new Set<string>();
  const candidates: CandidatePhrase[] = [];

  const pushCandidate = (raw: string, isBigram: boolean) => {
    const normalized = normalizeSearchText(raw);
    if (!normalized || seen.has(normalized)) return;
    if (!isBigram && COLOR_WORD_REGEX.test(normalized)) return;
    seen.add(normalized);
    candidates.push({ text: normalized, isBigram });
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

function scoreMatch({ text, isBigram }: CandidatePhrase, name: string, aliases?: string[]): number {
  // Ohne Tippfehler-Toleranz: OCR-Bruchstücke ergeben sonst beliebige Lebensmittel
  const score = scoreFuzzyMatch(text, name, aliases, false);
  if (score < MIN_CATALOG_SCORE) return 0;
  // "Russisch-Brot" ist wie "Vollkornbrot" ein eigenes Lebensmittel
  const compoundEnds = name.split('-').slice(1).map(normalizeSearchText);
  if (!isBigram && compoundEnds.some((end) => end.startsWith(text))) return 0;
  return score + (isBigram ? BIGRAM_BONUS : 0);
}

/**
 * Sucht eindeutige Lebensmittel-Treffer in freiem OCR-Text (z. B. Schildern/Verpackungsvorderseiten)
 * im kuratierten Katalog und in BLS 4.0.
 */
export function matchFoodsInOcrText(
  rawText: string,
  blsEntries: readonly BlsEntry[],
  limit = 3
): FoodItem[] {
  const candidates = extractCandidates(rawText);
  const bestByName = new Map<string, ScoredMatch>();

  const record = (name: string, score: number, getItem: () => FoodItem) => {
    const key = normalizeSearchText(name);
    if (score > (bestByName.get(key)?.score ?? 0)) bestByName.set(key, { item: getItem(), score });
  };

  for (const candidate of candidates) {
    for (const food of FOODS) {
      const score = scoreMatch(candidate, food.nameDe, food.aliasesDe);
      if (score > 0) record(food.nameDe, score + CURATED_BONUS, () => food);
    }
    for (const entry of blsEntries) {
      const score = scoreMatch(candidate, entry.nameDe, entry.aliases);
      if (score > 0) record(entry.nameDe, score, () => blsEntryToFoodItem(entry));
    }
  }

  return Array.from(bestByName.values())
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.item.nameDe.length - b.item.nameDe.length ||
        a.item.nameDe.localeCompare(b.item.nameDe, 'de')
    )
    .slice(0, limit)
    .map(({ item }) => item);
}
