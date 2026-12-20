import type { FoodCategory } from '../types/index.ts';

const STORAGE_KEY = 'broteinheiten.favorites.v1';
const MAX_TRACKED = 24;
const TOP_COUNT = 6;

const CATEGORIES: readonly FoodCategory[] = [
	'obst',
	'gemuese',
	'backwaren',
	'kuchen',
	'suessigkeiten',
	'herzhaft',
	'auswaerts',
	'getraenke',
] as const;

const SOURCES: readonly FavoriteEntry['source'][] = ['food', 'drink', 'bls'] as const;

export interface FavoriteEntry {
	id: string;
	name: string;
	category: FoodCategory;
	carbsPer100g: number;
	defaultGrams: number;
	isLiquid?: boolean;
	source: 'food' | 'drink' | 'bls';
	count: number;
	lastUsedAt: number;
}

export type FavoriteRecordInput = Omit<FavoriteEntry, 'count' | 'lastUsedAt'>;

const hasBrowser = (): boolean => typeof window !== 'undefined';

function isFavoriteEntry(value: unknown): value is FavoriteEntry {
	if (!value || typeof value !== 'object') return false;
	const entry = value as FavoriteEntry;
	return (
		typeof entry.id === 'string' &&
		entry.id.trim() !== '' &&
		typeof entry.name === 'string' &&
		entry.name.trim() !== '' &&
		(CATEGORIES as readonly string[]).includes(entry.category) &&
		typeof entry.carbsPer100g === 'number' &&
		Number.isFinite(entry.carbsPer100g) &&
		entry.carbsPer100g >= 0 &&
		typeof entry.defaultGrams === 'number' &&
		Number.isFinite(entry.defaultGrams) &&
		entry.defaultGrams > 0 &&
		(SOURCES as readonly string[]).includes(entry.source) &&
		typeof entry.count === 'number' &&
		Number.isFinite(entry.count) &&
		entry.count >= 1 &&
		typeof entry.lastUsedAt === 'number' &&
		Number.isFinite(entry.lastUsedAt)
	);
}

function sortFavorites(entries: FavoriteEntry[]): FavoriteEntry[] {
	return [...entries].sort(
		(a, b) => b.count - a.count || b.lastUsedAt - a.lastUsedAt
	);
}

function readStoredFavorites(): FavoriteEntry[] {
	if (!hasBrowser()) return [];
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return sortFavorites(parsed.filter(isFavoriteEntry)).slice(0, MAX_TRACKED);
	} catch {
		// Ignore Safari private mode / storage errors
		return [];
	}
}

function writeStorage(entries: FavoriteEntry[]): void {
	if (!hasBrowser()) return;
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
	} catch {
		// Ignore quota / private mode errors
	}
}

function removeStorage(): void {
	if (!hasBrowser()) return;
	try {
		window.localStorage.removeItem(STORAGE_KEY);
	} catch {
		// Ignore storage errors
	}
}

export class FavoritesStore {
	entries = $state<FavoriteEntry[]>(readStoredFavorites());

	get top(): FavoriteEntry[] {
		return sortFavorites(this.entries).slice(0, TOP_COUNT);
	}

	record(input: FavoriteRecordInput): void {
		if (!input.id?.trim() || !input.name?.trim()) return;
		if (!Number.isFinite(input.carbsPer100g) || input.carbsPer100g < 0) return;
		if (!Number.isFinite(input.defaultGrams) || input.defaultGrams <= 0) return;
		if (!(CATEGORIES as readonly string[]).includes(input.category)) return;
		if (!(SOURCES as readonly string[]).includes(input.source)) return;

		const now = Date.now();
		const existingIndex = this.entries.findIndex((entry) => entry.id === input.id);
		let next: FavoriteEntry[];

		if (existingIndex >= 0) {
			next = this.entries.map((entry, index) =>
				index === existingIndex
					? {
							...entry,
							name: input.name,
							category: input.category,
							carbsPer100g: input.carbsPer100g,
							defaultGrams: input.defaultGrams,
							...(input.isLiquid !== undefined ? { isLiquid: input.isLiquid } : {}),
							source: input.source,
							count: entry.count + 1,
							lastUsedAt: now,
						}
					: entry
			);
		} else {
			const created: FavoriteEntry = {
				id: input.id,
				name: input.name,
				category: input.category,
				carbsPer100g: input.carbsPer100g,
				defaultGrams: input.defaultGrams,
				...(input.isLiquid !== undefined ? { isLiquid: input.isLiquid } : {}),
				source: input.source,
				count: 1,
				lastUsedAt: now,
			};
			next = [...this.entries, created];
		}

		this.entries = sortFavorites(next).slice(0, MAX_TRACKED);
		writeStorage(this.entries);
	}

	clear(): void {
		this.entries = [];
		removeStorage();
	}
}

export const favoritesStore = new FavoritesStore();
