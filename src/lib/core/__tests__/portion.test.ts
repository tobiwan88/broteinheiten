import { describe, expect, it } from 'vitest';
import type { AmountUnit, ConfirmationSubject } from '../../types/index.ts';
import {
	formatAmountInput,
	getAmountOrigin,
	getAmountScale,
	getAmountUnit,
	getDefaultAmount,
	getPortionOptions,
	parsePortionAmount,
	stepAmount,
} from '../be/portion.ts';
import { customFoodToFoodItem } from '../../state/customFoods.svelte.ts';
import { blsEntryToFoodItem } from '../catalog/bls.ts';
import { FOOD_MAP } from '../catalog/foods.ts';

const apple: ConfirmationSubject = { kind: 'food', food: FOOD_MAP['apfel']!, source: 'vision' };

function label(serving: { servingGrams?: number; servingUnit?: AmountUnit; isLiquid?: boolean } = {}) {
	return { kind: 'nutrition', name: 'Etikett', source: 'ocr', khPer100g: 52, ...serving } as const;
}

describe('portion options', () => {
	it('uses the standard portion of a food', () => {
		expect(getDefaultAmount(apple)).toBe(150);
		expect(getAmountOrigin(apple, 150)).toBe('standard');
		expect(getAmountOrigin(apple, 137)).toBe('user');
	});

	it('prefers the own amount and offers it as an option', () => {
		expect(getDefaultAmount(apple, 130)).toBe(130);
		expect(getPortionOptions(apple, 130).at(-1)).toEqual({ label: 'Eigene', grams: 130 });
		expect(getPortionOptions(apple, 150)).toHaveLength(3);
		expect(getAmountOrigin(apple, 130, 130)).toBe('own');
		expect(getDefaultAmount(label({ servingGrams: 30 }), 45)).toBe(45);
	});

	it('preselects the serving of a label', () => {
		const subject = label({ servingGrams: 30, servingUnit: 'g' });
		expect(getDefaultAmount(subject)).toBe(30);
		expect(getPortionOptions(subject).map(({ grams }) => grams)).toEqual([15, 30, 60]);
		expect(getAmountOrigin(subject, 30)).toBe('label');
		expect(getAmountOrigin({ ...subject, source: 'barcode' }, 30)).toBe('barcode');
	});

	it.each([
		label(),
		label({ servingGrams: 0 }),
		label({ servingGrams: 9000 }),
		label({ servingGrams: 250, servingUnit: 'ml' }),
		{ ...label({ servingGrams: 30 }), implausible: true as const },
	])('makes the user choose when there is no usable serving', (subject) => {
		expect(getDefaultAmount(subject)).toBeNull();
		expect(getPortionOptions(subject).every((option) => option.label === undefined)).toBe(true);
		expect(getAmountOrigin(subject, null)).toBe('none');
		expect(getAmountOrigin(subject, 100)).toBe('user');
	});

	it('never offers the same amount twice', () => {
		const tiny = customFoodToFoodItem({
			id: 'custom-1', name: 'Süßstoff', khPer100g: 90, portionGrams: 1, unit: 'g', createdAt: 1,
		});
		const subject: ConfirmationSubject = { kind: 'food', food: tiny, source: 'manual' };
		expect(getPortionOptions(subject, 1)).toEqual([
			{ label: 'Mittel', grams: 1 },
			{ label: 'Groß', grams: 2 },
		]);
		expect(getPortionOptions(label({ servingGrams: 0.1 })).map(({ grams }) => grams)).toEqual([0.1, 0.2]);
	});

	it('does not call the usual size of a BLS class a standard portion', () => {
		const bread = blsEntryToFoodItem({ code: 'B1', nameDe: 'Brot', category: 'backwaren', khPer100g: 40 });
		expect(getAmountOrigin({ kind: 'food', food: bread, source: 'manual' }, 50)).toBe('typical');
	});

	it('knows the unit', () => {
		expect(getAmountUnit(apple)).toBe('g');
		expect(getAmountUnit(label({ isLiquid: true }))).toBe('ml');
	});
});

describe('amount scale and steps', () => {
	it('fits the food', () => {
		expect(getAmountScale([{ grams: 18 }], 'g')).toEqual({ step: 1, max: 40 });
		expect(getAmountScale([{ grams: 200 }], 'g')).toEqual({ step: 5, max: 400 });
		expect(getAmountScale([{ grams: 500 }], 'ml')).toEqual({ step: 10, max: 1000 });
		expect(getAmountScale([{ grams: 5000 }], 'g').max).toBe(5000);
	});

	it('stays within the limits', () => {
		expect(stepAmount(null, 5)).toBe(5);
		expect(stepAmount(12.5, 5)).toBe(17.5);
		expect(stepAmount(7, -5)).toBe(5);
		expect(stepAmount(4998, 5)).toBe(5000);
	});
});

describe('amount text', () => {
	it('never reads "1.000" as 1', () => {
		expect(parsePortionAmount('1.000', 'de')).toBe(1000);
		expect(parsePortionAmount('1.000', 'en')).toBeNull();
		expect(parsePortionAmount('1.000', 'ru')).toBeNull();
	});

	it('rejects zero, too much and text', () => {
		for (const raw of ['', '0', '5001', '-5', 'abc']) expect(parsePortionAmount(raw, 'de')).toBeNull();
	});

	it.each(['de', 'en', 'ru'] as const)('reads its own output back (%s)', (locale) => {
		for (const amount of [0.5, 12.5, 33.25, 330, 1000, 5000]) {
			expect(parsePortionAmount(formatAmountInput(amount, locale), locale)).toBe(amount);
		}
	});
});
