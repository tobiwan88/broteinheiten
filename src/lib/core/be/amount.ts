export type AmountLocale = 'de' | 'en' | 'ru';

export interface AmountOptions {
	/** Resolves "1.000" (de) and "1,000" (en). Without it, or on a mismatch, both are rejected. */
	locale?: AmountLocale;
	/** Inclusive. */
	min?: number;
	/** Inclusive. */
	max?: number;
}

/** Largest single amount in g or ml. */
export const MAX_AMOUNT = 5000;

const GROUP_SEPARATOR: Record<AmountLocale, string | null> = { de: '.', en: ',', ru: null };
const PLAIN = /^\d+$/;
const DECIMAL = /^(\d+)[.,](\d+)$/;
// The same separator between all groups, then optionally a different one before the decimals.
const GROUPED = /^([1-9]\d{0,2}(?:([., '])\d{3})(?:\2\d{3})*)(?:(?!\2)[.,](\d{1,3}))?$/;

function toNumber(raw: string, locale?: AmountLocale): number | null {
	const text = raw.trim().replace(/\s/g, ' ').replace(/’/g, "'");
	if (PLAIN.test(text)) return Number(text);

	const grouped = GROUPED.exec(text);
	if (grouped) {
		const [, integer = '', separator = '', decimals] = grouped;
		const digits = integer.replaceAll(separator, '');
		const isDecimalMark = separator === '.' || separator === ',';
		// "1.000" could be a thousand or one: only the writer's own convention settles it.
		const ambiguous = isDecimalMark && decimals === undefined && digits.length <= 6;
		if (ambiguous && !(locale && GROUP_SEPARATOR[locale] === separator)) return null;
		return Number(`${digits}.${decimals ?? '0'}`);
	}

	const decimal = DECIMAL.exec(text);
	if (!decimal) return null;
	const [, integer = '', decimals = ''] = decimal;
	// Three or more decimals look like a mistyped thousands group, except in "0,125".
	if (decimals.length > 2 && integer !== '0') return null;
	return Number(`${integer}.${decimals}`);
}

/** Parses user input with DE/EN/RU separators. Null means invalid, ambiguous or out of range. */
export function parseAmount(raw: string, options: AmountOptions = {}): number | null {
	const { locale, min = 0, max = Number.MAX_SAFE_INTEGER } = options;
	const value = toNumber(raw, locale);
	return value !== null && value >= min && value <= max ? value : null;
}
