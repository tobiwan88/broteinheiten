import { describe, expect, it } from 'vitest';
import type { BlsEntry } from '../../types/index.ts';
import { blsEntryToFoodItem, searchBlsCatalog } from '../catalog/bls.ts';
import { scoreFuzzyMatch } from '../catalog/fuzzy.ts';

const SAMPLE_ENTRIES: BlsEntry[] = [
	{
		code: 'B101100',
		nameDe: 'Weizenbrötchen',
		category: 'backwaren',
		khPer100g: 51.0,
		sugarPer100g: 2.5,
		kcalPer100g: 256,
	},
	{
		code: 'D203100',
		nameDe: 'Käsekuchen mit Mürbeteig',
		category: 'kuchen',
		khPer100g: 26.5,
		sugarPer100g: 16.0,
		kcalPer100g: 290,
	},
	{
		code: 'N101200',
		nameDe: 'Apfelschorle',
		category: 'getraenke',
		khPer100g: 5.5,
		sugarPer100g: 5.2,
		isLiquid: true,
	},
	{
		code: 'F101100',
		nameDe: 'Apfel frisch',
		category: 'obst',
		khPer100g: 11.4,
		sugarPer100g: 10.3,
	},
	{
		code: 'K402100',
		nameDe: 'Süßkartoffel gegart',
		category: 'herzhaft',
		khPer100g: 20.1,
		aliases: ['Batate'],
	},
];

describe('bls catalog', () => {
	it('matches German umlauts and ß tolerantly (ae/oe/ue/ss)', () => {
		const kaese = searchBlsCatalog(SAMPLE_ENTRIES, 'kaesekuchen');
		expect(kaese.map((e) => e.code)).toContain('D203100');

		const broetchen = searchBlsCatalog(SAMPLE_ENTRIES, 'broetchen');
		expect(broetchen.map((e) => e.code)).toContain('B101100');

		const suess = searchBlsCatalog(SAMPLE_ENTRIES, 'suesskartoffel');
		expect(suess.map((e) => e.code)).toContain('K402100');
	});

	it('filters by category and respects limit', () => {
		const onlyDrinks = searchBlsCatalog(SAMPLE_ENTRIES, 'apfel', 'getraenke');
		expect(onlyDrinks).toHaveLength(1);
		expect(onlyDrinks[0]?.code).toBe('N101200');

		const limited = searchBlsCatalog(SAMPLE_ENTRIES, '', 'all', 2);
		expect(limited).toHaveLength(2);
	});

	it('matches aliases', () => {
		const res = searchBlsCatalog(SAMPLE_ENTRIES, 'batate');
		expect(res[0]?.code).toBe('K402100');
	});

	it('converts a BlsEntry into a FoodItem with sensible default portions', () => {
		const drinkItem = blsEntryToFoodItem(SAMPLE_ENTRIES[2]!);
		expect(drinkItem.id).toBe('bls-n101200');
		expect(drinkItem.pack).toBe('de-core');
		expect(drinkItem.visionEnabled).toBe(false);
		expect(drinkItem.isLiquid).toBe(true);
		expect(drinkItem.portions.map((p) => p.label)).toEqual(['Klein', 'Mittel', 'Groß']);
		expect(drinkItem.portions[1]?.grams).toBe(300);

		const cakeItem = blsEntryToFoodItem(SAMPLE_ENTRIES[1]!);
		expect(cakeItem.id).toBe('bls-d203100');
		expect(cakeItem.khPer100g).toBe(26.5);
		expect(cakeItem.sugarPer100g).toBe(16.0);
		expect(cakeItem.portions[1]?.grams).toBe(130);
	});

	it('tolerates common typos, transpositions, and Cyrillic aliases', () => {
		expect(searchBlsCatalog(SAMPLE_ENTRIES, 'Apfle').map((e) => e.code)).toContain('F101100');
		expect(searchBlsCatalog(SAMPLE_ENTRIES, 'Kaesekuchn').map((e) => e.code)).toContain('D203100');
		expect(searchBlsCatalog(SAMPLE_ENTRIES, 'Batatte').map((e) => e.code)).toContain('K402100');

		expect(scoreFuzzyMatch('Kacki', 'Kaki / Sharon', ['Persimone', 'Churma', 'Хурма'])).toBeGreaterThan(0);
		expect(scoreFuzzyMatch('Хурма', 'Kaki / Sharon', ['Persimone', 'Churma', 'Хурма'])).toBeGreaterThan(0);
		expect(scoreFuzzyMatch('Schnizel', 'Schnitzel', [])).toBeGreaterThan(0);
		expect(scoreFuzzyMatch('xyz123', 'Kaki / Sharon', [])).toBe(0);
	});
});
