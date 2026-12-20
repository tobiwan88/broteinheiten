import { describe, expect, it } from 'vitest';
import {
  buildOffProductUrl,
  normalizeOffProduct,
  parseServingGrams,
  toFiniteNumber,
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
      khPer100g: 60.5,
      sugarPer100g: 22.1,
      khPerServing: 18.2,
    });

    expect(buildOffProductUrl('4001234567890')).toContain(
      '/api/v2/product/4001234567890.json?fields='
    );
  });
});
