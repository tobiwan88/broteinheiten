import { describe, expect, it } from 'vitest';
import {
  buildOffProductUrl,
  normalizeOffProduct,
  parseServingGrams,
  toFiniteNumber,
  type OffApiResponse,
} from '../ml/off.ts';

describe('off helpers', () => {
  it('parses numbers with comma or dot rounded to 1 decimal', () => {
    expect(toFiniteNumber(12.34)).toBe(12.3);
    expect(toFiniteNumber('45,67')).toBe(45.7);
    expect(toFiniteNumber('invalid')).toBeUndefined();
    expect(toFiniteNumber(Number.NaN)).toBeUndefined();
  });

  it('parses serving size from numeric quantity or text', () => {
    expect(parseServingGrams('30 g', 25)).toBe(25);
    expect(parseServingGrams('1 Glas (250 ml)')).toBe(250);
    expect(parseServingGrams('ca. 35,5g')).toBe(35.5);
    expect(parseServingGrams('ohne Angabe')).toBeUndefined();
  });

  it('normalizes Open Food Facts responses consistently', () => {
    expect(normalizeOffProduct('4001234567890', { status: 0 }, 'ean_13')).toEqual({
      barcode: '4001234567890',
      format: 'ean_13',
      source: 'not-found',
    });

    const found = normalizeOffProduct('4001234567890', {
      status: 1,
      product: {
        product_name: ' Haferkekse ',
        brands: ' Beispiel ',
        serving_size: '30 g',
        nutriments: {
          carbohydrates_100g: '60,5',
          sugars_100g: 22.14,
        },
      },
    });
    expect(found).toEqual({
      barcode: '4001234567890',
      source: 'openfoodfacts',
      productName: 'Haferkekse',
      brands: 'Beispiel',
      imageUrl: undefined,
      servingSizeText: '30 g',
      servingGrams: 30,
      unit: 'g',
      sourceUrl: 'https://world.openfoodfacts.org/product/4001234567890',
      khPer100g: 60.5,
      sugarPer100g: 22.1,
      khPerServing: 18.2,
    });

    expect(buildOffProductUrl('4001234567890')).toContain(
      '/api/v2/product/4001234567890.json?fields='
    );
  });
});

type Product = NonNullable<OffApiResponse['product']>;
const normalize = (product: Product) => normalizeOffProduct('4001', { status: 1, product });

describe('plausibility of Open Food Facts values', () => {
  it.each<[string, Product['nutriments']]>([
    ['sugar above carbs', { carbohydrates_100g: 5.3, sugars_100g: 45 }],
    ['more carbs than the energy allows', { carbohydrates_100g: 53, 'energy-kcal_100g': 56 }],
    ['the same with kJ only', { carbohydrates_100g: 53, energy_100g: 234 }],
    ['no energy left beside the fat', { carbohydrates_100g: 42, fat_100g: 71.4, 'energy-kcal_100g': 725 }],
    ['more than 100 g', { carbohydrates_100g: 530 }],
    ['negative', { carbohydrates_100g: -1 }],
  ])('hides the value: %s', (_name, nutriments) => {
    expect(normalize({ serving_size: '30 g', nutriments })).toMatchObject({
      source: 'openfoodfacts',
      implausible: true,
      khPer100g: undefined,
      sugarPer100g: undefined,
      khPerServing: undefined,
    });
  });

  it.each<[string, number, Product['nutriments']]>([
    ['chocolate', 57.5, { sugars_100g: 56.3, fat_100g: 30.9, 'energy-kcal_100g': 539 }],
    ['pure sugar', 100, { sugars_100g: 100, fat_100g: 0, 'energy-kcal_100g': 400 }],
    ['sugar-free sweets', 97, { sugars_100g: 0, polyols_100g: 97, 'energy-kcal_100g': 235 }],
    ['wine', 1, { sugars_100g: 1, fat_100g: 0, proteins_100g: 0, 'energy-kcal_100g': 82 }],
    ['nothing to compare with', 20, {}],
  ])('keeps the value: %s', (_name, carbs, nutriments) => {
    const result = normalize({ nutriments: { carbohydrates_100g: carbs, ...nutriments } });
    expect(result.khPer100g).toBe(carbs);
    expect(result.implausible).toBeUndefined();
  });
});

describe('unit of Open Food Facts values', () => {
  it.each<[string, Product, 'g' | 'ml', number | undefined]>([
    ['drink with serving', { serving_size: '1 Glas (250 ml)' }, 'ml', 250],
    ['drink without serving', { product_quantity_unit: 'ml' }, 'ml', undefined],
    ['drink with pack text only', { quantity: '1,5 l' }, 'ml', undefined],
    ['drink known by category only', { categories_tags: ['en:beverages', 'en:sodas'] }, 'ml', undefined],
    ['values stated per 100 ml', { nutrition_data_per: '100ml' }, 'ml', undefined],
    ['drink powder', { categories_tags: ['en:beverages', 'en:instant-beverages'] }, 'g', undefined],
    ['powder with a prepared serving', { quantity: '400 g', serving_size: '200 ml' }, 'g', undefined],
    ['food', { quantity: '500 g', serving_size: '30 g' }, 'g', 30],
    ['nothing stated', {}, 'g', undefined],
  ])('%s', (_name, product, unit, servingGrams) => {
    expect(normalize(product)).toMatchObject({ unit, servingGrams });
  });
});
