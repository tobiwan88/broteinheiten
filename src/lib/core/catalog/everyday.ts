import type { FoodItem } from '../../types/index.ts';
import { EVERYDAY_FOODS, type EverydayFood } from './everydayFoods.ts';
import { normalizeSearchText } from './fuzzy.ts';

const BY_TERM = new Map(
	EVERYDAY_FOODS.flatMap((entry) =>
		entry.terms.split(',').map((term) => [normalizeSearchText(term), entry] as const)
	)
);

/** Below this, a beginning such as "Was" fits too many words. */
const MIN_PREFIX = 4;

/** The shortest term that begins with what has been typed so far: "Haferm" is "Hafermilch". */
function findByPrefix(text: string): EverydayFood | undefined {
	if (text.length < MIN_PREFIX) return undefined;
	let best: string | undefined;
	for (const term of BY_TERM.keys()) {
		if (term.startsWith(text) && (best === undefined || term.length < best.length)) best = term;
	}
	return best === undefined ? undefined : BY_TERM.get(best);
}

const RAW_WORD =
	/(?:^|\s)(?:rohe?[rs]?|trocken\p{L}*|getrocknet\p{L}*|ungekocht\p{L}*|raw|dry|dried|uncooked|сыр\p{L}*|сух\p{L}*)(?=\s|$)/gu;

/** A usual food; `variantId` is null when the word fits several of its variants. */
export interface EverydayHit {
	/** Id of a curated food or name of a BLS entry */
	key: string;
	variantId?: string | null;
}

export interface EverydaySearch {
	/** The usual foods for this query, best first */
	foods: readonly EverydayHit[];
	/** The query is only the beginning of the word */
	isPrefix: boolean;
	wantsRaw: boolean;
}

function readHit(reference: string): EverydayHit {
	const [key = '', variant] = reference.split('#');
	return variant === undefined ? { key } : { key, variantId: variant === '?' ? null : variant };
}

export function readEverydaySearch(query: string): EverydaySearch {
	const text = normalizeSearchText(query);
	const term = text.replace(RAW_WORD, ' ').trim();
	const isDriedFood = BY_TERM.has(text);
	const wantsRaw = !isDriedFood && term !== text;
	const exact = BY_TERM.get(isDriedFood ? text : term);
	const entry = exact ?? (wantsRaw ? undefined : findByPrefix(term));
	return {
		foods: ((wantsRaw ? entry?.raw : entry?.foods) ?? []).map(readHit),
		isPrefix: exact === undefined,
		wantsRaw,
	};
}

/** The variant that a common word within a longer query stands for ("Käsespätzle mit Salat"). */
export function findEverydayVariant(foodId: string, words: readonly string[]): string | null | undefined {
	for (let length = Math.min(words.length, 4); length > 0; length -= 1) {
		for (let start = 0; start + length <= words.length; start += 1) {
			const entry = BY_TERM.get(words.slice(start, start + length).join(' '));
			const hit = entry?.foods.map(readHit).find(({ key }) => key === foodId);
			if (hit?.variantId !== undefined) return hit.variantId;
		}
	}
	return undefined;
}

/** Only the food itself: "Milchreis mit Banane roh" is a finished dish. */
const RAW = /,\s*roh$|^(?!.*\s(?:mit|und)\s).*(?<!sauce)\sroh$/i;
const DRY_GOODS =
	/^(?!.*\smit\s|Rote |Paniermehl).*(?:\sreif|(?:teigwaren|klößchen).*\sgetrocknet|Instantpulver|(?:\s|vollkorn)(?:mehl|grieß|schrot|grütze|kleie|stärke|graupen)(?:,\s*Type \d+)?|mehl)$/i;
/** Below this, raw or cooked makes no difference that matters. */
const MIN_RAW_CARBS = 15;

type NamedFood = Pick<FoodItem, 'nameDe' | 'category'>;

/** Sold raw or dry: not what is on the plate, so it ranks behind prepared food. Fruit is eaten raw. */
export function isRawFood({ nameDe, category }: NamedFood): boolean {
	return category !== 'obst' && (RAW.test(nameDe) || DRY_GOODS.test(nameDe));
}

/** Raw goods whose carb value would be far too high for what ends up on the plate. */
export function needsRawLabel(food: NamedFood & { khPer100g: number }): boolean {
	return food.khPer100g >= MIN_RAW_CARBS && isRawFood(food);
}
