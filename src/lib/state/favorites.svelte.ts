import { FOOD_CATEGORY_LABELS } from '../core/catalog/foods.ts';
import { isAmount, isText } from '../core/meal/entry.ts';
import { readList } from '../core/storage.ts';
import type { FoodCategory } from '../types/index.ts';
import { PersistedState, type StorageError } from './persisted.svelte.ts';

export const FAVORITES_STORAGE_KEY = 'broteinheiten.favorites.v1';
const FAVORITES_DROPPED_STORAGE_KEY = 'broteinheiten.favoritesDropped.v1';
const MAX_TRACKED = 24;
const MAX_TOP_FAVORITES = 6;

/** Codes of earlier catalogs now belong to other foods, so these favorites must not be opened. */
const LEGACY_BLS_ID = /^bls-(?!v4-)/i;

const SOURCES: readonly unknown[] = ['food', 'drink', 'bls'] satisfies FavoriteEntry['source'][];

export interface FavoriteEntry {
	id: string;
	name: string;
	nameEn?: string;
	category: FoodCategory;
	carbsPer100g: number;
	defaultGrams: number;
	isLiquid?: boolean;
	source: 'food' | 'drink' | 'bls';
	count: number;
	lastUsedAt: number;
}

export type FavoriteRecordInput = Omit<FavoriteEntry, 'count' | 'lastUsedAt'>;

function readFavorite(raw: unknown): FavoriteEntry | null {
	if (!raw || typeof raw !== 'object') return null;
	const entry = raw as FavoriteEntry;
	const valid =
		isText(entry.id) &&
		isText(entry.name) &&
		(entry.nameEn === undefined || isText(entry.nameEn)) &&
		Object.hasOwn(FOOD_CATEGORY_LABELS, entry.category) &&
		isAmount(entry.carbsPer100g) &&
		isAmount(entry.defaultGrams) &&
		entry.defaultGrams > 0 &&
		SOURCES.includes(entry.source) &&
		isAmount(entry.count) &&
		entry.count >= 1 &&
		isAmount(entry.lastUsedAt);
	return valid ? entry : null;
}

function rank(entries: FavoriteEntry[]): FavoriteEntry[] {
	return [...entries]
		.sort((a, b) => b.count - a.count || b.lastUsedAt - a.lastUsedAt)
		.slice(0, MAX_TRACKED);
}

export class FavoritesStore {
	#foundLegacy = false;
	/** Persisted, so the notice shows until it was read and never again */
	#dropNotice = new PersistedState<boolean>({
		key: FAVORITES_DROPPED_STORAGE_KEY,
		empty: false,
		read: (data) => ({ value: data === true, complete: typeof data === 'boolean' }),
		keepUnsaved: true,
	});
	#state = new PersistedState<FavoriteEntry[]>({
		key: FAVORITES_STORAGE_KEY,
		empty: [],
		read: (data) => {
			let known = data;
			if (Array.isArray(data)) {
				const current = data.filter((entry) => !LEGACY_BLS_ID.test(String(entry?.id)));
				this.#foundLegacy = current.length < data.length;
				known = current;
			}
			const { value, complete } = readList(known, readFavorite);
			return { value: rank(value), complete };
		},
		keepUnsaved: true,
	});

	constructor() {
		if (!this.#foundLegacy) return;
		this.#dropNotice.update(() => true);
		this.#state.update((entries) => [...entries]);
	}

	/** Favorites of an earlier catalog were dropped and the user has not been told yet. */
	get droppedLegacy(): boolean {
		return this.#dropNotice.current;
	}
	acknowledgeDropped(): void {
		this.#dropNotice.update(() => false);
	}

	get entries(): FavoriteEntry[] {
		return this.#state.current;
	}
	get top(): FavoriteEntry[] {
		return this.entries.slice(0, MAX_TOP_FAVORITES);
	}
	get persistError(): StorageError | null {
		return this.#state.error;
	}

	sync(key: string | null): void {
		this.#state.sync(key);
		this.#dropNotice.sync(key);
	}

	record(input: FavoriteRecordInput): void {
		this.#state.update((entries) => {
			const count = (entries.find((entry) => entry.id === input.id)?.count ?? 0) + 1;
			const recorded = readFavorite({ ...input, count, lastUsedAt: Date.now() });
			if (!recorded) return entries;
			return rank([...entries.filter((entry) => entry.id !== input.id), recorded]);
		});
	}

	clear(): void {
		this.#state.update(() => []);
	}
}

export const favoritesStore = new FavoritesStore();
