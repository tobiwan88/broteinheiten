import { describe, expect, it } from 'vitest';
import { readRunningText } from '../ml/runningText.ts';

const SENTENCE =
  'Пищевая ценность на 100 г продукта: белки – 5,4 г, жиры – 25,5 г, углеводы – 36,6 г. Энергетическая ценность 397,5 ккал';

describe('readRunningText', () => {
  it('takes the carbohydrates that close the energy balance', () => {
    expect(readRunningText([SENTENCE])).toEqual({ khPer100g: 36.6, kcalPer100g: 397.5, isLiquid: false });
  });

  it('knows drinks by their basis', () => {
    expect(readRunningText(['на 100 мл: углеводы 10,5 г, 42 ккал'])?.isLiquid).toBe(true);
  });

  it.each([
    ['the energy does not add up', SENTENCE.replace('36,6', '86,6')],
    ['no basis', SENTENCE.replace('на 100 г продукта', '')],
    ['two bases', `${SENTENCE} приготовленный на 100 мл`],
    ['fat is named but unreadable', 'на 100 г: жиры ?, углеводы 50 г, 200 ккал'],
    [
      'two portions both add up',
      `${SENTENCE}; в порции: белки 1,6 г, жиры 7,7 г, углеводы 11 г, 119,7 ккал`,
    ],
  ])('gives nothing when %s', (_, text) => {
    expect(readRunningText([text])).toBeUndefined();
  });

  it('gives nothing when two readings of the photo disagree', () => {
    const other = SENTENCE.replace('36,6', '38,6').replace('397,5', '405,5');
    expect(readRunningText([SENTENCE, other])).toBeUndefined();
  });
});
