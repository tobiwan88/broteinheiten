import { calculateBE, calculateKE } from '../core/be/calculator.ts';
import type { MealEntry } from '../types/index.ts';

const MEAL_STORAGE_KEY = 'be_meal_entries';
const VALID_SOURCES = new Set(['barcode', 'ocr', 'vision', 'manual']);
let mealIdCounter = 0;

const hasBrowser = (): boolean => typeof window !== 'undefined';

function isOptionalString(value: unknown): boolean {
	return value === undefined || typeof value === 'string';
}

function isOptionalFiniteNumber(value: unknown): boolean {
	return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

export function createMealEntryId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return `meal-${crypto.randomUUID()}`;
	}
	mealIdCounter += 1;
	return `meal-${Date.now()}-${mealIdCounter}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isValidMealEntry(value: unknown): value is MealEntry {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	const item = value as Record<string, unknown>;
	return (
		typeof item.id === 'string' &&
		item.id.trim().length > 0 &&
		typeof item.timestamp === 'string' &&
		typeof item.name === 'string' &&
		item.name.trim().length > 0 &&
		typeof item.source === 'string' &&
		VALID_SOURCES.has(item.source) &&
		typeof item.grams === 'number' &&
		Number.isFinite(item.grams) &&
		item.grams >= 0 &&
		typeof item.khPer100g === 'number' &&
		Number.isFinite(item.khPer100g) &&
		item.khPer100g >= 0 &&
		typeof item.carbsGrams === 'number' &&
		Number.isFinite(item.carbsGrams) &&
		item.carbsGrams >= 0 &&
		typeof item.be === 'number' &&
		Number.isFinite(item.be) &&
		item.be >= 0 &&
		typeof item.ke === 'number' &&
		Number.isFinite(item.ke) &&
		item.ke >= 0 &&
		isOptionalFiniteNumber(item.sugarPer100g) &&
		isOptionalString(item.foodId) &&
		isOptionalString(item.variantId) &&
		isOptionalString(item.variantLabel) &&
		isOptionalString(item.portionLabel) &&
		isOptionalString(item.barcode) &&
		isOptionalFiniteNumber(item.confidence)
	);
}

// Older records may serialize missing optional metadata as null.
export function readMealEntry(raw: unknown): MealEntry | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const entry: Record<string, unknown> = { ...raw };
	for (const key of ['foodId', 'variantId', 'variantLabel', 'portionLabel', 'barcode']) {
		if (!isOptionalString(entry[key])) delete entry[key];
	}
	for (const key of ['sugarPer100g', 'confidence']) {
		if (!isOptionalFiniteNumber(entry[key])) delete entry[key];
	}
	return isValidMealEntry(entry) ? entry : null;
}

function readStoredMeal(): MealEntry[] {
	if (!hasBrowser()) return [];
	try {
		const raw = window.localStorage.getItem(MEAL_STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.map(readMealEntry).filter((entry) => entry !== null);
	} catch {
		return [];
	}
}

function persistMeal(entries: MealEntry[]): void {
	if (!hasBrowser()) return;
	try {
		window.localStorage.setItem(MEAL_STORAGE_KEY, JSON.stringify(entries));
	} catch {
		// Ignore quota / private mode errors
	}
}

export class MealStore {
	entries = $state<MealEntry[]>(readStoredMeal());

	totalCarbs = $derived(
		Math.round(this.entries.reduce((sum, entry) => sum + entry.carbsGrams, 0) * 10) / 10
	);
	totalBe = $derived(calculateBE(this.totalCarbs));
	totalKe = $derived(calculateKE(this.totalCarbs));
	count = $derived(this.entries.length);

	add(entry: MealEntry): void {
		if (!isValidMealEntry(entry)) return;
		this.entries = [...this.entries, entry];
		persistMeal(this.entries);
	}

	appendEntries(entries: readonly MealEntry[]): number {
		const valid = entries.filter(isValidMealEntry);
		if (valid.length === 0) return 0;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain serialized timestamp
		const timestamp = new Date().toISOString();
		const cloned = valid.map((entry) => ({
			...entry,
			id: createMealEntryId(),
			timestamp,
			be: calculateBE(entry.carbsGrams),
			ke: calculateKE(entry.carbsGrams),
		}));
		this.entries = [...this.entries, ...cloned];
		persistMeal(this.entries);
		return cloned.length;
	}

	remove(id: string): void {
		this.entries = this.entries.filter((entry) => entry.id !== id);
		persistMeal(this.entries);
	}

	clear(): void {
		this.entries = [];
		persistMeal(this.entries);
	}
}

export const mealStore = new MealStore();
