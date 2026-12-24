import { describe, expect, it } from 'vitest';
import type { ConfirmationSubject } from '../../types/index.ts';
import { FOOD_MAP, FOODS } from '../catalog/foods.ts';
import { getToppings } from '../catalog/toppings.ts';
import { readMealEntry } from '../meal/entry.ts';
import { createResultEntry, GENERAL_VARIANT_ID, getEntryChoices, getVariantOptions, withChoices } from '../meal/result.ts';

const food = (id: string) => FOOD_MAP[id]!;

describe('getVariantOptions', () => {
	it('always has a visible choice for the value in use', () => {
		for (const item of FOODS.filter(({ variants }) => variants?.length)) {
			const { options, defaultId } = getVariantOptions(item);
			expect(options.find(({ id }) => id === defaultId)?.khPer100g, item.id).toBe(item.khPer100g);
		}
	});

	it('selects regular cola, and "not sure" when no variant fits', () => {
		expect(getVariantOptions(food('cola-limonade')).defaultId).toBe('normal');
		expect(getVariantOptions(food('praline')).defaultId).toBe(GENERAL_VARIANT_ID);
		expect(getVariantOptions(food('apfel')).options).toEqual([]);
	});
});

describe('createResultEntry', () => {
	it('keeps the variant and unit of a drink', () => {
		const cola = food('cola-limonade');
		const variant = getVariantOptions(cola).options.find(({ id }) => id === 'zero');
		const subject: ConfirmationSubject = { kind: 'food', food: cola, source: 'manual' };
		const entry = createResultEntry({ subject, amount: 330, variant, toppings: [] });
		expect(entry).toMatchObject({ unit: 'ml', variantId: 'zero', carbsGrams: 0, be: 0, sugarPer100g: 0 });
		expect(readMealEntry(entry)).toEqual(entry);
	});

	it('adds toppings once and stores exact carbs', () => {
		const roll = food('broetchen');
		const { options, defaultId } = getVariantOptions(roll);
		const entry = createResultEntry({
			subject: { kind: 'food', food: roll, source: 'manual' },
			amount: 65,
			variant: options.find(({ id }) => id === defaultId),
			toppings: getToppings(roll).filter(({ id }) => id === 'marmelade'),
			portion: { label: 'Mittel', grams: 65 },
		});
		expect(entry.carbsGrams).toBeCloseTo(43.15);
		expect(entry).toMatchObject({
			variantLabel: 'Weizen · + Marmelade / Honig',
			portionLabel: 'Mittel',
			sugarPer100g: 2.5,
		});
	});

	it('does not store "not sure" as a variant', () => {
		const praline = food('praline');
		const [general] = getVariantOptions(praline).options;
		const entry = createResultEntry({
			subject: { kind: 'food', food: praline, source: 'manual' },
			amount: 13,
			variant: general,
			toppings: [],
		});
		expect(entry.khPer100g).toBe(48);
		expect(entry).not.toHaveProperty('variantId');
		expect(entry).not.toHaveProperty('variantLabel');
	});

	it('keeps the barcode', () => {
		const entry = createResultEntry({
			subject: { kind: 'nutrition', name: 'Kekse', source: 'barcode', khPer100g: 60, barcode: '123' },
			amount: 20,
			toppings: [],
		});
		expect(entry).toMatchObject({ barcode: '123', unit: 'g', carbsGrams: 12, be: 1 });
	});
});

describe('withChoices', () => {
	const entryFor = (id: string, toppingIds: string[] = []) => {
		const item = food(id);
		const { options, defaultId } = getVariantOptions(item);
		return createResultEntry({
			subject: { kind: 'food', food: item, source: 'manual' },
			amount: 100,
			variant: options.find((option) => option.id === defaultId),
			toppings: getToppings(item).filter((topping) => toppingIds.includes(topping.id)),
			portion: { label: 'Mittel', grams: 100 },
		});
	};

	it('reads back what was chosen and changes nothing when it stays the same', () => {
		const entry = entryFor('broetchen', ['marmelade']);
		const { chosen } = getEntryChoices(entry)!;
		expect(chosen).toEqual({ variantId: 'weizen', toppingIds: ['marmelade'] });
		expect(withChoices(entry, chosen)).toEqual(entry);
	});

	it('returns to the general value', () => {
		const praline = withChoices(entryFor('praline'), { variantId: 'marzipan', toppingIds: [] });
		expect(praline).toMatchObject({ carbsGrams: 50, variantId: 'marzipan' });
		const general = withChoices(praline, { variantId: GENERAL_VARIANT_ID, toppingIds: [] });
		expect(general.carbsGrams).toBe(48);
		expect(general).not.toHaveProperty('variantId');
	});

	it('offers nothing for foods without choices', () => {
		expect(getEntryChoices(entryFor('apfel'))).toBeNull();
	});
});

describe('getToppings', () => {
	it('offers toppings for bakery items only', () => {
		expect(getToppings(food('waffel'))).toHaveLength(3);
		expect(getToppings(food('apfel'))).toHaveLength(0);
	});
});
