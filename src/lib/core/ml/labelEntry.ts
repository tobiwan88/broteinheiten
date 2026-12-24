import type { AmountUnit } from '../../types/index.ts';
import { checkEnergy } from './energyCheck.ts';

/** What a carb value on a label refers to. */
export type CarbBasis = '100g' | '100ml' | 'portion-g' | 'portion-ml';

/** A carb value the user took from the label. */
export interface LabelEntry {
	carbs: number | null;
	basis: CarbBasis | null;
	/** Size of the portion, for the portion bases only */
	portion: number | null;
}

/** Values the scan read but could not confirm, per 100 g or ml. */
export interface UnconfirmedValues {
	sugar?: number;
	kcal?: number;
}

/** `impossible`: more carbs than food; the others are reasons to look at the label again. */
export type EntryDoubt = 'impossible' | 'sugar' | 'energy';

export const isPortion = (basis: CarbBasis | null): boolean => basis?.startsWith('portion') ?? false;

export const unitOf = (basis: CarbBasis): AmountUnit => (basis.endsWith('ml') ? 'ml' : 'g');

function convert({ carbs, basis, portion }: LabelEntry): number | null {
	if (carbs === null || basis === null) return null;
	if (!isPortion(basis)) return carbs;
	return portion ? (carbs / portion) * 100 : null;
}

/** Carbs per 100 g or ml; null while something is missing or when the value is impossible. */
export function carbsPer100(entry: LabelEntry): number | null {
	const value = convert(entry);
	return value !== null && value <= 100 ? value : null;
}

/** Compares the entry with everything else known about the label. */
export function findDoubt(
	entry: LabelEntry,
	{ sugar, kcal }: UnconfirmedValues
): EntryDoubt | null {
	const value = convert(entry);
	if (value === null) return null;
	if (value > 100) return 'impossible';
	if (sugar !== undefined && sugar > value + 0.5) return 'sugar';
	return checkEnergy({ khPer100g: value, kcalPer100g: kcal }) === 'contradicts' ? 'energy' : null;
}
