import { calculateBE, calculateKE } from '../core/be/calculator.ts';
import type { MealEntry } from '../types/index.ts';
import { isValidMealEntry, mealStore, readMealEntry } from './meal.svelte.ts';

const SAVED_MEALS_STORAGE_KEY = 'broteinheiten.savedMeals.v1';
export const MAX_SAVED_MEAL_NAME_LENGTH = 60;

let templateIdCounter = 0;

export interface SavedMealTemplate {
	id: string;
	name: string;
	entries: MealEntry[];
	createdAt: string;
}

export interface SavedMealTotals {
	carbsGrams: number;
	be: number;
	ke: number;
}

const hasBrowser = (): boolean => typeof window !== 'undefined';

function createTemplateId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return `saved-${crypto.randomUUID()}`;
	}
	templateIdCounter += 1;
	return `saved-${Date.now()}-${templateIdCounter}-${Math.random().toString(36).slice(2, 7)}`;
}

function snapshotEntry(entry: MealEntry): MealEntry {
	return {
		...entry,
		be: calculateBE(entry.carbsGrams),
		ke: calculateKE(entry.carbsGrams),
	};
}

export function getSavedMealTotals(entries: readonly MealEntry[]): SavedMealTotals {
	const carbsGrams =
		Math.round(entries.reduce((sum, entry) => sum + entry.carbsGrams, 0) * 10) / 10;
	return {
		carbsGrams,
		be: calculateBE(carbsGrams),
		ke: calculateKE(carbsGrams),
	};
}

function normalizeSavedMealTemplate(value: unknown): SavedMealTemplate | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		item.id.trim().length === 0 ||
		typeof item.name !== 'string' ||
		item.name.trim().length === 0 ||
		typeof item.createdAt !== 'string' ||
		!Array.isArray(item.entries) ||
		item.entries.length === 0
	) {
		return null;
	}

	const entries = item.entries.map(readMealEntry);
	if (!entries.every((entry) => entry !== null)) return null;

	return {
		id: item.id,
		name: item.name.trim().slice(0, MAX_SAVED_MEAL_NAME_LENGTH),
		createdAt: item.createdAt,
		entries: entries.map(snapshotEntry),
	};
}

function readStoredSavedMeals(): SavedMealTemplate[] {
	if (!hasBrowser()) return [];
	try {
		const raw = window.localStorage.getItem(SAVED_MEALS_STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const seen: Record<string, boolean> = Object.create(null);
		const valid: SavedMealTemplate[] = [];
		for (const item of parsed) {
			const normalized = normalizeSavedMealTemplate(item);
			if (!normalized || seen[normalized.id]) continue;
			seen[normalized.id] = true;
			valid.push(normalized);
		}
		return valid;
	} catch {
		return [];
	}
}

function persistSavedMeals(templates: SavedMealTemplate[]): boolean {
	try {
		window.localStorage.setItem(SAVED_MEALS_STORAGE_KEY, JSON.stringify(templates));
		return true;
	} catch {
		return false;
	}
}

export class SavedMealsStore {
	templates = $state<SavedMealTemplate[]>(readStoredSavedMeals());
	sync(key: string | null) {
		if (key === null || key === SAVED_MEALS_STORAGE_KEY) this.templates = readStoredSavedMeals();
	}

	save(name: string, entries: readonly MealEntry[]): SavedMealTemplate | null {
		const trimmedName = name.trim().slice(0, MAX_SAVED_MEAL_NAME_LENGTH);
		if (!trimmedName || entries.length === 0 || !entries.every(isValidMealEntry)) {
			return null;
		}

		const created: SavedMealTemplate = {
			id: createTemplateId(),
			name: trimmedName,
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain serialized timestamp
			createdAt: new Date().toISOString(),
			entries: entries.map(snapshotEntry),
		};

		const next = [created, ...this.templates];
		if (!persistSavedMeals(next)) return null;
		this.templates = next;
		return created;
	}

	loadIntoMeal(id: string): number {
		const template = this.templates.find((item) => item.id === id);
		if (!template) return 0;
		return mealStore.appendEntries(template.entries);
	}

	remove(id: string): boolean {
		const next = this.templates.filter((item) => item.id !== id);
		if (next.length === this.templates.length) return false;
		if (!persistSavedMeals(next)) return false;
		this.templates = next;
		return true;
	}
}

export const savedMealsStore = new SavedMealsStore();
