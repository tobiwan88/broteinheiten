import { createId } from '../core/id.ts';
import { isText, nowIso, readMealEntry } from '../core/meal/entry.ts';
import { readList } from '../core/storage.ts';
import type { MealEntry, StoredMealEntry } from '../types/index.ts';
import { mealStore } from './meal.svelte.ts';
import { PersistedState, type StorageError } from './persisted.svelte.ts';

export { getMealTotals as getSavedMealTotals } from '../core/meal/entry.ts';

export const SAVED_MEALS_STORAGE_KEY = 'broteinheiten.savedMeals.v1';
export const MAX_SAVED_MEAL_NAME_LENGTH = 60;

export interface SavedMealTemplate {
	id: string;
	name: string;
	entries: StoredMealEntry[];
	createdAt: string;
}

function readTemplate(raw: unknown): SavedMealTemplate | null {
	if (!raw || typeof raw !== 'object') return null;
	const { id, name, createdAt, entries } = raw as Record<string, unknown>;
	if (!isText(id) || !isText(name) || typeof createdAt !== 'string') return null;
	const list = readList(entries, readMealEntry);
	// A partial template would load too few carbs into a meal.
	if (!list.complete || list.value.length === 0) return null;
	return {
		id,
		name: name.trim().slice(0, MAX_SAVED_MEAL_NAME_LENGTH),
		createdAt,
		entries: list.value,
	};
}

export class SavedMealsStore {
	#state = new PersistedState<SavedMealTemplate[]>({
		key: SAVED_MEALS_STORAGE_KEY,
		empty: [],
		read: (data) => readList(data, readTemplate),
	});

	get templates(): SavedMealTemplate[] {
		return this.#state.current;
	}
	get persistError(): StorageError | null {
		return this.#state.error;
	}

	sync(key: string | null): void {
		this.#state.sync(key);
	}

	save(name: string, entries: readonly MealEntry[]): SavedMealTemplate | null {
		const created = readTemplate({
			id: createId('saved'),
			name,
			createdAt: nowIso(),
			entries,
		});
		if (!created) return null;
		return this.#state.update((templates) => [created, ...templates]) ? created : null;
	}

	loadIntoMeal(id: string): number {
		const template = this.templates.find((item) => item.id === id);
		return template ? mealStore.appendEntries(template.entries) : 0;
	}

	remove(id: string): boolean {
		return this.#state.update((templates) =>
			templates.some((item) => item.id === id)
				? templates.filter((item) => item.id !== id)
				: templates
		);
	}
}

export const savedMealsStore = new SavedMealsStore();
