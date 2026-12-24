import { describe, expect, it } from 'vitest';
import { isUnusuallyLarge } from '../be/plausibility.ts';

const bread = { usualAmounts: [40, 50, 80] };

describe('isUnusuallyLarge', () => {
	it.each([
		['an extra digit', { amount: 500, carbsGrams: 230, ...bread }, true],
		['more than three large portions', { amount: 250, carbsGrams: 115, ...bread }, true],
		['three slices', { amount: 150, carbsGrams: 69, ...bread }, false],
		['a lot of salad', { amount: 2000, carbsGrams: 40, usualAmounts: [100, 180, 260] }, false],
		['a large pizza', { amount: 450, carbsGrams: 130, usualAmounts: [120, 180, 350] }, false],
		['direct carbs of a big meal', { amount: 150, carbsGrams: 150 }, false],
		['direct carbs beyond any meal', { amount: 350, carbsGrams: 350 }, true],
		['the maximum as own portion', { amount: 5000, carbsGrams: 500, usualAmounts: [2500, 5000] }, true],
	])('%s', (_name, input, expected) => {
		expect(isUnusuallyLarge(input)).toBe(expected);
	});
});
