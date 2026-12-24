import { describe, expect, it, vi } from 'vitest';
import { readNutritionLabel } from '../ml/labelReading.ts';
import type { OcrImageOptions } from '../ml/ocrImage.ts';

interface Passes {
  full: string;
  enlarged?: string;
  center?: string;
  size?: number;
}

async function read({ full, enlarged = '', center = '', size = 1000 }: Passes) {
  const recognize = vi.fn(async ({ cropFraction, enlarge }: OcrImageOptions) => ({
    rawText: cropFraction ? center : enlarge ? enlarged : full,
    width: size,
    height: size,
  }));
  const { parsed } = await readNutritionLabel(recognize);
  return { parsed, passes: recognize.mock.calls.length };
}

const label = (carbs: string, more = '') =>
  `Nährwerte pro 100 g\n${more}\nKohlenhydrate ${carbs}`;
const energy = 'Energie 250 kcal';

describe('readNutritionLabel', () => {
  it('needs one pass when the table confirms itself', async () => {
    const { parsed, passes } = await read({
      full: 'pro 100 g | pro Portion (30 g)\nKohlenhydrate 58,4 g 17,5 g',
    });
    expect(parsed.khPer100g).toBe(58.4);
    expect(passes).toBe(1);
  });

  it('accepts what two passes read alike', async () => {
    const { parsed } = await read({ full: label('52,0 g'), enlarged: label('52,0 g') });
    expect(parsed.khPer100g).toBe(52);
  });

  it('keeps the unit when only one pass read "100 ml"', async () => {
    const { parsed } = await read({
      full: 'Kohlenhydrate 5,5 g',
      enlarged: 'pro 100 ml\nKohlenhydrate 5,5 g',
    });
    expect(parsed).toMatchObject({ khPer100g: 5.5, isLiquid: true });
  });

  it('accepts a value the energy allows if the second pass finds none', async () => {
    const { parsed } = await read({ full: label('52,0 g', energy) });
    expect(parsed.khPer100g).toBe(52);
  });

  it('takes a self-confirming second pass over a first one without support', async () => {
    const { parsed } = await read({
      full: label('37 g'),
      enlarged: 'pro 100 g | pro Portion (6 g)\nKohlenhydrate 61,5 g 3,7 g',
    });
    expect(parsed.khPer100g).toBe(61.5);
  });

  it.each<[string, Passes]>([
    ['a value nothing supports (5.3 read as 53)', { full: '', center: label('53', 'davon Zucker 45') }],
    ['passes that differ (17 read as 7)', { full: label('7 g', energy), enlarged: label('17 g', energy) }],
    [
      'a value the energy of the other pass rules out',
      { full: label('37 g', energy), enlarged: 'pro 100 g\nEnergie 88 kcal' },
    ],
  ])('reports no value for %s', async (_name, passes) => {
    const { parsed } = await read(passes);
    expect(parsed).toMatchObject({
      khPer100g: undefined,
      khPerServing: undefined,
      sugarPer100g: undefined,
    });
    expect(parsed.warnings).toContain(
      'Kohlenhydrate pro 100 g konnten nicht sicher erkannt werden.'
    );
  });

  it('reads the center only of large images without a value', async () => {
    expect((await read({ full: '' })).passes).toBe(3);
    expect((await read({ full: '', size: 500 })).passes).toBe(2);
    expect((await read({ full: label('52 g') })).passes).toBe(2);
  });
});
