import type { FinishedMeal, StoredMealEntry } from '../../types/index.ts';
import { createId } from '../id.ts';
import { getMealTotals, isAmount, isText, readMealEntry } from './entry.ts';
import { readList, type ReadResult } from '../storage.ts';

export const MEAL_STALE_AFTER_MS = 4 * 60 * 60 * 1000;
/** Bounds the storage used by the history (about two meals a day for a year). */
export const MAX_HISTORY = 750;

export interface MealState {
	entries: StoredMealEntry[];
	/** When an item was last added or the meal was explicitly continued (epoch ms) */
	touchedAt: number;
	/** Newest first */
	history: FinishedMeal[];
}

export const EMPTY_MEAL_STATE: MealState = { entries: [], touchedAt: 0, history: [] };

/** Only the time since the last item counts: a late dinner does not end at midnight. */
export function isMealStale(state: MealState, now: number): boolean {
	return state.entries.length > 0 && now - state.touchedAt > MEAL_STALE_AFTER_MS;
}

export function finishMeal(state: MealState): MealState {
	if (state.entries.length === 0) return state;
	const finished: FinishedMeal = {
		id: createId('finished'),
		date: new Date(state.touchedAt).toISOString(),
		entries: state.entries,
		...getMealTotals(state.entries),
	};
	return { ...state, entries: [], history: [finished, ...state.history].slice(0, MAX_HISTORY) };
}

export function insertAt<T>(list: readonly T[], index: number, items: readonly T[]): T[] {
	return [...list.slice(0, index), ...items, ...list.slice(index)];
}

/** Puts entries back at `index`, skipping any that are already there. */
export function insertEntries(
	state: MealState,
	entries: readonly StoredMealEntry[],
	index: number
): MealState {
	const present = new Set(state.entries.map((entry) => entry.id));
	const missing = entries.filter((entry) => !present.has(entry.id));
	return { ...state, entries: insertAt(state.entries, index, missing) };
}

function lastTimestamp(entries: readonly StoredMealEntry[]): number {
	return Math.max(0, ...entries.map((entry) => Date.parse(entry.timestamp) || 0));
}

function readFinishedMeal(raw: unknown): FinishedMeal | null {
	if (!raw || typeof raw !== 'object') return null;
	const { id, date, entries } = raw as Record<string, unknown>;
	if (!isText(id) || typeof date !== 'string' || Number.isNaN(Date.parse(date))) return null;
	const list = readList(entries, readMealEntry);
	// A partial meal would show a wrong total.
	if (!list.complete || list.value.length === 0) return null;
	return { id, date, entries: list.value, ...getMealTotals(list.value) };
}

/** Reads the current shape, or the bare entry array used before meals had a lifecycle. */
export function readMealState(data: unknown): ReadResult<MealState> {
	if (Array.isArray(data)) {
		const { value: entries, complete } = readList(data, readMealEntry);
		return { value: { entries, touchedAt: lastTimestamp(entries), history: [] }, complete };
	}
	if (!data || typeof data !== 'object') return { value: EMPTY_MEAL_STATE, complete: false };
	const raw = data as Record<string, unknown>;
	const entries = readList(raw.entries, readMealEntry);
	const history = readList(raw.history, readFinishedMeal);
	// Out-of-range numbers would make `new Date()` invalid.
	const touchedAt =
		isAmount(raw.touchedAt) && raw.touchedAt <= 8.64e15
			? raw.touchedAt
			: lastTimestamp(entries.value);
	return {
		value: { entries: entries.value, touchedAt, history: history.value },
		complete: entries.complete && history.complete,
	};
}
