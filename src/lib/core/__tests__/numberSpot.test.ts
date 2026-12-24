import { describe, expect, it } from 'vitest';
import {
  cellsNear,
  combineReadings,
  estimateTextHeight,
  hasPoint,
} from '../ml/numberSpot.ts';
import type { Glyph } from '../ml/tableImage.ts';

const digit = (x: number, y = 0): Glyph => ({ x0: x, y0: y, x1: x + 10, y1: y + 20 });
const comma = (x: number, y = 0): Glyph => ({ x0: x, y0: y + 17, x1: x + 3, y1: y + 24 });
const number = (x: number, y: number) => [digit(x, y), digit(x + 12, y), comma(x + 24, y), digit(x + 29, y)];

describe('cellsNear', () => {
  const table = [...number(0, 0), ...number(100, 0), ...number(0, 40)];

  it('finds the whole number, whichever of its characters was tapped', () => {
    for (const x of [2, 14, 38]) {
      expect(cellsNear(table, { x, y: 10 }, 30, 20)[0]).toEqual(number(0, 0));
    }
  });

  it('forgives a finger beside the number and prefers the nearest row', () => {
    expect(cellsNear(table, { x: 55, y: 26 }, 30, 20)[0]).toEqual(number(0, 0));
    expect(cellsNear(table, { x: 20, y: 34 }, 30, 20)[0]).toEqual(number(0, 40));
  });

  it('finds nothing out of reach', () => {
    expect(cellsNear(table, { x: 20, y: 150 }, 30, 20)).toEqual([]);
  });
});

it('estimateTextHeight ignores commas and specks', () => {
  const speck = { x0: 5, y0: 30, x1: 6, y1: 31 };
  expect(estimateTextHeight([...number(0, 0), speck, speck], { x: 10, y: 10 }, 40)).toBe(20);
  expect(estimateTextHeight([], { x: 10, y: 10 }, 40)).toBeUndefined();
});

it('hasPoint sees a comma between digits only', () => {
  expect(hasPoint(number(0, 0), 20)).toBe(true);
  expect(hasPoint([digit(0), digit(12)], 20)).toBe(false);
  expect(hasPoint([digit(0), digit(12), comma(24)], 20)).toBe(false);
});

describe('combineReadings', () => {
  const seen = (value: number, hasUnit = false) => ({ value, hasUnit });
  it.each([
    ['both agree', seen(52.4), '52,4 g', 52.4],
    ['the text lost the point', seen(52.4), '524 g', 52.4],
    ['the text took the unit for a digit', seen(4.5), '459', 4.5],
    ['the digits include the unit', seen(6.49), '6,49', 6.4],
    ['two decimals with a unit', seen(0.49, true), '0,49 g', 0.49],
    ['the digits lost the point', seen(51), '5,1 g', 5.1],
    ['only the digits are legible', seen(12.5), '~', 12.5],
    ['only the text is legible', undefined, '12,5 g', 12.5],
    ['zero', seen(0), '0 g', 0],
  ])('%s', (_name, digits, line, expected) => {
    expect(combineReadings(digits, line, false)).toBe(expected);
  });

  it.each([
    ['the readings contradict each other', seen(9.3), '5,3 g', false],
    ['a number without unit or decimals, read once', undefined, '539', false],
    ['an unreadable number', undefined, '§', false],
    ['more than any label states', seen(524), '524 g', false],
    ['a single digit without unit', seen(4), '4', false],
    ['a point that neither reading has', undefined, '51 g', true],
  ])('leaves it open: %s', (_name, digits, line, pointSeen) => {
    expect(combineReadings(digits, line, pointSeen)).toBeNull();
  });

  it('takes "50,0 g" as 50 and a word for no number', () => {
    expect(combineReadings(seen(50), '50,0 g', true)).toBe(50);
    expect(combineReadings(undefined, 'Fett', false)).toBeUndefined();
  });
});
