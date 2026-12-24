import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealEntry } from '../../types/index.ts';
import {
	CUSTOM_FOODS_STORAGE_KEY,
	CustomFoodsStore,
	customFoodToFoodItem,
	parseCarbsInput,
	parsePortionInput,
} from '../customFoods.svelte.ts';
import { FAVORITES_STORAGE_KEY, FavoritesStore, type FavoriteRecordInput } from '../favorites.svelte.ts';
import { mealStore } from '../meal.svelte.ts';
import {
	PORTION_DEFAULTS_STORAGE_KEY,
	PortionDefaultsStore,
	portionKey,
} from '../portionDefaults.svelte.ts';
import {
	SAVED_MEALS_STORAGE_KEY,
	SavedMealsStore,
	getSavedMealTotals,
} from '../savedMeals.svelte.ts';
import { stubStorage } from './fakeStorage.ts';

let storage: ReturnType<typeof stubStorage>;

beforeEach(() => {
	storage = stubStorage();
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('CustomFoodsStore', () => {
	const soup = { name: ' Suppe ', khPer100g: 6.25, portionGrams: 300, unit: 'ml' as const };

	it('adds, edits and removes foods in g or ml', () => {
		const store = new CustomFoodsStore();
		const created = store.add(soup)!;
		expect(created).toMatchObject({ name: 'Suppe', khPer100g: 6.25, unit: 'ml' });
		expect(customFoodToFoodItem(created).isLiquid).toBe(true);

		const edited = store.update(created.id, { name: 'Eintopf', khPer100g: 8, portionGrams: 250 });
		expect(edited).toEqual({
			...created,
			name: 'Eintopf',
			khPer100g: 8,
			portionGrams: 250,
		});
		expect(new CustomFoodsStore().entries).toEqual([edited]);
		expect(store.update(created.id, { ...soup, khPer100g: 101 })).toBeNull();
		expect(store.update('custom-missing', soup)).toBeNull();
		expect(store.remove(created.id)).toBe(true);
		expect(store.remove(created.id)).toBe(false);
	});

	it.each([
		[300, [150, 300, 450]],
		[1, [1, 1, 2]],
		[4000, [2000, 4000, 5000]],
		[5000, [2500, 5000]],
	])('offers sizes around a portion of %d within the largest amount', (portionGrams, expected) => {
		const food = new CustomFoodsStore().add({ ...soup, portionGrams })!;
		expect(customFoodToFoodItem(food).portions.map(({ grams }) => grams)).toEqual(expected);
	});

	it('loads entries from before the unit existed as grams', () => {
		const old = { id: 'custom-1', name: 'Brot', khPer100g: 45, portionGrams: 50, createdAt: 1 };
		storage.setItem(CUSTOM_FOODS_STORAGE_KEY, JSON.stringify([old]));
		const store = new CustomFoodsStore();
		expect(store.entries).toEqual([{ ...old, unit: 'g' }]);
		expect(store.persistError).toBeNull();
	});

	it('rejects a change it cannot store and says so', () => {
		const store = new CustomFoodsStore();
		storage.full = true;
		expect(store.add(soup)).toBeNull();
		expect(store.entries).toEqual([]);
		expect(store.persistError).toBe('save');
		storage.full = false;
		expect(store.add(soup)).not.toBeNull();
		expect(store.persistError).toBeNull();
	});

	it('parses form input within range', () => {
		expect(parseCarbsInput('12,25')).toBe(12.25);
		expect(parseCarbsInput('100,5')).toBeNull();
		expect(parsePortionInput('1.000')).toBeNull();
		expect(parsePortionInput('1.000', 'de')).toBe(1000);
		expect(parsePortionInput('0')).toBeNull();
		expect(parsePortionInput('5001')).toBeNull();
	});
});

describe('SavedMealsStore', () => {
	const item: MealEntry = {
		id: 'a',
		timestamp: '2026-01-01T12:00:00.000Z',
		name: 'Brot',
		source: 'manual',
		grams: 50,
		khPer100g: 48,
		carbsGrams: 24,
		be: 2,
		ke: 2.4,
	};

	it('saves, loads into the meal, syncs and removes', () => {
		const store = new SavedMealsStore();
		const other = new SavedMealsStore();
		expect(store.save(' ', [item])).toBeNull();
		expect(store.save('Leer', [])).toBeNull();
		const saved = store.save(' Frühstück ', [item, { ...item, id: 'b' }])!;
		expect(saved.name).toBe('Frühstück');
		expect(getSavedMealTotals(saved.entries)).toEqual({ carbsGrams: 48, be: 4, ke: 4.8 });

		other.sync(SAVED_MEALS_STORAGE_KEY);
		expect(other.templates).toEqual([saved]);

		mealStore.sync(null);
		expect(store.loadIntoMeal(saved.id)).toBe(2);
		expect(mealStore.totalBe).toBe(4);
		expect(store.loadIntoMeal('missing')).toBe(0);
		expect(store.remove(saved.id)).toBe(true);
		expect(new SavedMealsStore().templates).toEqual([]);
	});

	it('leaves out a template with a broken entry, but keeps a backup', () => {
		const template = { id: 's', name: 'X', createdAt: item.timestamp };
		const raw = JSON.stringify([
			{ ...template, entries: [item, {}] },
			{ ...template, id: 't', entries: [item] },
		]);
		storage.setItem(SAVED_MEALS_STORAGE_KEY, raw);
		const store = new SavedMealsStore();
		expect(store.templates.map(({ id }) => id)).toEqual(['t']);
		expect(store.templates[0]?.entries[0]?.unit).toBe('g');
		expect(store.persistError).toBe('load');
		expect(storage.json(`${SAVED_MEALS_STORAGE_KEY}.backup`)).toEqual([raw]);
	});
});

describe('FavoritesStore', () => {
	const favorite = (id: string): FavoriteRecordInput => ({
		id,
		name: id,
		category: 'obst',
		carbsPer100g: 11.4,
		defaultGrams: 150,
		source: 'food',
	});

	it('counts, ranks, limits, syncs and clears', () => {
		const store = new FavoritesStore();
		for (let i = 0; i < 30; i += 1) store.record(favorite(`f${i}`));
		store.record(favorite('f3'));
		expect(store.top).toHaveLength(6);
		expect(store.top[0]).toMatchObject({ id: 'f3', count: 2 });
		expect(store.entries).toHaveLength(24);
		store.record({ ...favorite('bad'), defaultGrams: 0 });
		expect(store.entries.some(({ id }) => id === 'bad')).toBe(false);

		const other = new FavoritesStore();
		other.clear();
		store.sync(FAVORITES_STORAGE_KEY);
		expect(store.entries).toEqual([]);
	});
});

describe('FavoritesStore migration', () => {
	it('drops favorites of earlier BLS catalogs and says so until it was read', () => {
		const stored = ['bls-b100000', 'bls-v4-b100000', 'apfel'].map((id) => ({
			id,
			name: id,
			category: 'obst',
			carbsPer100g: 11.4,
			defaultGrams: 150,
			source: 'bls',
			count: 1,
			lastUsedAt: 1,
		}));
		window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(stored));
		const store = new FavoritesStore();
		expect(store.entries.map(({ id }) => id)).toEqual(['bls-v4-b100000', 'apfel']);
		expect(store.persistError).toBeNull();
		expect(store.droppedLegacy).toBe(true);
		const reloaded = new FavoritesStore();
		expect(reloaded.droppedLegacy).toBe(true);
		reloaded.acknowledgeDropped();
		expect(new FavoritesStore().droppedLegacy).toBe(false);
		expect(new FavoritesStore().entries).toHaveLength(2);
	});
});

describe('PortionDefaultsStore', () => {
	it('remembers, resets and syncs an amount per food', () => {
		const store = new PortionDefaultsStore();
		const other = new PortionDefaultsStore();
		expect(store.set('apfel', 180)).toBe(true);
		expect(store.set('apfel', 0)).toBe(false);
		expect(store.set('apfel', 5001)).toBe(false);
		expect(store.get('apfel')).toBe(180);
		expect(store.get('toString')).toBeUndefined();
		expect(store.get(null)).toBeUndefined();
		other.sync(PORTION_DEFAULTS_STORAGE_KEY);
		expect(other.get('apfel')).toBe(180);
		expect(store.reset('apfel')).toBe(true);
		expect(new PortionDefaultsStore().get('apfel')).toBeUndefined();
	});

	it('derives a key only for foods that can be recognised again', () => {
		const nutrition = { kind: 'nutrition', name: 'X', khPer100g: 1 } as const;
		expect(portionKey({ ...nutrition, source: 'barcode', barcode: '40' })).toBe('barcode-40');
		expect(portionKey({ ...nutrition, source: 'ocr' })).toBeNull();
	});
});
