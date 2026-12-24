import type { FoodItem } from '../../types/index.ts';
import { normalizeSearchText, tokenizeSearchText } from './fuzzy.ts';

const SUGAR_FREE =
	/(?:^|\s)(?:zero|light|lite|diet|zuckerfrei\p{L}*|ungesuesst\p{L}*|sugar ?free|unsweetened|(?:ohne|without|no|без) (?:zucker|sugar|сахара)|зеро|лаит)(?=\s|$)/gu;
const NEGATION = /(?:^|\s)(?:ohne|without|no|без)\s/;
const CONNECTOR = /(?:^|\s)(?:mit|with|с)(?=\s|$)/gu;
const MIN_WORD = 5;

function isSameWord(query: string, word: string): boolean {
	// "alkoholfreies" is "alkoholfrei"
	return query === word || (word.length >= MIN_WORD && query.startsWith(word) && query.length - word.length <= 2);
}

function words(text: string): string[] {
	return tokenizeSearchText(normalizeSearchText(text)).filter((word) => word.length >= MIN_WORD);
}

export interface VariantMatch {
	variantId: string;
	/** What is left of the query and still has to match the food; empty if nothing is */
	rest: string;
}

/**
 * The variant a search asks for: "Cola light" means the sugar-free one, "Apfelsaft" the pure juice.
 * Words of the food's own name say nothing about the variant.
 */
export function findVariantInQuery(
	food: FoodItem,
	query: string,
	translate: (text: string) => string = (text) => text
): VariantMatch | undefined {
	const { variants = [] } = food;
	if (variants.length === 0) return undefined;
	const text = normalizeSearchText(query);
	const withoutSugarFree = text.replace(SUGAR_FREE, ' ').trim();
	if (food.isLiquid && withoutSugarFree !== text) {
		const sugarFree = variants.find(({ khPer100g }) => khPer100g === 0);
		if (sugarFree) return { variantId: sugarFree.id, rest: withoutSugarFree };
	}
	if (NEGATION.test(text)) return undefined;

	const nameWords = [...words(food.nameDe), ...words(translate(food.nameDe))];
	const queryWords = words(query).filter((word) => !nameWords.includes(word));
	for (const { id, label } of variants) {
		const labelWords = [...words(label), ...words(translate(label))];
		const match = queryWords.find((word) => labelWords.some((other) => isSameWord(word, other)));
		if (match) return { variantId: id, rest: text.replace(match, '').replace(CONNECTOR, '').trim() };
	}
	return undefined;
}
