import { MAX_AMOUNT } from '../core/be/amount.ts';
import { isAmount } from '../core/meal/entry.ts';
import type { ReadResult } from '../core/storage.ts';
import type { ConfirmationSubject } from '../types/index.ts';
import { isCustomFoodId } from './customFoods.svelte.ts';
import { PersistedState, type StorageError } from './persisted.svelte.ts';

export const PORTION_DEFAULTS_STORAGE_KEY = 'broteinheiten.portionDefaults.v1';

type PortionDefaults = Readonly<Record<string, number>>;

function isPortion(value: unknown): value is number {
	return isAmount(value) && value > 0 && value <= MAX_AMOUNT;
}

function readPortionDefaults(data: unknown): ReadResult<PortionDefaults> {
	if (!data || typeof data !== 'object' || Array.isArray(data)) return { value: {}, complete: false };
	const all = Object.entries(data);
	const valid = all.filter((entry): entry is [string, number] => isPortion(entry[1]));
	return { value: Object.fromEntries(valid), complete: valid.length === all.length };
}

/**
 * The key a default portion is stored under. Null when there is nothing to remember it by (OCR),
 * or when the food carries its own portion (custom foods: use `customFoodsStore.update`).
 */
export function portionKey(subject: ConfirmationSubject): string | null {
	if (subject.kind === 'food') return isCustomFoodId(subject.food.id) ? null : subject.food.id;
	return subject.barcode ? `barcode-${subject.barcode}` : null;
}

/** The user's own default amount (g or ml) per food. */
export class PortionDefaultsStore {
	#state = new PersistedState<PortionDefaults>({
		key: PORTION_DEFAULTS_STORAGE_KEY,
		empty: {},
		read: readPortionDefaults,
	});

	get persistError(): StorageError | null {
		return this.#state.error;
	}

	sync(key: string | null): void {
		this.#state.sync(key);
	}

	get(key: string | null): number | undefined {
		return key !== null && Object.hasOwn(this.#state.current, key)
			? this.#state.current[key]
			: undefined;
	}

	set(key: string, grams: number): boolean {
		if (!key || !isPortion(grams)) return false;
		return this.#state.update((all) => ({ ...all, [key]: grams }));
	}

	reset(key: string): boolean {
		return this.#state.update((all) => {
			if (!Object.hasOwn(all, key)) return all;
			return Object.fromEntries(Object.entries(all).filter(([id]) => id !== key));
		});
	}
}

export const portionDefaultsStore = new PortionDefaultsStore();
