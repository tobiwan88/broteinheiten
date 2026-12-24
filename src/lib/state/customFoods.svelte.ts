import { MAX_AMOUNT, parseAmount, type AmountLocale } from '../core/be/amount.ts';
import { createId } from '../core/id.ts';
import { isAmount, isText } from '../core/meal/entry.ts';
import { readList } from '../core/storage.ts';
import type { AmountUnit, FoodItem } from '../types/index.ts';
import { PersistedState, type StorageError } from './persisted.svelte.ts';

export const CUSTOM_FOOD_ID_PREFIX = 'custom-';
export const CUSTOM_FOODS_STORAGE_KEY = 'broteinheiten.customFoods.v1';

const MAX_NAME_LENGTH = 80;

export interface CustomFoodInput {
	name: string;
	/** Carbs per 100 g or 100 ml, depending on `unit` */
	khPer100g: number;
	/** Own default portion in `unit` */
	portionGrams: number;
	/** Defaults to 'g' */
	unit?: AmountUnit;
}

export interface CustomFoodEntry extends CustomFoodInput {
	id: string;
	unit: AmountUnit;
	createdAt: number;
}

export function isCustomFoodId(id: string | undefined): boolean {
	return id !== undefined && id.startsWith(CUSTOM_FOOD_ID_PREFIX);
}

export function parseCarbsInput(raw: string, locale?: AmountLocale): number | null {
	return parseAmount(raw, { locale, max: 100 });
}

export function parsePortionInput(raw: string, locale?: AmountLocale): number | null {
	return parseAmount(raw, { locale, min: 1, max: MAX_AMOUNT });
}

export function customFoodToFoodItem(entry: CustomFoodEntry): FoodItem {
	const mittel = entry.portionGrams;
	const klein = Math.max(1, Math.round(mittel * 0.5));
	const gross = Math.min(MAX_AMOUNT, Math.max(Math.ceil(mittel) + 1, Math.round(mittel * 1.5)));
	return {
		id: entry.id,
		nameDe: entry.name,
		pack: 'de-core',
		category: entry.unit === 'ml' ? 'getraenke' : 'herzhaft',
		khPer100g: entry.khPer100g,
		promptsEn: [],
		portions: [
			{ label: 'Klein', grams: klein },
			{ label: 'Mittel', grams: mittel },
			...(gross > mittel ? [{ label: 'Groß', grams: gross }] : []),
		],
		visionEnabled: false,
		isLiquid: entry.unit === 'ml',
	};
}

/** Validates stored and new entries alike. Entries from before `unit` existed are in grams. */
function readCustomFood(raw: unknown): CustomFoodEntry | null {
	if (!raw || typeof raw !== 'object') return null;
	const { id, name, khPer100g, portionGrams, unit, createdAt } = raw as Record<string, unknown>;
	if (
		!isText(id) ||
		!isCustomFoodId(id) ||
		id === CUSTOM_FOOD_ID_PREFIX ||
		!isText(name) ||
		!isAmount(khPer100g) ||
		khPer100g > 100 ||
		!isAmount(portionGrams) ||
		portionGrams < 1 ||
		portionGrams > MAX_AMOUNT ||
		!isAmount(createdAt)
	) {
		return null;
	}
	return {
		id,
		name: name.trim().slice(0, MAX_NAME_LENGTH),
		khPer100g,
		portionGrams,
		unit: unit === 'ml' ? 'ml' : 'g',
		createdAt,
	};
}

export class CustomFoodsStore {
	#state = new PersistedState<CustomFoodEntry[]>({
		key: CUSTOM_FOODS_STORAGE_KEY,
		empty: [],
		read: (data) => {
			const { value, complete } = readList(data, readCustomFood);
			return { value: value.sort((a, b) => b.createdAt - a.createdAt), complete };
		},
	});

	get entries(): CustomFoodEntry[] {
		return this.#state.current;
	}
	get persistError(): StorageError | null {
		return this.#state.error;
	}

	sync(key: string | null): void {
		this.#state.sync(key);
	}

	add(input: CustomFoodInput): CustomFoodEntry | null {
		const created = readCustomFood({ ...input, id: createId('custom'), createdAt: Date.now() });
		if (!created) return null;
		return this.#state.update((entries) => [created, ...entries]) ? created : null;
	}

	/** Changes a food. Meals keep the values they were logged with. */
	update(id: string, input: CustomFoodInput): CustomFoodEntry | null {
		let updated: CustomFoodEntry | null = null;
		const saved = this.#state.update((entries) => {
			const existing = entries.find((entry) => entry.id === id);
			const next = existing && readCustomFood({ ...existing, ...input, unit: input.unit ?? existing.unit });
			if (!next) return entries;
			updated = next;
			return entries.map((entry) => (entry.id === id ? next : entry));
		});
		return saved ? updated : null;
	}

	remove(id: string): boolean {
		return this.#state.update((entries) =>
			entries.some((entry) => entry.id === id)
				? entries.filter((entry) => entry.id !== id)
				: entries
		);
	}
}

export const customFoodsStore = new CustomFoodsStore();
