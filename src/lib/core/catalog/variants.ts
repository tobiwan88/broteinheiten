import type { FoodItem, FoodVariant } from '../../types/index.ts';
import { findEverydayVariant } from './everyday.ts';
import { normalizeSearchText, tokenizeSearchText } from './fuzzy.ts';

const SUGAR_FREE =
	/(?:^|\s)(?:zero|light|lite|diet|max|zuckerfrei\p{L}*|ungesuesst\p{L}*|sugar ?free|unsweetened|(?:ohne|without|no|без) (?:zucker|sugar|сахара)|зеро|лаит)(?=\s|$)/gu;
const NEGATION = /(?:^|\s)(ohne|without|no|без) (\p{L}+)/u;
const CONNECTOR = /(?:^|\s)(?:mit|with|с)(?=\s|$)/gu;
/** From here on, a word may carry an ending: "alkoholfreies" is "alkoholfrei". */
const MIN_INFLECTED = 5;
const MIN_WORD = 4;
const FILLER = new Set(['ohne', 'with', 'without', 'oder', 'und', 'and', 'einem', 'einer']);
/** Letters between the parts of a compound: "Weihnachtsgebäck", "Mandelnmuffin" */
const LINKING = /^(?:s|n|en|e)$/;

function isSameWord(query: string, word: string): boolean {
	return (
		query === word ||
		(word.length >= MIN_INFLECTED && query.startsWith(word) && query.length - word.length <= 2)
	);
}

function words(text: string): string[] {
	return tokenizeSearchText(normalizeSearchText(text)).filter(
		(word) => word.length >= MIN_WORD && !FILLER.has(word)
	);
}

export interface VariantMatch {
	/** Null when the query asks for something else than the usual food, but not for which variant */
	variantId: string | null;
	/** What is left of the query and still has to match the food; empty if nothing is */
	rest: string;
	/** The query names this variant of this food in full: "Vollkornbrötchen", "Käsespätzle" */
	isFullName?: true;
}

interface NamedVariant {
	id: string;
	khPer100g: number;
	/** Label without additions in brackets, for a match in full */
	names: string[];
	labels: string[];
	words: string[];
}

function readVariants(variants: readonly FoodVariant[], translate: (text: string) => string): NamedVariant[] {
	return variants.map(({ id, label, khPer100g }) => {
		const labels = [label, translate(label)];
		return {
			id,
			khPer100g,
			names: labels.flatMap((text) => text.replace(/\(.*\)/, '').split(' / ')).map(normalizeSearchText),
			labels: labels.map(normalizeSearchText),
			words: labels.flatMap(words),
		};
	});
}

/** The only match, or null if the query fits variants with different values. */
function pick(matches: readonly NamedVariant[]): string | null {
	const [first] = matches;
	return first && matches.every(({ khPer100g }) => khPer100g === first.khPer100g) ? first.id : null;
}

/** "Schokomuffin", "Zartbitterschokolade": the variant in front of the food's own name. */
function findInCompound(
	queryWord: string,
	nameWords: readonly string[],
	variants: readonly NamedVariant[]
): NamedVariant[] {
	const name = nameWords.find((word) => queryWord.endsWith(word) && queryWord.length > word.length);
	if (!name) return [];
	const modifier = queryWord.slice(0, -name.length);
	return variants.filter((variant) =>
		variant.words.some(
			(word) =>
				modifier === word ||
				(modifier.length >= MIN_WORD && word.startsWith(modifier)) ||
				(modifier.startsWith(word) && LINKING.test(modifier.slice(word.length)))
		)
	);
}

/**
 * The variant a search asks for: "Cola light" means the sugar-free one, "Käsespätzle" the one with
 * cheese. The food's own name says nothing about the variant, unless a variant has the same name.
 */
export function findVariantInQuery(
	food: FoodItem,
	query: string,
	translate: (text: string) => string = (text) => text
): VariantMatch | undefined {
	if (!food.variants?.length) return undefined;
	const text = normalizeSearchText(query);
	const withoutSugarFree = text.replace(SUGAR_FREE, ' ').trim();
	if (food.isLiquid && withoutSugarFree !== text) {
		const sugarFree = food.variants.find(({ khPer100g }) => khPer100g === 0);
		if (sugarFree) return { variantId: sugarFree.id, rest: withoutSugarFree };
	}

	const variants = readVariants(food.variants, translate);
	const named = variants.filter(({ names }) => names.includes(text));
	if (named.length > 0) return { variantId: pick(named), rest: '', isFullName: true };

	const negation = NEGATION.exec(text);
	if (negation) {
		const [phrase, , missing = ''] = negation;
		const matches = variants.filter(({ labels }) =>
			labels.some((label) => NEGATION.exec(label)?.[2] === missing)
		);
		return { variantId: pick(matches), rest: text.replace(phrase, '').trim() };
	}

	const names = [food.nameDe, translate(food.nameDe)];
	const mainWords = names.flatMap((name) => words(name.split(' / ', 1)[0] ?? ''));
	const nameWords = names.flatMap(words);
	const queryWords = words(query).filter((word) => !mainWords.includes(word));

	for (const word of queryWords) {
		const compound = findInCompound(word, nameWords, variants);
		if (compound.length > 0) {
			return { variantId: pick(compound), rest: text.replace(word, '').trim(), isFullName: true };
		}
	}

	const matched = variants.map((variant) => ({
		variant,
		found: queryWords.filter((word) => variant.words.some((other) => isSameWord(word, other))),
	}));
	const most = Math.max(...matched.map(({ found }) => found.length));
	if (most === 0) {
		const everyday = findEverydayVariant(food.id, tokenizeSearchText(text));
		return everyday === undefined ? undefined : { variantId: everyday, rest: text };
	}
	const best = matched.filter(({ found }) => found.length === most);
	const rest = best
		.flatMap(({ found }) => found)
		.reduce((left, word) => left.replace(word, ''), text)
		.replace(CONNECTOR, '')
		.replace(/\s+/g, ' ')
		.trim();
	return { variantId: pick(best.map(({ variant }) => variant)), rest };
}
