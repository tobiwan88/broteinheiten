import type { FoodCategory, FoodItem } from '../../types/index.ts';
import { blsEntryToFoodItem, getEverydayRanking, searchBlsCatalog, type BlsCatalogEntry } from './bls.ts';
import { normalizeSearchText, scoreFuzzyMatch } from './fuzzy.ts';
import { findVariantInQuery } from './variants.ts';

export interface FoodHit {
	food: FoodItem;
	/** The variant named in the query, e.g. "Cola light" */
	variantId?: string;
}

type Candidate = FoodHit & { rest?: string };

/** For a query that names nothing but a variant ("Vollkorn") */
const VARIANT_ONLY_SCORE = 60;

interface FoodSearch {
	query: string;
	/** Own catalog; wins over a BLS entry with the same name */
	curated: readonly FoodItem[];
	bls: BlsCatalogEntry[];
	category?: FoodCategory | 'all';
	blsLimit?: number;
	/** Makes translated names searchable */
	translate?: (name: string) => string;
	/** `translate` returns English names */
	english?: boolean;
}

/** Searches both catalogs as one list. Typos only count when nothing matches literally. */
export function searchFoods({
	query,
	curated,
	bls,
	category = 'all',
	blsLimit = 25,
	translate = (name) => name,
	english = false,
}: FoodSearch): FoodHit[] {
	const own = category === 'all' ? curated : curated.filter((food) => food.category === category);
	const names = new Set(own.map((food) => normalizeSearchText(food.nameDe)));
	const weigh = getEverydayRanking(query);
	const pool: Candidate[] = [
		...own.map((food) => ({
			food,
			...findVariantInQuery(food, query, translate),
		})),
		...searchBlsCatalog(bls, query, category, blsLimit, translate)
			.filter((entry) => !names.has(normalizeSearchText(entry.nameDe)))
			.map((entry) => ({ food: blsEntryToFoodItem(entry) })),
	];

	const rank = (typos: boolean) =>
		pool
			.map((hit) => {
				const { nameDe, nameEn, aliasesDe = [] } = hit.food;
				const translated = translate(nameDe);
				const isEnglish = english && translated !== nameDe;
				const aliases = isEnglish ? aliasesDe : [...aliasesDe, translated];
				const scoreFor = (text: string) =>
					scoreFuzzyMatch(text, nameDe, aliases, typos, isEnglish ? translated : nameEn);
				const variantScore =
					hit.rest === undefined ? 0 : hit.rest ? scoreFor(hit.rest) : VARIANT_ONLY_SCORE;
				const score = Math.max(scoreFor(query), variantScore);
				return { hit, score: weigh(hit.food, score) };
			})
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score)
			.map(({ hit: { food, variantId } }) => ({ food, variantId }));

	const literal = rank(false);
	return literal.length > 0 ? literal : rank(true);
}

const WARM_UP_CHUNK = 500;

/** Fills the search index in small steps, so the first keystroke does not pay for all of it. */
export async function warmUpSearch(entries: BlsCatalogEntry[]): Promise<void> {
	for (let start = 0; start < entries.length; start += WARM_UP_CHUNK) {
		searchBlsCatalog(entries.slice(start, start + WARM_UP_CHUNK), 'a');
		await new Promise((resolve) => setTimeout(resolve));
	}
}
