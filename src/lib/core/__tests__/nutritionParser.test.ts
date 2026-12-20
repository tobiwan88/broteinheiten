import { describe, expect, it } from 'vitest';
import { parseNutritionText } from '../ml/nutritionParser.ts';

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

  it('parses English nutrition facts tables', () => {
    const raw = `
      Nutrition Facts
      Serving size 40g
      Energy 180 kcal
      Total Carbohydrate 27.5 g
      of which sugars 9.3 g
      Dietary Fiber 4.0 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(27.5);
    expect(result.sugarPer100g).toBe(9.3);
    expect(result.fiberPer100g).toBe(4);
    expect(result.kcalPer100g).toBe(180);
    expect(result.servingGrams).toBe(40);
    expect(result.khPerServing).toBe(11);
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

  it('warns plausibly when sugar exceeds carbs (davon Zucker > Kohlenhydrate)', () => {
    const raw = `
      Kohlenhydrate 12,0 g
      davon Zucker 30,0 g
    `;
    const result = parseNutritionText(raw);
    expect(result.khPer100g).toBe(12);
    expect(result.sugarPer100g).toBe(30);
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
});
