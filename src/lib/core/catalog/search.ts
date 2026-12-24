import type { FoodCategory, FoodItem } from '../../types/index.ts';
import { blsEntryToFoodItem, getEverydayRanking, searchBlsCatalog, type BlsCatalogEntry } from './bls.ts';
import { normalizeSearchText, scoreFuzzyMatch } from './fuzzy.ts';
import { readEverydaySearch } from './everyday.ts';
import { findVariantInQuery, type VariantMatch } from './variants.ts';

export interface FoodHit {
	food: FoodItem;
	/** The variant named in the query, e.g. "Cola light"; null if the user has to choose one */
	variantId?: string | null;
	/** Nothing matches the query as typed: this food only has a similar name */
	isSimilarName?: true;
}

type Candidate = { food: FoodItem } & Partial<VariantMatch>;

/** For a query that names nothing but a variant ("Vollkorn") */
const VARIANT_ONLY_SCORE = 60;
/** "Vollkornbrötchen" is a name, though the food is called "Brötchen": right behind equal names */
const VARIANT_NAME_SCORE = 170;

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
	const everyday = readEverydaySearch(query);
	const findVariant = (food: FoodItem): Partial<VariantMatch> | undefined => {
		const usual = everyday.foods.find(({ key }) => key === food.id);
		if (!usual) return findVariantInQuery(food, query, translate);
		if (usual.variantId !== undefined || !everyday.isPrefix) return { variantId: usual.variantId };
		return undefined;
	};
	const pool: Candidate[] = [
		...own.map((food) => ({ food, ...findVariant(food) })),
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
				const score = Math.max(scoreFor(query), scoreVariant(hit, scoreFor));
				return { hit, score: weigh(hit.food, score) };
			})
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score)
			.map(({ hit: { food, variantId } }): FoodHit => ({
				food,
				variantId,
				...(typos ? { isSimilarName: true } : {}),
			}));

	const literal = rank(false);
	return literal.length > 0 ? literal : rank(true);
}

function scoreVariant({ rest, isFullName }: Candidate, scoreFor: (text: string) => number): number {
	if (rest === undefined) return 0;
	if (isFullName) return rest && scoreFor(rest) === 0 ? 0 : VARIANT_NAME_SCORE;
	return rest ? scoreFor(rest) : VARIANT_ONLY_SCORE;
}

const WARM_UP_CHUNK = 500;

/** Fills the search index in small steps, so the first keystroke does not pay for all of it. */
export async function warmUpSearch(entries: BlsCatalogEntry[]): Promise<void> {
	for (let start = 0; start < entries.length; start += WARM_UP_CHUNK) {
		searchBlsCatalog(entries.slice(start, start + WARM_UP_CHUNK), 'a');
		await new Promise((resolve) => setTimeout(resolve));
	}
}
