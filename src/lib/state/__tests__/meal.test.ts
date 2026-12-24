import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealEntry } from '../../types/index.ts';
import { LEGACY_MEAL_STORAGE_KEY, MEAL_STORAGE_KEY, MealStore } from '../meal.svelte.ts';
import { stubStorage } from './fakeStorage.ts';

const NOON = new Date(2026, 5, 10, 12, 0);
const HOUR = 60 * 60 * 1000;

let storage: ReturnType<typeof stubStorage>;

function entry(id: string, overrides: Partial<MealEntry> = {}): MealEntry {
	return {
		id,
		timestamp: new Date().toISOString(),
		name: 'Apfel',
		source: 'manual',
		grams: 100,
		khPer100g: 12,
		carbsGrams: 12,
		be: 1,
		ke: 1.2,
		...overrides,
	};
}

const ids = (store: MealStore) => store.entries.map((item) => item.id);

beforeEach(() => {
	vi.useFakeTimers({ now: NOON, toFake: ['Date'] });
	storage = stubStorage();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('MealStore', () => {
	it('adds, totals exactly and reloads', () => {
		const store = new MealStore();
		store.add(entry('a', { carbsGrams: 0.24 }));
		store.add(entry('b', { carbsGrams: 0.24 }));
		expect(store.totalCarbs).toBeCloseTo(0.48, 10);
		expect(store.totalBe).toBeCloseTo(0.04, 10);
		expect(new MealStore().entries).toEqual(store.entries);
	});

	it('keeps the English name until the entry is renamed', () => {
		const store = new MealStore();
		store.add(entry('a', { nameEn: 'Apple raw' }));
		expect(new MealStore().entries[0]?.nameEn).toBe('Apple raw');
		store.updateEntry('a', { name: 'Boskop' });
		expect(new MealStore().entries[0]).toMatchObject({ name: 'Boskop' });
		expect(new MealStore().entries[0]?.nameEn).toBeUndefined();
	});

	it('rejects invalid entries and a repeated confirm of the same entry', () => {
		const store = new MealStore();
		expect(store.add(entry('a', { grams: Number.NaN }))).toBeNull();
		expect(store.add(entry('a'))).not.toBeNull();
		expect(store.add(entry('a'))).toBeNull();
		expect(store.count).toBe(1);
	});

	it('stores the unit and infers it for older entries', () => {
		const store = new MealStore();
		expect(store.add(entry('a', { unit: 'ml' }))?.unit).toBe('ml');
		expect(store.add(entry('b', { foodId: 'apfel' }))?.unit).toBe('g');
		expect(store.add(entry('c', { foodId: 'cola-limonade' }))?.unit).toBe('ml');
	});

	it('adds direct carbs that can be edited like any amount', () => {
		const store = new MealStore();
		const added = store.addCarbs(24);
		expect(added).toMatchObject({ source: 'carbs', carbsGrams: 24, be: 2, unit: 'g' });
		expect(store.updateEntry(added!.id, { grams: 36 })).toBe(true);
		expect(store.totalBe).toBe(3);
		expect(store.addCarbs(0)).toBeNull();
		expect(store.addCarbs(501)).toBeNull();
		expect(store.updateEntry(added!.id, { grams: 501 })).toBe(false);
	});

	it('scales an amount but keeps fixed extras, and drops the portion label', () => {
		const store = new MealStore();
		store.add(entry('a', { carbsGrams: 22, portionLabel: 'Mittel' }));
		store.updateEntry('a', { grams: 200 });
		expect(store.entries[0]).toMatchObject({ grams: 200, carbsGrams: 34 });
		expect(store.entries[0]).not.toHaveProperty('portionLabel');
		for (const bad of [0, -1, Number.NaN, 5001]) expect(store.updateEntry('a', { grams: bad })).toBe(false);
	});

	it('does not treat rounding in older entries as an extra', () => {
		const store = new MealStore();
		store.add(entry('a', { grams: 65, khPer100g: 51, carbsGrams: 33.2 }));
		store.updateEntry('a', { grams: 100 });
		expect(store.totalCarbs).toBe(51);
	});

	it('names an entry without touching its amount', () => {
		const store = new MealStore();
		store.add(entry('a', { source: 'ocr', name: 'Etikett / Nährwerttabelle' }));
		expect(store.updateEntry('a', { name: '  ' })).toBe(false);
		expect(store.updateEntry('a', { name: ' Müsli ' })).toBe(true);
		expect(store.entries[0]).toMatchObject({ name: 'Müsli', grams: 100, carbsGrams: 12 });
	});

	it('undoes remove in place and clear without losing newer entries', () => {
		const store = new MealStore();
		for (const id of ['a', 'b', 'c']) store.add(entry(id));
		store.remove('b');
		expect(store.undoAction).toBe('remove');
		expect(store.undo()).toBe(true);
		expect(ids(store)).toEqual(['a', 'b', 'c']);
		expect(store.undo()).toBe(false);

		store.clear();
		expect(store.count).toBe(0);
		expect(store.undoAction).toBe('clear');
		store.undo();
		expect(ids(new MealStore())).toEqual(['a', 'b', 'c']);
		expect(store.history).toEqual([]);
	});

	it('keeps a cleared meal in the history when the undo is gone', () => {
		const store = new MealStore();
		store.add(entry('a'));
		store.clear();
		store.dismissUndo();
		const reloaded = new MealStore();
		expect(reloaded.count).toBe(0);
		reloaded.appendEntries(reloaded.history[0]!.entries);
		expect(reloaded.totalCarbs).toBe(12);
	});

	it('changes variant and toppings of an entry', () => {
		const store = new MealStore();
		store.add(
			entry('a', {
				foodId: 'broetchen',
				grams: 100,
				khPer100g: 51,
				carbsGrams: 61,
				variantId: 'weizen',
				variantLabel: 'Weizen · + Marmelade / Honig',
				portionLabel: 'Mittel',
			})
		);
		const choices = { variantId: 'vollkorn', toppingIds: ['nutella'] };
		expect(store.updateEntry('a', { grams: 50, choices })).toBe(true);
		// 50 g x 44 g/100 g + 11 g
		expect(store.entries[0]).toMatchObject({
			carbsGrams: 33,
			variantId: 'vollkorn',
			variantLabel: 'Vollkorn / Körner · + Nutella',
		});
	});

	it('goes stale after hours, but not at midnight', () => {
		const store = new MealStore();
		store.add(entry('a'));
		vi.setSystemTime(NOON.getTime() + 3 * HOUR);
		store.refreshClock();
		expect(store.stale).toBe(false);
		vi.setSystemTime(NOON.getTime() + 5 * HOUR);
		store.refreshClock();
		expect(store.stale).toBe(true);

		vi.setSystemTime(new Date(2026, 5, 10, 23, 50));
		store.continueMeal();
		expect(store.stale).toBe(false);
		vi.setSystemTime(new Date(2026, 5, 11, 0, 10));
		store.refreshClock();
		expect(store.stale).toBe(false);
		store.add(entry('b'));
		expect(ids(store)).toEqual(['a', 'b']);
		expect(store.history).toEqual([]);
		vi.setSystemTime(new Date(2026, 5, 11, 4, 11));
		store.refreshClock();
		expect(store.stale).toBe(true);
	});

	it('finishes a stale meal instead of extending it, and undo merges both', () => {
		const store = new MealStore();
		store.add(entry('old'));
		vi.setSystemTime(NOON.getTime() + 24 * HOUR);
		store.add(entry('new'));
		expect(ids(store)).toEqual(['new']);
		expect(store.undoAction).toBe('finish');
		expect(store.history).toMatchObject([{ date: NOON.toISOString(), carbsGrams: 12, be: 1 }]);

		store.undo();
		expect(ids(store)).toEqual(['old', 'new']);
		expect(store.history).toEqual([]);
		expect(store.stale).toBe(false);
	});

	it('extends a stale meal after continueMeal', () => {
		const store = new MealStore();
		store.add(entry('old'));
		vi.setSystemTime(NOON.getTime() + 24 * HOUR);
		store.continueMeal();
		store.add(entry('new'));
		expect(ids(store)).toEqual(['old', 'new']);
		expect(store.undoAction).toBeNull();
	});

	it('finishes, reloads and removes history with undo', () => {
		const store = new MealStore();
		expect(store.finish()).toBe(false);
		store.add(entry('a'));
		expect(store.finish()).toBe(true);
		store.add(entry('b'));
		store.finish();
		const reloaded = new MealStore();
		expect(reloaded.history).toEqual(store.history);
		expect(reloaded.history.map((meal) => meal.entries[0]?.id)).toEqual(['b', 'a']);

		reloaded.removeFinished(reloaded.history[1]!.id);
		expect(reloaded.history).toHaveLength(1);
		reloaded.undo();
		expect(reloaded.history).toEqual(store.history);
	});

	it('appends copies with new ids', () => {
		const store = new MealStore();
		const source = [entry('a')];
		expect(store.appendEntries(source)).toBe(1);
		expect(store.appendEntries(source)).toBe(1);
		expect(new Set(ids(store)).size).toBe(2);
		expect(store.appendEntries([])).toBe(0);
	});

	it('migrates the old entry array and removes it only after a successful write', () => {
		const old = entry('a', { barcode: null as unknown as string });
		storage.setItem(LEGACY_MEAL_STORAGE_KEY, JSON.stringify([old]));
		vi.setSystemTime(NOON.getTime() + 24 * HOUR);
		const store = new MealStore();
		expect(ids(store)).toEqual(['a']);
		expect(store.stale).toBe(true);
		expect(store.persistError).toBeNull();

		storage.full = true;
		store.add(entry('b'));
		expect(storage.data.has(LEGACY_MEAL_STORAGE_KEY)).toBe(true);
		storage.full = false;
		store.add(entry('c'));
		expect(storage.data.has(LEGACY_MEAL_STORAGE_KEY)).toBe(false);
		expect(new MealStore().history[0]?.entries[0]?.id).toBe('a');
	});

	it('keeps readable entries and a backup of the raw data', () => {
		const raw = JSON.stringify([entry('a'), { id: 'broken' }]);
		storage.setItem(LEGACY_MEAL_STORAGE_KEY, raw);
		const store = new MealStore();
		expect(ids(store)).toEqual(['a']);
		expect(store.persistError).toBe('load');
		expect(storage.json(`${MEAL_STORAGE_KEY}.backup`)).toEqual([raw]);
		void new MealStore();
		expect(storage.json(`${MEAL_STORAGE_KEY}.backup`)).toHaveLength(1);
	});

	it.each(['{broken', 'null', '5', '{}'])('survives corrupt storage %j', (raw) => {
		storage.setItem(MEAL_STORAGE_KEY, raw);
		const store = new MealStore();
		expect(store.count).toBe(0);
		expect(store.persistError).toBe('load');
		expect(store.add(entry('a'))).not.toBeNull();
		expect(storage.json(`${MEAL_STORAGE_KEY}.backup`)).toEqual([raw]);
	});

	it('keeps an unsaved entry visible, reports it and saves it later', () => {
		const store = new MealStore();
		storage.full = true;
		store.add(entry('a'));
		expect(store.count).toBe(1);
		expect(store.persistError).toBe('save');
		store.sync(MEAL_STORAGE_KEY);
		expect(store.count).toBe(1);
		storage.full = false;
		store.add(entry('b'));
		expect(store.persistError).toBeNull();
		expect(ids(new MealStore())).toEqual(['a', 'b']);
	});

	it('follows other tabs and never overwrites their changes', () => {
		const one = new MealStore();
		const two = new MealStore();
		one.add(entry('a'));
		two.add(entry('b'));
		expect(ids(two)).toEqual(['a', 'b']);
		one.sync('unrelated');
		expect(ids(one)).toEqual(['a']);
		one.sync(MEAL_STORAGE_KEY);
		expect(ids(one)).toEqual(['a', 'b']);
		storage.data.clear();
		one.sync(null);
		expect(one.count).toBe(0);
	});
});
