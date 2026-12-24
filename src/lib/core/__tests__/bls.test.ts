import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BlsEntry } from '../../types/index.ts';
import {
	blsEntryToFoodItem,
	findBlsEntryById,
	PORTION_GRAMS,
	searchBlsCatalog,
	type BlsCatalogEntry,
	type BlsPortionClass,
} from '../catalog/bls.ts';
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
		expect(drinkItem.id).toBe('bls-v4-n101200');
		expect(drinkItem.pack).toBe('de-core');
		expect(drinkItem.visionEnabled).toBe(false);
		expect(drinkItem.isLiquid).toBe(true);
		expect(drinkItem.portions.map((p) => p.label)).toEqual(['Klein', 'Mittel', 'Groß']);
		expect(drinkItem.portions[1]?.grams).toBe(300);

		const cakeItem = blsEntryToFoodItem(SAMPLE_ENTRIES[1]!);
		expect(cakeItem.id).toBe('bls-v4-d203100');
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

describe('official BLS 4.0 catalog', () => {
	const catalog = JSON.parse(
		readFileSync(new URL('../../../../static/data/bls4-catalog.json', import.meta.url), 'utf8')
	) as BlsCatalogEntry[];
	const byCode = new Map(catalog.map((entry) => [entry.code, entry]));

	const mediumGrams = (entry: BlsCatalogEntry) => blsEntryToFoodItem(entry).portions[1]!.grams;
	const names = (entries: BlsCatalogEntry[]) => entries.map((entry) => entry.nameDe);

	it('contains all 7,140 foods with unique codes', () => {
		expect(catalog).toHaveLength(7140);
		expect(byCode.size).toBe(7140);
	});

	// Werte aus BLS_4_0_Daten_2025_DE.xlsx (CHO, SUGAR), auf eine Nachkommastelle gerundet.
	it.each([
		['C133000', 'Hafer Flocken', 53.3, 0.7],
		['B780500', 'Pumpernickel', 31.1, undefined],
		['F840100', 'Rosine/Sultanine (Weinbeere getrocknet)', 61.8, undefined],
		['M111300', 'Vollmilch frisch, 3,5 % Fett, pasteurisiert', 4, undefined],
		['N330000', 'Colagetränk koffeinhaltig', 10.3, undefined],
		['S120000', 'Honig', 74.1, undefined],
		['Y036322', 'Königsberger Klopse', 3.6, undefined],
	])('matches the source for %s %s', (code, name, carbs, sugar) => {
		const entry = byCode.get(code);
		expect(entry?.nameDe).toBe(name);
		expect(entry?.khPer100g).toBe(carbs);
		if (sugar !== undefined) expect(entry?.sugarPer100g).toBe(sugar);
	});

	it('gives every entry a portion that fits its food group', () => {
		const small: BlsPortionClass[] = ['pinch', 'spoon'];
		const liquid: BlsPortionClass[] = ['shot', 'wine', 'cup', 'drink'];
		const problems = catalog.filter((entry) => {
			const { code, nameDe, portion, khPer100g } = entry;
			if (!portion || !(portion in PORTION_GRAMS)) return true;
			if (Boolean(entry.isLiquid) !== liquid.includes(portion)) return true;
			// Löffelportionen nie für Mahlzeiten, Fleisch, Brot, Kuchen oder frisches Obst
			if (small.includes(portion) && /^[BDUWX]|^Y(?!7)/.test(code)) return true;
			if (small.includes(portion) && /^F/.test(code) && !/saft|mus$/i.test(nameDe)) return true;
			// Zuckerreiches, Trockenobst, Mehl, Flocken: nie in Tellergröße
			return khPer100g > 60 && mediumGrams(entry) > 60;
		});
		expect(names(problems)).toEqual([]);
	});

	it.each([
		['Y036322', 'Königsberger Klopse', 280],
		['Y151112', 'Rinderroulade geschmort, mit Sauce', 280],
		['Y162212', 'Sauerbraten vom Rind, mit Sauce', 280],
		['F533100', 'Honigmelone roh', 150],
		['G570132', 'Zuckermais gekocht', 150],
		['F921900', 'Apfelkompott/Apfelmus, gezuckert, Konserve', 150],
		['F840100', 'Rosine/Sultanine (Weinbeere getrocknet)', 30],
		['F504400', 'Dattel getrocknet', 30],
		['F504100', 'Dattel roh', 150],
		['S120000', 'Honig', 20],
		['S111000', 'Zucker weiß (Raffinadezucker/Weißzucker)', 20],
		['B780500', 'Pumpernickel', 50],
		['N330000', 'Colagetränk koffeinhaltig', 300],
	])('uses the right medium portion for %s %s', (code, name, grams) => {
		const entry = byCode.get(code)!;
		expect(entry.nameDe).toBe(name);
		expect(mediumGrams(entry)).toBe(grams);
	});

	it('ranks milk itself before products that merely contain or start with milk', () => {
		const hits = names(searchBlsCatalog(catalog, 'Milch', 'all', 200));
		const vollmilch = hits.findIndex((name) => /^(H-)?Vollmilch/.test(name));
		const others = hits.findIndex((name) => /latte|porridge|brei|schokolade|reis|brötchen/i.test(name));
		expect(vollmilch).toBe(0);
		expect(others).toBeGreaterThan(vollmilch);
	});

	it.each([
		['Apfel', 'Apfel roh'],
		['Rosinen', 'Rosine/Sultanine (Weinbeere getrocknet)'],
		['Haferflocken', 'Hafer Flocken'],
		['Pommes', 'Pommes frites'],
		['Pumpernikel', 'Pumpernickel'],
		['Kacki', 'Kaki roh'],
	])('finds %s first as %s', (query, expected) => {
		expect(searchBlsCatalog(catalog, query)[0]?.nameDe).toBe(expected);
	});

	it('resolves only IDs of the current catalog', () => {
		const pumpernickel = byCode.get('B780500')!;
		expect(findBlsEntryById(catalog, blsEntryToFoodItem(pumpernickel).id)).toBe(pumpernickel);
		expect(findBlsEntryById(catalog, 'bls-b780500')).toBeUndefined();
	});
});
