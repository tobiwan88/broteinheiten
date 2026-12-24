import { describe, expect, it } from 'vitest';
import { parseAmount } from '../be/amount.ts';

describe('parseAmount', () => {
	it.each([
		['100', 100],
		[' 12,5 ', 12.5],
		['12.5', 12.5],
		['0,25', 0.25],
		['0.125', 0.125],
		['1.234,5', 1234.5],
		['1,234.5', 1234.5],
		['1 000', 1000],
		['1\u00a0000,5', 1000.5],
		['1\u202f000', 1000],
		["1'000", 1000],
		['1.000.000', 1_000_000],
	])('parses %j without a locale', (raw, expected) => {
		expect(parseAmount(raw)).toBe(expected);
	});

	it('never reads a thousands group as a small decimal', () => {
		for (const raw of ['1.000', '1,000', '12.500', '1.125']) expect(parseAmount(raw)).toBeNull();
		expect(parseAmount('1.000', { locale: 'de' })).toBe(1000);
		expect(parseAmount('1,000', { locale: 'en' })).toBe(1000);
		expect(parseAmount('1,000', { locale: 'de' })).toBeNull();
		expect(parseAmount('1.000', { locale: 'en' })).toBeNull();
		expect(parseAmount('1.000', { locale: 'ru' })).toBeNull();
		expect(parseAmount('1,000', { locale: 'ru' })).toBeNull();
	});

	it.each(['', ' ', '-5', '+5', '5.', ',5', '1e3', 'abc', '10 g', '1,2,3', '1.00.000', '1.000.5',
		'1 000.000,5', '1000.000', '1.0000', 'Infinity', '0x10',
	])('rejects %j', (raw) => {
		expect(parseAmount(raw, { locale: 'de' })).toBeNull();
	});

	it('applies inclusive bounds', () => {
		expect(parseAmount('0')).toBe(0);
		expect(parseAmount('100', { max: 100 })).toBe(100);
		expect(parseAmount('100,1', { max: 100 })).toBeNull();
		expect(parseAmount('0,5', { min: 1 })).toBeNull();
	});
});
