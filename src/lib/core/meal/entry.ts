import type { MealEntry, MealTotals, StoredMealEntry } from '../../types/index.ts';
import { MAX_AMOUNT } from '../be/amount.ts';
import { calculateBE, calculateCarbs, calculateKE, round1 } from '../be/calculator.ts';
import { FOOD_MAP } from '../catalog/foods.ts';
import { createId } from '../id.ts';

/** Upper bound for a direct carbs entry; more is a typo. */
export const MAX_DIRECT_CARBS = 500;

const SOURCES: readonly MealEntry['source'][] = ['barcode', 'ocr', 'vision', 'manual', 'carbs'];
const OPTIONAL_STRINGS = ['nameEn', 'foodId', 'variantId', 'variantLabel', 'portionLabel', 'barcode'] as const;
const OPTIONAL_NUMBERS = ['sugarPer100g', 'confidence'] as const;

export function isAmount(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function isText(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0;
}

export function nowIso(): string {
	return new Date().toISOString();
}

export function createMealEntryId(): string {
	return createId('meal');
}

/** Validates an entry, drops malformed optional metadata and fills in the unit, BE and KE. */
export function readMealEntry(raw: unknown): StoredMealEntry | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const item = { ...raw } as Record<string, unknown>;
	if (
		!isText(item.id) ||
		!isText(item.name) ||
		typeof item.timestamp !== 'string' ||
		!(SOURCES as readonly unknown[]).includes(item.source) ||
		!isAmount(item.grams) ||
		!isAmount(item.khPer100g) ||
		!isAmount(item.carbsGrams)
	) {
		return null;
	}
	for (const key of OPTIONAL_STRINGS) if (typeof item[key] !== 'string') delete item[key];
	for (const key of OPTIONAL_NUMBERS) if (!Number.isFinite(item[key])) delete item[key];
	if (item.unit !== 'g' && item.unit !== 'ml') {
		// Entries from before the unit was stored: only the catalog knows about liquids.
		const food = typeof item.foodId === 'string' ? FOOD_MAP[item.foodId] : undefined;
		item.unit = food?.isLiquid ? 'ml' : 'g';
	}
	return {
		...(item as unknown as StoredMealEntry),
		be: calculateBE(item.carbsGrams),
		ke: calculateKE(item.carbsGrams),
	};
}

/** A direct "x g carbs" entry. Being 100 % carbs, it scales and edits like any food. */
export function createCarbsEntry(
	carbsGrams: number,
	name = 'Kohlenhydrate'
): StoredMealEntry | null {
	if (!(carbsGrams > 0 && carbsGrams <= MAX_DIRECT_CARBS)) return null;
	return readMealEntry({
		id: createMealEntryId(),
		timestamp: nowIso(),
		name: name.trim() || 'Kohlenhydrate',
		source: 'carbs',
		grams: carbsGrams,
		unit: 'g',
		khPer100g: 100,
		carbsGrams,
	});
}

/** Changes the amount. Fixed extras such as "+ Marmelade" do not scale with it. */
export function withAmount(entry: StoredMealEntry, grams: number): StoredMealEntry | null {
	const max = entry.source === 'carbs' ? MAX_DIRECT_CARBS : MAX_AMOUNT;
	if (!(grams > 0 && grams <= max)) return null;
	const extra = round1(entry.carbsGrams - calculateCarbs(entry.grams, entry.khPer100g));
	// Older entries stored rounded carbs, so a difference up to 0.1 g is noise.
	const carbsGrams = calculateCarbs(grams, entry.khPer100g) + (extra > 0.1 ? extra : 0);
	const next = {
		...entry,
		grams,
		carbsGrams,
		be: calculateBE(carbsGrams),
		ke: calculateKE(carbsGrams),
	};
	delete next.portionLabel;
	return next;
}

/** Based on a portion size instead of a measured amount, so its sum is only approximate. */
export function isEstimatedEntry(entry: MealEntry): boolean {
	return entry.portionLabel !== undefined;
}

export function getMealTotals(entries: readonly MealEntry[]): MealTotals {
	const carbsGrams = entries.reduce((sum, entry) => sum + entry.carbsGrams, 0);
	return { carbsGrams, be: calculateBE(carbsGrams), ke: calculateKE(carbsGrams) };
}
