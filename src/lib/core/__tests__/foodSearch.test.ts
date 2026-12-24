import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BlsCatalogEntry } from '../catalog/bls.ts';
import { isRawFood, needsRawLabel } from '../catalog/everyday.ts';
import { EVERYDAY_FOODS } from '../catalog/everydayFoods.ts';
import { normalizeSearchText } from '../catalog/fuzzy.ts';
import { getFoodsByPacks } from '../catalog/foods.ts';
import { searchFoods } from '../catalog/search.ts';
import { blsMessages } from '../../state/blsMessages.ts';
import { messages } from '../../state/messages.ts';

const bls = JSON.parse(
	readFileSync(new URL('../../../../static/data/bls4-catalog.json', import.meta.url), 'utf8')
) as BlsCatalogEntry[];
const curated = getFoodsByPacks(['de-core', 'de-auswaerts', 'east-europe']);
const names = (query: string) => searchFoods({ query, curated, bls }).map(({ food }) => food.nameDe);

describe('searchFoods', () => {
	it('shows real milk before curated foods that only contain milk', () => {
		const hits = names('Milch');
		expect(hits[0]).toMatch(/Vollmilch/);
		expect(hits.indexOf('Kakao / Heiße Schokolade')).toBeGreaterThan(5);
	});

	it('puts an exact curated name first and lists it once', () => {
		expect(names('Apfel')[0]).toBe('Apfel');
		const hits = names('Pumpernickel');
		expect(hits.filter((name) => name === 'Pumpernickel')).toHaveLength(1);
	});

	it('tolerates typos only without a literal hit', () => {
		expect(names('apfle')[0]).toMatch(/^Apfel/);
		expect(names('xqzwv')).toEqual([]);
	});

	it('finds translated names and respects the category', () => {
		const translate = (name: string) => (name === 'Apfel' ? 'Яблоко' : name);
		expect(searchFoods({ query: 'яблоко', curated, bls, translate })[0]?.food.nameDe).toBe('Apfel');
		const drinks = searchFoods({ query: 'milch', curated, bls, category: 'getraenke' });
		expect(drinks.every(({ food }) => food.category === 'getraenke')).toBe(true);
	});

	it('ranks English names by what the food is, not by what it contains', () => {
		const translate = (name: string) => messages[name]?.[0] ?? name;
		const search = (query: string) => searchFoods({ query, curated, bls, translate, english: true });
		const milk = search('milk').map(({ food }) => food.nameEn);
		expect(milk[0]).toMatch(/^Whole milk/);
		const plain = milk.findIndex((name) => !/^(Whole milk|Milk (low-fat|skimmed)),?/.test(name ?? ''));
		expect(plain).toBeGreaterThanOrEqual(8);
		expect(search('apple')[0]?.food.nameDe).toBe('Apfel');
		expect(search('bread')[0]?.food.nameDe).toBe('Scheibe Brot');
	});

	it('finds BLS foods by their Russian name', () => {
		const translate = (name: string) => messages[name]?.[1] ?? name;
		const hits = searchFoods({ query: 'молоко', curated, bls, translate });
		expect(hits[0]?.food.nameDe).toMatch(/Vollmilch/);
	});

	it('only translates BLS names that exist', () => {
		const known = new Set(bls.map(({ nameDe }) => nameDe));
		expect(Object.keys(blsMessages).filter((name) => !known.has(name))).toEqual([]);
	});
});

const DEFAULT_PACKS = getFoodsByPacks(['de-core', 'de-auswaerts']);
const localized = (index?: 0 | 1) => (query: string) =>
	searchFoods({
		query,
		curated: DEFAULT_PACKS,
		bls,
		translate: index === undefined ? undefined : (name) => messages[name]?.[index] ?? name,
		english: index === 0,
	});

describe('everyday search terms', () => {
	const german = localized();
	const english = localized(0);
	const russian = localized(1);

	it.each([
		['Nudeln', 'Nudeln (gekocht)'],
		['Pasta', 'Nudeln (gekocht)'],
		['Spaghetti', 'Nudeln (gekocht)'],
		['Vollkornnudeln', 'Vollkornteigwaren eifrei, gekocht'],
		['Reis', 'Reis (gekocht)'],
		['Basmati', 'Reis (gekocht)'],
		['Linsen', 'Linse reif, gekocht'],
		['Kartoffeln', 'Kartoffel (gekocht)'],
		['Süßkartoffel', 'Batate/Süßkartoffel, gekocht'],
		['Brot', 'Scheibe Brot'],
		['Brötchen', 'Brötchen'],
		['Toast', 'Weizentoastbrot/Buttertoastbrot'],
		['Pizza', 'Stück Pizza'],
		['Pommes', 'Pommes Frites'],
		['Milch', 'H-Vollmilch 3,5 % Fett, ultrahocherhitzt'],
		['Joghurt', 'Joghurt / Quark'],
		['Apfel', 'Apfel'],
		['Banane', 'Banane'],
		['Haferflocken', 'Müsli / Haferflocken'],
		['Müsli', 'Müsli / Haferflocken'],
		['Couscous', 'Couscous (Hartweizen) gekocht'],
		['Bulgur', 'Bulgur (Hartweizen) gekocht'],
		['Quinoa', 'Quinoa weiß, gekocht'],
		['Hirse', 'Hirse gekocht'],
		['Buchweizen', 'Buchweizen gekocht'],
		['Bohnen', 'Kidneybohne reif, gekocht'],
		['Kichererbsen', 'Kichererbse reif, gekocht'],
		['Erbsen', 'Erbse grün, gekocht'],
		['Mais', 'Zuckermais gekocht'],
		['Karotten', 'Karotte / Möhre'],
		['Gnocchi', 'Gnocchi gekocht'],
		['Knödel', 'Klöße / Knödel'],
		['Spätzle', 'Spätzle / Käsespätzle'],
	])('%s finds %s first', (query, expected) => {
		const hits = german(query).map(({ food }) => food);
		expect(hits[0]?.nameDe).toBe(expected);
		expect(hits.slice(0, 2).filter(needsRawLabel)).toEqual([]);
	});

	it.each([
		['pasta', 'nudeln'],
		['noodles', 'nudeln'],
		['spaghetti', 'nudeln'],
		['rice', 'reis'],
		['lentils', 'Linse reif, gekocht'],
		['potatoes', 'kartoffel'],
		['bread', 'scheibe-brot'],
		['beans', 'Kidneybohne reif, gekocht'],
		['chickpeas', 'Kichererbse reif, gekocht'],
		['corn', 'Zuckermais gekocht'],
		['fries', 'pommes'],
		['apple', 'apfel'],
	])('English: %s', (query, expected) => {
		const food = english(query)[0]?.food;
		expect([food?.id, food?.nameDe]).toContain(expected);
	});

	it.each([
		['макароны', 'nudeln'],
		['спагетти', 'nudeln'],
		['рис', 'reis'],
		['чечевица', 'Linse reif, gekocht'],
		['картошка', 'kartoffel'],
		['хлеб', 'scheibe-brot'],
		['гречка', 'Buchweizen gekocht'],
		['овсянка', 'Hafer Flocken, gekocht'],
		['горох', 'Erbse grün, gekocht'],
	])('Russian: %s', (query, expected) => {
		const food = russian(query)[0]?.food;
		expect([food?.id, food?.nameDe]).toContain(expected);
	});

	it('only refers to foods that exist', () => {
		const known = new Set([...curated.map(({ id }) => id), ...bls.map(({ nameDe }) => nameDe)]);
		const variants = new Set(
			curated.flatMap(({ id, variants = [] }) => ['?', ...variants.map((variant) => variant.id)].map((v) => `${id}#${v}`))
		);
		const unknown = EVERYDAY_FOODS.flatMap(({ foods, raw = [] }) => [...foods, ...raw]).filter((food) =>
			food.includes('#') ? !variants.has(food) : !known.has(food)
		);
		expect(unknown).toEqual([]);
	});

	it('gives every term one meaning', () => {
		const owners = new Map<string, number>();
		const conflicts = EVERYDAY_FOODS.flatMap(({ terms }, index) =>
			terms
				.split(',')
				.map(normalizeSearchText)
				.filter((term) => {
					const isTaken = owners.has(term);
					owners.set(term, index);
					return isTaken;
				})
		);
		expect(conflicts).toEqual([]);
	});

	it.each([
		['Reis roh', 'Reis poliert, roh'],
		['Nudeln ungekocht', 'Teigwaren eifrei, roh'],
		['trockene Linsen', 'Linse reif'],
	])('offers raw goods first when asked for: %s', (query, expected) => {
		expect(german(query)[0]?.food.nameDe).toBe(expected);
	});

	it('labels raw goods, including those whose name does not say so', () => {
		const labelled = (nameDe: string) => needsRawLabel(bls.find((entry) => entry.nameDe === nameDe)!);
		for (const name of ['Linse reif', 'Reis poliert, roh', 'Reis Mehl', 'Kartoffel geschält, roh', 'Weizen Mehl, Type 405']) {
			expect(labelled(name), name).toBe(true);
		}
		for (const name of ['Linse reif, gekocht', 'Banane roh', 'Rote Grütze', 'Milchreis mit Milch 3,5 % Fett und Banane roh', 'Karotte/Möhre, roh']) {
			expect(labelled(name), name).toBe(false);
		}
		expect(isRawFood({ nameDe: 'Apfel roh', category: 'obst' })).toBe(false);
	});
});

describe('variants in the query', () => {
	it.each([
		['Cola Zero', 'cola-limonade', 'zero'],
		['Cola light', 'cola-limonade', 'zero'],
		['Zero Cola', 'cola-limonade', 'zero'],
		['Cola ohne Zucker', 'cola-limonade', 'zero'],
		['Fanta Zero', 'cola-limonade', 'zero'],
		['Fanta', 'cola-limonade', 'limo-orange'],
		['Cola', 'cola-limonade', undefined],
		['Cola mit Zucker', 'cola-limonade', 'normal'],
		['alkoholfreies Bier', 'bier-pils', 'alkoholfrei'],
	])('%s', (query, id, variantId) => {
		const [hit] = localized()(query);
		expect(hit?.food.id).toBe(id);
		expect(hit?.variantId).toBe(variantId);
	});

	it('understands other languages', () => {
		expect(localized(0)('diet cola')[0]?.variantId).toBe('zero');
		expect(localized(1)('кола без сахара')[0]?.variantId).toBe('zero');
	});

	it('does not turn every "light" product into cola', () => {
		expect(localized()('Milch light').some(({ food }) => food.id === 'cola-limonade')).toBe(false);
	});
});
