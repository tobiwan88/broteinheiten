import { describe, expect, it } from 'vitest';
import {
  GRAMS_PER_BE,
  GRAMS_PER_KE,
  calculateBE,
  calculateCarbs,
  calculateKE,
  calculateUnits,
  formatDecimalDe,
} from '../be/calculator.ts';

describe('beCalculator', () => {
  it('uses standard 12 g per BE and 10 g per KE constants', () => {
    expect(GRAMS_PER_BE).toBe(12);
    expect(GRAMS_PER_KE).toBe(10);
  });

  it('calculates carbs accurately rounded to 1 decimal', () => {
    // 150g apple @ 11.4 g KH / 100 g = 17.1 g KH
    expect(calculateCarbs(150, 11.4)).toBe(17.1);
    // 65g bread roll @ 51 g KH / 100 g = 33.15 -> 33.2 g KH
    expect(calculateCarbs(65, 51)).toBe(33.2);
    // 13g praline @ 48 g KH / 100 g = 6.24 -> 6.2 g KH
    expect(calculateCarbs(13, 48)).toBe(6.2);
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
    expect(calculateBE(17.1)).toBe(1.4);

    expect(calculateKE(10)).toBe(1);
    expect(calculateKE(17.1)).toBe(1.7);

    expect(calculateUnits(24, 'BE')).toBe(2);
    expect(calculateUnits(24, 'KE')).toBe(2.4);
  });

  it('formats numbers with German decimal comma', () => {
    expect(formatDecimalDe(1.5)).toBe('1,5');
    expect(formatDecimalDe(2)).toBe('2,0');
    expect(formatDecimalDe(3.25, 2)).toBe('3,25');
  });
});
