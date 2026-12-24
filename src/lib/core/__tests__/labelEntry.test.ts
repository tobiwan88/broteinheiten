import { describe, expect, it } from 'vitest';
import { carbsPer100, findDoubt, type LabelEntry } from '../ml/labelEntry.ts';

const entry = (values: Partial<LabelEntry>): LabelEntry => ({
	carbs: 52,
	basis: '100g',
	portion: null,
	...values,
});

describe('carbsPer100', () => {
	it.each([
		[entry({}), 52],
		[entry({ basis: '100ml', carbs: 10.6 }), 10.6],
		[entry({ basis: 'portion-g', carbs: 15, portion: 30 }), 50],
		[entry({ basis: 'portion-ml', carbs: 26.5, portion: 250 }), 10.6],
		[entry({ carbs: 0 }), 0],
	])('converts %j', (values, expected) => {
		expect(carbsPer100(values)).toBeCloseTo(expected, 10);
	});

	it('needs value, basis and portion size', () => {
		expect(carbsPer100(entry({ carbs: null }))).toBeNull();
		expect(carbsPer100(entry({ basis: null }))).toBeNull();
		expect(carbsPer100(entry({ basis: 'portion-g' }))).toBeNull();
	});

	it('rejects more carbs than food', () => {
		expect(carbsPer100(entry({ carbs: 100.1 }))).toBeNull();
		expect(carbsPer100(entry({ basis: 'portion-g', carbs: 40, portion: 30 }))).toBeNull();
	});
});

describe('findDoubt', () => {
	it.each([
		[entry({ carbs: 101 }), {}, 'impossible'],
		[entry({ carbs: 3 }), { sugar: 24 }, 'sugar'],
		[entry({ carbs: 90 }), { kcal: 50 }, 'energy'],
		[entry({ basis: 'portion-g', carbs: 3, portion: 30 }), { sugar: 24 }, 'sugar'],
		[entry({}), { sugar: 24, kcal: 400 }, null],
		[entry({}), {}, null],
		[entry({ basis: null, carbs: 3 }), { sugar: 24 }, null],
	])('%j with %j: %s', (values, others, expected) => {
		expect(findDoubt(values, others)).toBe(expected);
	});
});
