import type { FoodItem } from '../types/index.ts';

export const CUSTOM_FOOD_ID_PREFIX = 'custom-';
export const CUSTOM_FOODS_STORAGE_KEY = 'broteinheiten.customFoods.v1';

const MAX_NAME_LENGTH = 80;
const MAX_PORTION_GRAMS = 5000;
const DECIMAL_PATTERN = /^\d+(?:[.,]\d+)?$/;

export interface CustomFoodEntry {
	id: string;
	name: string;
	khPer100g: number;
	portionGrams: number;
	createdAt: number;
}

export interface CustomFoodInput {
	name: string;
	khPer100g: number;
	portionGrams: number;
}

const hasBrowser = (): boolean => typeof window !== 'undefined';

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

export function isCustomFoodId(id: string): boolean {
	return id.startsWith(CUSTOM_FOOD_ID_PREFIX);
}

export function parseCarbsInput(raw: string): number | null {
	const cleaned = raw.trim();
	if (!cleaned || !DECIMAL_PATTERN.test(cleaned)) return null;
	const num = Number(cleaned.replace(',', '.'));
	if (!Number.isFinite(num) || num < 0 || num > 100) return null;
	return round1(num);
}

export function parsePortionInput(raw: string): number | null {
	const cleaned = raw.trim();
	if (!cleaned || !DECIMAL_PATTERN.test(cleaned)) return null;
	// "1.000" means a thousand to the writer, not one gram.
	if (/[.,]\d{3}$/.test(cleaned)) return null;
	const num = Number(cleaned.replace(',', '.'));
	if (!Number.isFinite(num) || num <= 0 || num > MAX_PORTION_GRAMS) return null;
	const rounded = Math.round(num);
	if (rounded < 1 || rounded > MAX_PORTION_GRAMS) return null;
	return rounded;
}

export function customFoodToFoodItem(entry: CustomFoodEntry): FoodItem {
	const mittel = Math.max(1, Math.round(entry.portionGrams));
	const klein = Math.max(1, Math.round(mittel * 0.5));
	const gross = Math.max(mittel + 1, Math.round(mittel * 1.5));
	return {
		id: entry.id,
		nameDe: entry.name,
		pack: 'de-core',
		category: 'herzhaft',
		khPer100g: entry.khPer100g,
		promptsEn: [],
		portions: [
			{ label: 'Klein', grams: klein },
			{ label: 'Mittel', grams: mittel },
			{ label: 'Groß', grams: gross },
		],
		visionEnabled: false,
	};
}

function isValidCustomFoodEntry(value: unknown): value is CustomFoodEntry {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const entry = value as Record<string, unknown>;
	return (
		typeof entry.id === 'string' &&
		isCustomFoodId(entry.id) &&
		entry.id.length > CUSTOM_FOOD_ID_PREFIX.length &&
		typeof entry.name === 'string' &&
		entry.name.trim().length > 0 &&
		typeof entry.khPer100g === 'number' &&
		Number.isFinite(entry.khPer100g) &&
		entry.khPer100g >= 0 &&
		entry.khPer100g <= 100 &&
		typeof entry.portionGrams === 'number' &&
		Number.isFinite(entry.portionGrams) &&
		entry.portionGrams >= 1 &&
		entry.portionGrams <= MAX_PORTION_GRAMS &&
		typeof entry.createdAt === 'number' &&
		Number.isFinite(entry.createdAt)
	);
}

function normalizeLoadedEntries(rawList: unknown[]): CustomFoodEntry[] {
	const sorted = rawList
		.filter(isValidCustomFoodEntry)
		.map((entry) => ({
			id: entry.id,
			name: entry.name.trim().slice(0, MAX_NAME_LENGTH),
			khPer100g: round1(entry.khPer100g),
			portionGrams: Math.round(entry.portionGrams),
			createdAt: entry.createdAt,
		}))
		.sort((a, b) => b.createdAt - a.createdAt);

	const seen: Record<string, true> = Object.create(null);
	const deduped: CustomFoodEntry[] = [];
	for (const entry of sorted) {
		if (seen[entry.id]) continue;
		seen[entry.id] = true;
		deduped.push(entry);
	}
	return deduped;
}

function readStoredCustomFoods(): CustomFoodEntry[] {
	if (!hasBrowser()) return [];
	try {
		const raw = window.localStorage.getItem(CUSTOM_FOODS_STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return normalizeLoadedEntries(parsed);
	} catch {
		// Ignore Safari private mode / corrupt storage errors
		return [];
	}
}

function writeStorage(entries: CustomFoodEntry[]): boolean {
	try {
		window.localStorage.setItem(CUSTOM_FOODS_STORAGE_KEY, JSON.stringify(entries));
		return true;
	} catch {
		return false;
	}
}

function createCustomFoodId(): string {
	return `${CUSTOM_FOOD_ID_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export class CustomFoodsStore {
	entries = $state<CustomFoodEntry[]>(readStoredCustomFoods());

	sync(key: string | null) {
		if (key === null || key === CUSTOM_FOODS_STORAGE_KEY) this.entries = readStoredCustomFoods();
	}

	add(input: CustomFoodInput): CustomFoodEntry | null {
		const name = input.name.trim().slice(0, MAX_NAME_LENGTH);
		if (!name) return null;
		if (!Number.isFinite(input.khPer100g) || input.khPer100g < 0 || input.khPer100g > 100) {
			return null;
		}
		if (
			!Number.isFinite(input.portionGrams) ||
			input.portionGrams <= 0 ||
			input.portionGrams > MAX_PORTION_GRAMS
		) {
			return null;
		}
		const portionGrams = Math.round(input.portionGrams);
		if (portionGrams < 1 || portionGrams > MAX_PORTION_GRAMS) return null;

		const created: CustomFoodEntry = {
			id: createCustomFoodId(),
			name,
			khPer100g: round1(input.khPer100g),
			portionGrams,
			createdAt: Date.now(),
		};

		const next = [created, ...this.entries];
		if (!writeStorage(next)) return null;
		this.entries = next;
		return created;
	}

	remove(id: string): boolean {
		const next = this.entries.filter((entry) => entry.id !== id);
		if (!writeStorage(next)) return false;
		this.entries = next;
		return true;
	}
}

export const customFoodsStore = new CustomFoodsStore();
