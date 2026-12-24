import {
	createCarbsEntry,
	createMealEntryId,
	getMealTotals,
	isText,
	nowIso,
	readMealEntry,
	withAmount,
} from '../core/meal/entry.ts';
import {
	EMPTY_MEAL_STATE,
	finishMeal,
	insertAt,
	insertEntries,
	isMealStale,
	readMealState,
	type MealState,
} from '../core/meal/lifecycle.ts';
import { withChoices, type EntryChoices } from '../core/meal/result.ts';
import type { FinishedMeal, MealEntry, StoredMealEntry } from '../types/index.ts';
import { PersistedState, type StorageError } from './persisted.svelte.ts';

export { createMealEntryId };

export const MEAL_STORAGE_KEY = 'broteinheiten.meal.v2';
export const LEGACY_MEAL_STORAGE_KEY = 'be_meal_entries';

export const MAX_ENTRY_NAME_LENGTH = 80;

interface EntryChange {
	grams?: number;
	name?: string;
	choices?: EntryChoices;
}

export type UndoAction = 'remove' | 'clear' | 'finish' | 'removeFinished';

interface Undo {
	action: UndoAction;
	revert: (state: MealState) => MealState;
}

export class MealStore {
	#state = new PersistedState<MealState>({
		key: MEAL_STORAGE_KEY,
		legacyKey: LEGACY_MEAL_STORAGE_KEY,
		empty: EMPTY_MEAL_STATE,
		read: readMealState,
		keepUnsaved: true,
	});
	#now = $state(Date.now());
	#undo = $state.raw<Undo | null>(null);
	#totals = $derived(getMealTotals(this.#state.current.entries));

	get entries(): StoredMealEntry[] {
		return this.#state.current.entries;
	}
	/** Finished meals, newest first. */
	get history(): FinishedMeal[] {
		return this.#state.current.history;
	}
	get count(): number {
		return this.entries.length;
	}
	/** When an item was last added (epoch ms) */
	get touchedAt(): number {
		return this.#state.current.touchedAt;
	}
	/** Totals are exact; round them for display only. */
	get totalCarbs(): number {
		return this.#totals.carbsGrams;
	}
	get totalBe(): number {
		return this.#totals.be;
	}
	get totalKe(): number {
		return this.#totals.ke;
	}
	/** The open meal is from hours ago: ask to `finish()` or `continueMeal()`. */
	get stale(): boolean {
		return isMealStale(this.#state.current, this.#now);
	}
	get undoAction(): UndoAction | null {
		return this.#undo?.action ?? null;
	}
	get persistError(): StorageError | null {
		return this.#state.error;
	}

	sync(key: string | null): void {
		this.#state.sync(key);
	}

	/** Re-evaluates `stale`; call it when the app becomes visible again. */
	refreshClock(): void {
		this.#now = Date.now();
	}

	/**
	 * Adds an entry. A stale meal is finished into the history first and never silently extended;
	 * `undoAction` is then 'finish', and `undo()` merges both meals.
	 */
	add(entry: MealEntry): StoredMealEntry | null {
		const valid = readMealEntry(entry);
		return valid && this.#append([valid]) ? valid : null;
	}

	/** Adds x g of carbs without a food. */
	addCarbs(carbsGrams: number, name?: string): StoredMealEntry | null {
		const entry = createCarbsEntry(carbsGrams, name);
		return entry && this.#append([entry]) ? entry : null;
	}

	/** Adds copies of entries from a saved or finished meal. Returns how many were added. */
	appendEntries(entries: readonly MealEntry[]): number {
		const timestamp = nowIso();
		const copies = entries
			.map(readMealEntry)
			.filter((entry) => entry !== null)
			.map((entry) => ({ ...entry, id: createMealEntryId(), timestamp }));
		return copies.length > 0 && this.#append(copies) ? copies.length : 0;
	}

	/** Changes the amount, name, variant or toppings of an entry. False if a value is invalid or nothing changed. */
	updateEntry(id: string, { grams, name, choices }: EntryChange): boolean {
		if (name !== undefined && !isText(name)) return false;
		return this.#state.update((state) => {
			const entry = state.entries.find((item) => item.id === id);
			const resized = entry && grams !== undefined ? withAmount(entry, grams) : entry;
			const changed = resized && choices ? withChoices(resized, choices) : resized;
			if (!changed) return state;
			const updated =
				name === undefined
					? changed
					: { ...changed, name: name.trim().slice(0, MAX_ENTRY_NAME_LENGTH), nameEn: undefined };
			if (updated === entry) return state;
			return { ...state, entries: state.entries.map((item) => (item.id === id ? updated : item)) };
		});
	}

	remove(id: string): boolean {
		return this.#undoable('remove', (state) => {
			const index = state.entries.findIndex((entry) => entry.id === id);
			const removed = state.entries.slice(index, index + 1);
			if (index < 0) return null;
			return {
				next: { ...state, entries: state.entries.filter((entry) => entry.id !== id) },
				revert: (current) => insertEntries(current, removed, index),
			};
		});
	}

	/** Empties the meal but keeps it in the history, so a slip can be undone even days later. */
	clear(): boolean {
		return this.#undoable('clear', finishWithRevert);
	}

	/** Moves the meal into the history; the next entry starts a new meal. */
	finish(): boolean {
		return this.#undoable('finish', finishWithRevert);
	}

	/** Keeps adding to a stale meal. */
	continueMeal(): void {
		this.refreshClock();
		this.#state.update((state) =>
			state.entries.length === 0 ? state : { ...state, touchedAt: this.#now }
		);
	}

	removeFinished(id: string): boolean {
		return this.#undoable('removeFinished', (state) => {
			const index = state.history.findIndex((meal) => meal.id === id);
			const meal = state.history[index];
			if (!meal) return null;
			return {
				next: { ...state, history: state.history.filter((item) => item !== meal) },
				revert: (current) => ({ ...current, history: insertAt(current.history, index, [meal]) }),
			};
		});
	}

	/** Reverts the last remove, clear or finish. Entries added since then are kept. */
	undo(): boolean {
		const undo = this.#undo;
		if (!undo) return false;
		this.#undo = null;
		return this.#state.update(undo.revert);
	}

	/** Drops the pending undo, e.g. when the user leaves the meal. */
	dismissUndo(): void {
		this.#undo = null;
	}

	#append(entries: StoredMealEntry[]): boolean {
		this.refreshClock();
		let undo: Undo | null = null;
		const added = this.#state.update((state) => {
			if (entries.some(({ id }) => state.entries.some((entry) => entry.id === id))) return state;
			let base = state;
			if (isMealStale(state, this.#now)) {
				const finished = finishWithRevert(state);
				if (finished) {
					base = finished.next;
					undo = { action: 'finish', revert: finished.revert };
				}
			}
			return { ...base, entries: [...base.entries, ...entries], touchedAt: this.#now };
		});
		if (added) this.#undo = undo;
		return added;
	}

	#undoable(
		action: UndoAction,
		change: (state: MealState) => { next: MealState; revert: Undo['revert'] } | null
	): boolean {
		let undo: Undo | null = null;
		const changed = this.#state.update((state) => {
			const result = change(state);
			if (!result) return state;
			undo = { action, revert: result.revert };
			return result.next;
		});
		if (changed) this.#undo = undo;
		return changed;
	}
}

function finishWithRevert(state: MealState): { next: MealState; revert: Undo['revert'] } | null {
	const next = finishMeal(state);
	if (next === state) return null;
	const finishedId = next.history[0]?.id;
	return {
		next,
		revert: (current) => ({
			...insertEntries(current, state.entries, 0),
			history: current.history.filter((meal) => meal.id !== finishedId),
		}),
	};
}

export const mealStore = new MealStore();
