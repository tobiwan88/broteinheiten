import { describe, expect, it } from 'vitest';
import {
  GRAMS_PER_BE,
  GRAMS_PER_KE,
  calculateBE,
  calculateCarbs,
  calculateKE,
  calculateUnits,
  estimateFoodUnits,
  getDefaultPortion,
  round1,
} from '../be/calculator.ts';
import type { FoodItem } from '../../types/index.ts';

describe('beCalculator', () => {
  it('uses standard 12 g per BE and 10 g per KE constants', () => {
    expect(GRAMS_PER_BE).toBe(12);
    expect(GRAMS_PER_KE).toBe(10);
  });

  it('calculates carbs exactly', () => {
    // 150g apple @ 11.4 g KH / 100 g = 17.1 g KH
    expect(calculateCarbs(150, 11.4)).toBe(17.1);
    // 65g bread roll @ 51 g KH / 100 g = 33.15 g KH
    expect(calculateCarbs(65, 51)).toBe(33.15);
    // 13g praline @ 48 g KH / 100 g = 6.24 g KH
    expect(calculateCarbs(13, 48)).toBe(6.24);
  });

  it('handles zero, negative, and non-finite inputs safely', () => {
    expect(calculateCarbs(0, 50)).toBe(0);
    expect(calculateCarbs(-10, 50)).toBe(0);
    expect(calculateCarbs(100, -5)).toBe(0);
    expect(calculateCarbs(Number.NaN, 50)).toBe(0);
    expect(calculateCarbs(100, Number.POSITIVE_INFINITY)).toBe(0);

    expect(calculateBE(0)).toBe(0);
    expect(calculateBE(-12)).toBe(0);
    expect(calculateBE(Number.NaN)).toBe(0);

    expect(calculateKE(0)).toBe(0);
    expect(calculateKE(-10)).toBe(0);
    expect(calculateKE(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('calculates BE and KE and dispatches via calculateUnits', () => {
    expect(calculateBE(12)).toBe(1);
    expect(calculateBE(18)).toBe(1.5);
    expect(calculateBE(17.1)).toBeCloseTo(1.425, 10);

    expect(calculateKE(10)).toBe(1);
    expect(calculateKE(17.1)).toBeCloseTo(1.71, 10);

    expect(calculateUnits(24, 'BE')).toBe(2);
    expect(calculateUnits(24, 'KE')).toBe(2.4);
  });

  it('rounds for display without binary noise', () => {
    expect(round1(33.15)).toBe(33.2);
    expect(round1(0.05)).toBe(0.1);
    expect(round1(1.425)).toBe(1.4);
  });

  it('computes BE from exact carbs, not from rounded ones', () => {
    // 17 g @ 45.6 % = 7.752 g -> 0.646 BE; rounding carbs to 7.8 first would show 0.7
    expect(round1(calculateBE(calculateCarbs(17, 45.6)))).toBe(0.6);
  });

  it('resolves default portion and estimates food units for solid and liquid items', () => {
    const apple: FoodItem = {
      id: 'apfel',
      nameDe: 'Apfel',
      category: 'obst',
      pack: 'de-core',
      khPer100g: 11.4,
      promptsEn: [],
      portions: [
        { label: 'Klein', grams: 120 },
        { label: 'Mittel', grams: 150 },
        { label: 'Groß', grams: 200 },
      ],
    };
    const cola: FoodItem = {
      id: 'cola',
      nameDe: 'Cola',
      category: 'getraenke',
      pack: 'de-core',
      khPer100g: 10.6,
      promptsEn: [],
      portions: [{ label: 'Klein', grams: 200 }],
      isLiquid: true,
    };
    const emptyPortions: FoodItem = {
      id: 'custom',
      nameDe: 'Custom',
      category: 'herzhaft',
      pack: 'de-core',
      khPer100g: 12,
      promptsEn: [],
      portions: [],
    };

    expect(getDefaultPortion(apple).grams).toBe(150);
    expect(getDefaultPortion(cola).grams).toBe(200);
    expect(getDefaultPortion(emptyPortions)).toEqual({ label: 'Mittel', grams: 100 });

    expect(getDefaultPortion(apple, 200).label).toBe('Groß');
    expect(getDefaultPortion(apple, 175)).toEqual({ label: 'Eigene', grams: 175 });
    expect(estimateFoodUnits(apple, 'KE', 100).carbsGrams).toBeCloseTo(11.4, 10);

    expect(estimateFoodUnits(apple, 'BE')).toEqual({
      portion: { label: 'Mittel', grams: 150 },
      carbsGrams: 17.1,
      units: expect.closeTo(1.425, 10),
      unitText: 'g',
    });
    expect(estimateFoodUnits(cola, 'KE')).toEqual({
      portion: { label: 'Klein', grams: 200 },
      carbsGrams: 21.2,
      units: expect.closeTo(2.12, 10),
      unitText: 'ml',
    });
  });
});
