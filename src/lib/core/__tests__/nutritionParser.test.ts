import { describe, expect, it } from 'vitest';
import type { BlsEntry } from '../../types/index.ts';
import { parseIngredientsSection, parseNutritionText } from '../ml/nutritionParser.ts';
import { matchFoodsInOcrText } from '../ml/ocrTextMatcher.ts';

describe('parseNutritionText', () => {
  it('parses a standard German nutrition table with serving column', () => {
    const raw = `
      Nährwertinformationen    pro 100 g   pro Portion (30 g)
      Energie                  1650 kJ / 394 kcal   118 kcal
      Fett                     12,5 g      3,8 g
      Kohlenhydrate            58,4 g      17,5 g
      davon Zucker             24,1 g      7,2 g
      Ballaststoffe            6,2 g       1,9 g
      Eiweiß                   9,0 g       2,7 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(58.4);
    expect(result.sugarPer100g).toBe(24.1);
    expect(result.fiberPer100g).toBe(6.2);
    expect(result.kcalPer100g).toBe(394);
    expect(result.servingGrams).toBe(30);
    expect(result.khPerServing).toBe(17.5);
    expect(result.warnings).toHaveLength(0);
    expect(result.isLiquid).toBeUndefined();
    expect(result.detectedLines.length).toBeGreaterThanOrEqual(3);
  });

  it('handles OCR errors (O/0, l/1, comma/dot, q/g)', () => {
    const raw = `
      K0hlenhydrate 1O,5 q
      davon Zucker l,2q
      Ballaststoffe O,8 g
      Portion: 4O g
      Energie 2lO kcal
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(10.5);
    expect(result.sugarPer100g).toBe(1.2);
    expect(result.fiberPer100g).toBe(0.8);
    expect(result.servingGrams).toBe(40);
    expect(result.khPerServing).toBe(4.2);
    expect(result.kcalPer100g).toBe(210);
  });

  it('converts English per-serving nutrition facts to 100 g', () => {
    const raw = `
      Nutrition Facts
      Serving size 40g
      Energy 180 kcal
      Total Carbohydrate 27.5 g
      of which sugars 9.3 g
      Dietary Fiber 4.0 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(68.8);
    expect(result.sugarPer100g).toBe(23.3);
    expect(result.fiberPer100g).toBe(10);
    expect(result.kcalPer100g).toBe(450);
    expect(result.servingGrams).toBe(40);
    expect(result.servingUnit).toBe('g');
    expect(result.khPerServing).toBe(27.5);
  });

  it('supports abbreviated KH label and split OCR lines', () => {
    const raw = `
      KH
      46,0 g
      davon Zucker
      12,5 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(46);
    expect(result.sugarPer100g).toBe(12.5);
  });

  it('computes kcal from kJ when kcal is missing', () => {
    const raw = `
      Brennwert 837 kJ
      Kohlenhydrate 32,0 g
    `;
    const result = parseNutritionText(raw);
    expect(result.kcalPer100g).toBe(200);
    expect(result.khPer100g).toBe(32);
  });

  it('emits warnings for liquids, implausible sugar > carbs, and missing carbs', () => {
    const liquid = parseNutritionText(`
      Nährwerte pro 100 ml
      Kohlenhydrate 9,5 g
      davon Zucker 12,0 g
    `);
    expect(liquid.isLiquid).toBe(true);
    expect(liquid.warnings.some((w) => w.includes('100 ml'))).toBe(true);
    expect(liquid.warnings.some((w) => w.includes('Zuckerwert'))).toBe(true);

    const empty = parseNutritionText('Zutaten: Wasser, Salz, Pfeffer');
    expect(empty.khPer100g).toBeUndefined();
    expect(empty.warnings.some((w) => w.includes('nicht sicher erkannt'))).toBe(true);
  });

  it('parses Russian Cyrillic Sefir nutrition label with sugar, fiber and kcal', () => {
    const raw = `
      Пищевая ценность на 100 г продукта:
      Энергетическая ценность: 1340 кДж / 320 ккал
      Белки: 0,8 г
      Жиры: 0,0 г
      Углеводы: 79,0 г
      в том числе сахара: 68,5 г
      Пищевые волокна: 1,2 г
      Порция (50 г)
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(79);
    expect(result.sugarPer100g).toBe(68.5);
    expect(result.fiberPer100g).toBe(1.2);
    expect(result.kcalPer100g).toBe(320);
    expect(result.servingGrams).toBe(50);
    expect(result.khPerServing).toBe(39.5);
    expect(result.warnings).toHaveLength(0);
  });

  it('reads a Cyrillic г misread as a Latin r, but only on Russian tables', () => {
    const result = parseNutritionText(
      'Показатель на 100 г\n1344 кДж / 321 ккал\nБелки 0,8 г\nУглеводы 79,0r\nв т.Ч. сахара 68,0r'
    );
    expect(result.khPer100g).toBe(79);
    expect(result.sugarPer100g).toBe(68);
    expect(parseNutritionText('pro 100 g\nKohlenhydrate 79,0r').khPer100g).toBeUndefined();
  });

  it('parses Russian Cyrillic Pelmeni label with inline углеводов, serving and клетчатка', () => {
    const raw = `
      Пельмени классические
      Средние значения в 100 г: углеводов 28,4 г, в т.ч. сахара 1,5 г
      клетчатка 2,0 г
      на порцию 200 г
      Энергетическая ценность 1046 кДж
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(28.4);
    expect(result.sugarPer100g).toBe(1.5);
    expect(result.fiberPer100g).toBe(2);
    expect(result.kcalPer100g).toBe(250);
    expect(result.servingGrams).toBe(200);
    expect(result.khPerServing).toBe(56.8);
    expect(result.warnings).toHaveLength(0);
  });

  it('warns on Russian 100 мл liquid nutrition labels', () => {
    const raw = `
      Пищевая ценность на 100 мл
      Углеводы 10,6 г
      сахар 10,2 г
      45 ккал
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(10.6);
    expect(result.sugarPer100g).toBe(10.2);
    expect(result.kcalPer100g).toBe(45);
    expect(result.isLiquid).toBe(true);
    expect(result.warnings.some((w) => w.includes('100 ml'))).toBe(true);
  });

  it('handles noisy skewed OCR text (64,2q, 12.8 g, pro Portion 30 g)', () => {
    const raw = `
      Kohlenhydrate 64,2q
      davon Zucker 12.8 g
      pro Portion 30 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(64.2);
    expect(result.sugarPer100g).toBe(12.8);
    expect(result.servingGrams).toBe(30);
    // 30 g × 64,2 g/100 g = 19,26 g → 19,3 g
    expect(result.khPerServing).toBe(19.3);
    expect(result.warnings).toHaveLength(0);
  });

  it('reports no carbs when sugar exceeds them (davon Zucker > Kohlenhydrate)', () => {
    const raw = `
      Kohlenhydrate 12,0 g
      davon Zucker 30,0 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBeUndefined();
    expect(result.sugarPer100g).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings.some((w) => w.includes('Zuckerwert'))).toBe(true);
  });

  it('detects 100 ml drinks as liquid (isLiquid)', () => {
    const raw = `
      Nährwerte pro 100 ml
      Kohlenhydrate 10,6 g
      davon Zucker 10,6 g
    `;
    const result = parseNutritionText(raw);
    expect(result.isLiquid).toBe(true);
    expect(result.khPer100g).toBe(10.6);
    expect(result.warnings.some((w) => w.includes('100 ml'))).toBe(true);
  });

  it('returns no carbs for a pure ingredients list without a nutrition table', () => {
    const result = parseNutritionText('Zutaten: Weizenmehl, Wasser, Hefe, Salz');
    expect(result.khPer100g).toBeUndefined();
    expect(result.sugarPer100g).toBeUndefined();
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings.some((w) => w.includes('nicht sicher erkannt'))).toBe(true);
  });

  it('never turns pure OCR letters (O, l, I, |) into phantom 0 or 1 values', () => {
    const tucLike = parseNutritionText(`
      Nährwertangaben pro 100 g
      Energie Ol kcal
      Portion O g
      Kohlenhydrate Og
      davon Zucker l g
    `);
    expect(tucLike.khPer100g).toBeUndefined();
    expect(tucLike.sugarPer100g).toBeUndefined();
    expect(tucLike.kcalPer100g).toBeUndefined();
    expect(tucLike.servingGrams).toBeUndefined();
    expect(tucLike.warnings.some((w) => w.includes('nicht sicher erkannt'))).toBe(true);

    const kokosLike = parseNutritionText(`
      pro / pour / na 100ml
      Kohlenhydrate / Glucides / Ogljikovi hidrati |
      I
    `);
    expect(kokosLike.khPer100g).toBeUndefined();
    expect(kokosLike.isLiquid).toBe(true);
    expect(kokosLike.warnings.some((w) => w.includes('nicht sicher erkannt'))).toBe(true);
  });

  it('rejects ambiguous multi-column lines with garbage text before the first number', () => {
    const mandelnLike = parseNutritionText(`
      Nährwerte
      /100g | /Portion 30g RI
      Fett 53,3 g 16,0 g 23%
      Kohlenhydrate q ‘he 1,49 1%
      davon Zucker 4 ke 4
    `);
    expect(mandelnLike.khPer100g).toBeUndefined();
    expect(mandelnLike.warnings.some((w) => w.includes('nicht sicher erkannt'))).toBe(true);

    // Multi-column line where misread 100g token ("Og") precedes Portion column ("5g")
    const skippedZeroCol = parseNutritionText(`
      pour 100 ml | par portion de 200ml %AR
      Glucides Og 5g 2%
    `);
    expect(skippedZeroCol.khPer100g).toBeUndefined();
    expect(skippedZeroCol.isLiquid).toBe(true);

    // Clean punctuation noise "=)" and unit marker "(g)" on multi-column tables still parse
    const nutellaLike = parseNutritionText(`
      Nährwerte je 100g Portion
      Kohlenhydrate =) 57,5 86 3
    `);
    expect(nutellaLike.khPer100g).toBe(57.5);

    const unitMarkerTable = parseNutritionText(`
      Nährwerte pro 100g je Stück %
      Kohlenhydrate (g) 64,0 8,8 3 2
    `);
    expect(unitMarkerTable.khPer100g).toBe(64);
  });

  it('parses multilingual EU carb labels and strips synonym chains cleanly', () => {
    const euTable = parseNutritionText(`
      Voedingswaarde / Valeurs nutritionnelles moyennes
      pro 100g | pro 20g %RI
      Koolhydraten / Glucides 32,0 g 6,4 g 2%
    `);
    expect(euTable.khPer100g).toBe(32);

    const longChain = parseNutritionText(`
      pro / pour / na 100 ml
      Kohlenhydrate / Glucides / Ogljikovi hidrati / Carboidrati / Hidratos de carbono / Węglowodany: 2,7 g
    `);
    expect(longChain.khPer100g).toBe(2.7);
    expect(longChain.isLiquid).toBe(true);

    const plAscii = parseNutritionText(`
      Weglowodany 41,5 g
    `);
    expect(plAscii.khPer100g).toBe(41.5);
  });

  it('detects 100 ml liquids even with OCR typos (100 mI, 100m1, 100 m|)', () => {
    for (const header of ['pro 100 mI', 'pro 100m1', 'pro 100 m|']) {
      const result = parseNutritionText(`
        Nährwerte ${header}
        Kohlenhydrate 8,5 g
      `);
      expect(result.isLiquid).toBe(true);
      expect(result.khPer100g).toBe(8.5);
    }
  });

  it('rejects physically impossible carbs vs kcal and implausible high-carb drinks', () => {
    const lostDecimalDrink = parseNutritionText(`
      Nährwerte pro 100 ml
      Energie 168 kJ / 40 kcal
      Kohlenhydrate 31g 6,29 2%
    `);
    expect(lostDecimalDrink.khPer100g).toBeUndefined();
    expect(lostDecimalDrink.khPerServing).toBeUndefined();
    expect(lostDecimalDrink.warnings.some((w) => w.includes('Kalorienangabe'))).toBe(true);

    const lostDecimalSolid = parseNutritionText(`
      Energie 974 kJ / 229 kcal
      Kohlenhydrate 95,08
    `);
    expect(lostDecimalSolid.khPer100g).toBeUndefined();
    expect(lostDecimalSolid.warnings.some((w) => w.includes('Kalorienangabe'))).toBe(true);

    const highCarbDrinkNoKcal = parseNutritionText(`
      Nährwerte pro 100 ml
      Kohlenhydrate 32,0 g
    `);
    expect(highCarbDrinkNoKcal.isLiquid).toBe(true);
    expect(highCarbDrinkNoKcal.khPer100g).toBeUndefined();
    expect(highCarbDrinkNoKcal.warnings.some((w) => w.includes('Kalorienangabe'))).toBe(true);

    // Valid high-carb liquid syrup with matching kcal passes cross-check
    const syrup = parseNutritionText(`
      Nährwerte pro 100 ml
      Energie 1486 kJ / 355 kcal
      Kohlenhydrate 87,0 g
    `);
    expect(syrup.khPer100g).toBe(87);
    expect(syrup.kcalPer100g).toBe(355);
  });

  it('ignores RI footnote kcal and malformed lowercase i in kcal tokens', () => {
    const ferreroLike = parseNutritionText(`
      Nährwerte pro 100g je Stück
      Kohlenhydrate (g) 60,7 13,4 5
      *Referenzmenge für einen durchschnittlichen Erwachsenen (8 400 kJ/2 000 kcal)
    `);
    expect(ferreroLike.khPer100g).toBe(60.7);
    expect(ferreroLike.kcalPer100g).toBeUndefined();

    const truncatedKcal = parseNutritionText(`
      Energie 1260 k3/30ikcal
      Kohlenhydrate 48,0g
    `);
    expect(truncatedKcal.khPer100g).toBe(48);
    expect(truncatedKcal.kcalPer100g).toBeUndefined();
  });

  it('parses columns strictly left-to-right without skipping mangled column-1 tokens', () => {
    // Keeps column 1 ("60 9" / "10,69]") instead of jumping to column 2 ("30 g" / "27g")
    const spaceNine = parseNutritionText(`
      Nährwertinformation /100g /50g
      Energie 489 kcal
      Kohlenhydrate 60 9 30 g (12%)
    `);
    expect(spaceNine.khPer100g).toBe(60);
    expect(spaceNine.khPerServing).toBe(30);

    const bracketDecimal = parseNutritionText(`
      Nährwertangaben je: 100ml | 250ml
      Brennwert 42 kcal
      Kohlenhydrate: 10,69] 27g (10%)
      davon Zucker: 10,69. 279 (29%)
    `);
    expect(bracketDecimal.khPer100g).toBe(10.6);
    expect(bracketDecimal.khPerServing).toBe(27);

    // Aborts on >100, leading-letter-glued, or leading-zero multi-digit integer tokens
    const mangledCases = [
      'Kohlenhydrate 7209 76a 8%',
      'Kohlenhydrate | 949 | 039 | 03%',
      'Kohlenhydrate | W575 | 86 1-',
      'KOHLENHYDRATE 099) 449 I | N',
    ];
    for (const line of mangledCases) {
      const res = parseNutritionText(`Nährwerte pro 100g\n${line}`);
      expect(res.khPer100g).toBeUndefined();
    }
  });

  it('does not trigger on bare KH inside garbage text, and rejects bare single-digit integers', () => {
    const bareKhNoise = parseNutritionText('| Whssiote/ Fives alimentaires? | 9 KH EP"');
    expect(bareKhNoise.khPer100g).toBeUndefined();

    const khWithColon = parseNutritionText('KH: 42,5 g');
    expect(khWithColon.khPer100g).toBe(42.5);

    const truncated1 = parseNutritionText(`
      Energie 9
      Kohlenhydrate 3
      davon Zucker 1
    `);
    expect(truncated1.khPer100g).toBeUndefined();

    const truncated2 = parseNutritionText('Weglowodany/Ugljeni hidrati 4');
    expect(truncated2.khPer100g).toBeUndefined();
  });
});

describe('parseIngredientsSection', () => {
  it('parses German ingredients lists, stops at allergen traces, and never invents carbs', () => {
    const raw =
      'Zutaten: Weizenmehl, Zucker, Palmfett, Haselnüsse (13%). Kann Spuren von Milch enthalten.';
    const parsed = parseNutritionText(raw);
    expect(parsed.khPer100g).toBeUndefined();
    expect(parsed.ingredients).toBeDefined();
    expect(parsed.ingredients?.items).toEqual([
      'Weizenmehl',
      'Zucker',
      'Palmfett',
      'Haselnüsse (13%)',
    ]);
    expect(parsed.ingredients?.carbDrivers).toEqual(['Weizenmehl', 'Zucker']);
    expect(parsed.ingredients?.lowCarbHints).toEqual([]);
    expect(parsed.ingredients?.items.some((item) => /spuren/i.test(item))).toBe(false);
  });

  it('parses Russian ingredients lists and stops before allergen / nutrition lines', () => {
    const raw = `
      Состав: мука пшеничная, сахар, масло сливочное, соль, крахмал.
      Может содержать следы молока.
      Пищевая ценность на 100 г: Белки 7 г
    `;
    const result = parseIngredientsSection(raw);
    expect(result).toBeDefined();
    expect(result?.items).toEqual([
      'мука пшеничная',
      'сахар',
      'масло сливочное',
      'соль',
      'крахмал',
    ]);
    expect(result?.carbDrivers).toEqual(['Weizenmehl', 'Zucker', 'Stärke']);
  });

  it('detects sugar-free / sweetener hints without flagging negated sugar as a carb driver', () => {
    const raw =
      'Zutaten: Wasser, Süßungsmittel (Erythrit, Stevia), ohne Zuckerzusatz. Trocken lagern.';
    const result = parseIngredientsSection(raw);
    expect(result).toBeDefined();
    expect(result?.items).toEqual([
      'Wasser',
      'Süßungsmittel (Erythrit, Stevia)',
      'ohne Zuckerzusatz',
    ]);
    expect(result?.carbDrivers).toEqual([]);
    expect(result?.lowCarbHints).toEqual(['ohne Zuckerzusatz', 'Süßungsmittel', 'Erythrit']);
  });

  it('handles missing colon before comma-separated ingredients and caps at 20 items', () => {
    const list = parseIngredientsSection('Zutaten Haferflocken, Honig, Salz');
    expect(list?.items).toEqual(['Haferflocken', 'Honig', 'Salz']);
    expect(list?.carbDrivers).toEqual(['Hafer', 'Honig']);

    const manyItems = Array.from({ length: 25 }, (_, idx) => `Zutat${idx + 1}`).join(', ');
    expect(parseIngredientsSection(`Ingredients: ${manyItems}`)?.items).toHaveLength(20);
  });
});

describe('matchFoodsInOcrText', () => {
  const mockBls: BlsEntry[] = [
    {
      code: 'F104',
      nameDe: 'Pomelo roh',
      category: 'obst',
      khPer100g: 7.4,
      sugarPer100g: 6.8,
    },
    {
      code: 'F201',
      nameDe: 'Apfel roh',
      category: 'obst',
      khPer100g: 11.4,
    },
  ];

  it('matches Pomelo from BLS 4.0 ahead of packaging boilerplate', () => {
    const hits = matchFoodsInOcrText('Pomelo\nHerkunft: China\nKlasse I', mockBls);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.nameDe).toBe('Pomelo roh');
  });

  it('matches curated catalog foods like Laugenbrezel', () => {
    const hits = matchFoodsInOcrText('Laugenbrezel\nBäckerei Müller', mockBls);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.nameDe).toBe('Laugenbrezel');
  });

  it('returns no matches for pure packaging boilerplate', () => {
    const hits = matchFoodsInOcrText(
      'Nährwerte pro 100g\nMindestens haltbar bis 12.2026',
      mockBls
    );
    expect(hits).toEqual([]);
  });
});
