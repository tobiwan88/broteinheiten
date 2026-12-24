import type { ConfirmationSubject, FoodItem, MealEntry, StoredMealEntry } from '../../types/index.ts';
import { calculateBE, calculateCarbs, calculateKE } from '../be/calculator.ts';
import { getAmountUnit, type PortionOption } from '../be/portion.ts';
import { FOOD_MAP } from '../catalog/foods.ts';
import { getToppings, type Topping } from '../catalog/toppings.ts';
import { createMealEntryId, nowIso } from './entry.ts';

/** Id of the choice that stands for the food's general value instead of a specific variant. */
export const GENERAL_VARIANT_ID = 'general';

export interface VariantOption {
	id: string;
	label: string;
	khPer100g: number;
	sugarPer100g?: number;
	note?: string;
}

/**
 * The variants to choose from. The first match for the food's own value is the default; without
 * one, "Nicht sicher" stands for it, so the value in use always belongs to a visible choice.
 */
export function getVariantOptions(food: FoodItem): { options: VariantOption[]; defaultId: string } {
	const variants = food.variants ?? [];
	const match = variants.find(({ khPer100g }) => khPer100g === food.khPer100g);
	if (match) return { options: variants, defaultId: match.id };
	const general: VariantOption = {
		id: GENERAL_VARIANT_ID,
		label: 'Nicht sicher',
		khPer100g: food.khPer100g,
		sugarPer100g: food.sugarPer100g,
	};
	return { options: variants.length > 0 ? [general, ...variants] : [], defaultId: general.id };
}

interface ResultInput {
	subject: ConfirmationSubject;
	amount: number;
	variant?: VariantOption;
	toppings: readonly Topping[];
	portion?: PortionOption;
}

/** Exact carbs of the amount plus toppings, which do not scale with it. */
export function calculateResultCarbs(
	amount: number,
	khPer100g: number,
	toppings: readonly Topping[]
): number {
	return toppings.reduce((sum, { carbsGrams }) => sum + carbsGrams, calculateCarbs(amount, khPer100g));
}

const LABEL_SEPARATOR = ' · ';

function describeChoices(
	variant: VariantOption | undefined,
	toppings: readonly Topping[]
): Pick<MealEntry, 'variantId' | 'variantLabel'> {
	const chosen = variant?.id === GENERAL_VARIANT_ID ? undefined : variant;
	const labels = [...(chosen ? [chosen] : []), ...toppings].map(({ label }) => label);
	return {
		...(chosen ? { variantId: chosen.id } : {}),
		...(labels.length > 0 ? { variantLabel: labels.join(LABEL_SEPARATOR) } : {}),
	};
}

export function createResultEntry(input: ResultInput): StoredMealEntry {
	const { subject, amount, variant, toppings, portion } = input;
	const base = subject.kind === 'food' ? subject.food : subject;
	const { khPer100g } = variant ?? base;
	const carbsGrams = calculateResultCarbs(amount, khPer100g, toppings);
	const sugarPer100g =
		variant?.sugarPer100g ?? (khPer100g === base.khPer100g ? base.sugarPer100g : undefined);
	return {
		id: createMealEntryId(),
		timestamp: nowIso(),
		name: subject.kind === 'food' ? subject.food.nameDe : subject.name,
		...(subject.kind === 'food' && subject.food.nameEn ? { nameEn: subject.food.nameEn } : {}),
		source: subject.source,
		grams: amount,
		unit: getAmountUnit(subject),
		khPer100g,
		carbsGrams,
		be: calculateBE(carbsGrams),
		ke: calculateKE(carbsGrams),
		...(sugarPer100g !== undefined ? { sugarPer100g } : {}),
		...describeChoices(variant, toppings),
		...(portion?.label ? { portionLabel: portion.label } : {}),
		...(subject.kind === 'food' ? { foodId: subject.food.id } : {}),
		...(subject.kind === 'food' && subject.confidence !== undefined
			? { confidence: subject.confidence }
			: {}),
		...(subject.kind === 'nutrition' && subject.barcode ? { barcode: subject.barcode } : {}),
	};
}

export interface EntryChoices {
	/** Undefined for foods without variants */
	variantId?: string;
	toppingIds: readonly string[];
}

/** What can be chosen for a logged entry, and what is. Null for foods without such choices. */
export function getEntryChoices(entry: MealEntry) {
	const food = entry.foodId ? FOOD_MAP[entry.foodId] : undefined;
	if (!food) return null;
	const variants = getVariantOptions(food).options;
	const toppings = getToppings(food);
	if (variants.length === 0 && toppings.length === 0) return null;
	const labels = entry.variantLabel?.split(LABEL_SEPARATOR) ?? [];
	const variant =
		variants.find(({ id }) => id === (entry.variantId ?? GENERAL_VARIANT_ID)) ??
		variants.find(({ khPer100g }) => khPer100g === entry.khPer100g);
	const chosen: EntryChoices = {
		variantId: variant?.id,
		toppingIds: toppings.filter(({ label }) => labels.includes(label)).map(({ id }) => id),
	};
	return { food, variants, toppings, chosen };
}

/** Changes variant and toppings and recalculates the carbs; the amount stays. */
export function withChoices(entry: StoredMealEntry, choices: EntryChoices): StoredMealEntry {
	const available = getEntryChoices(entry);
	if (!available) return entry;
	const { variants, chosen } = available;
	const variant = variants.find(({ id }) => id === choices.variantId);
	const toppings = available.toppings.filter(({ id }) => choices.toppingIds.includes(id));
	const variantChanged = variant !== undefined && variant.id !== chosen.variantId;
	const khPer100g = variantChanged ? variant.khPer100g : entry.khPer100g;
	const carbsGrams = calculateResultCarbs(entry.grams, khPer100g, toppings);
	const next: StoredMealEntry = {
		...entry,
		khPer100g,
		carbsGrams,
		be: calculateBE(carbsGrams),
		ke: calculateKE(carbsGrams),
		...(variantChanged ? { sugarPer100g: variant.sugarPer100g } : {}),
	};
	delete next.variantId;
	delete next.variantLabel;
	return { ...next, ...describeChoices(variant, toppings) };
}
