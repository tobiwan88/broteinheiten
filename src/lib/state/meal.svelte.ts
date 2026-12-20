import { calculateBE, calculateKE } from '../core/be/calculator.ts';
import type { MealEntry } from '../types/index.ts';

const MEAL_STORAGE_KEY = 'be_meal_entries';
const VALID_SOURCES = new Set(['barcode', 'ocr', 'vision', 'manual']);

const hasBrowser = (): boolean => typeof window !== 'undefined';

function isValidMealEntry(value: unknown): value is MealEntry {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	const item = value as Record<string, unknown>;
	return (
		typeof item.id === 'string' &&
		item.id.length > 0 &&
		typeof item.timestamp === 'string' &&
		typeof item.name === 'string' &&
		item.name.length > 0 &&
		typeof item.source === 'string' &&
		VALID_SOURCES.has(item.source) &&
		typeof item.grams === 'number' &&
		Number.isFinite(item.grams) &&
		typeof item.khPer100g === 'number' &&
		Number.isFinite(item.khPer100g) &&
		typeof item.carbsGrams === 'number' &&
		Number.isFinite(item.carbsGrams) &&
		typeof item.be === 'number' &&
		Number.isFinite(item.be) &&
		typeof item.ke === 'number' &&
		Number.isFinite(item.ke)
	);
}

function readStoredMeal(): MealEntry[] {
	if (!hasBrowser()) return [];
	try {
		const raw = window.localStorage.getItem(MEAL_STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(isValidMealEntry);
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
