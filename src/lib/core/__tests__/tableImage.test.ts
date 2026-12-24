import { describe, expect, it } from 'vitest';
import {
  cleanTable,
  findGlyphs,
  straighten,
  type Glyph,
  type GrayImage,
} from '../ml/tableImage.ts';
import { cutRow, parseCell, readCell } from '../ml/tableNumbers.ts';

function draw(
  width: number,
  height: number,
  paper: number,
  boxes: [number, number, number, number][],
  ink: number
): GrayImage {
  const data = new Uint8Array(width * height).fill(paper);
  for (const [x0, y0, x1, y1] of boxes) {
    for (let y = y0; y < y1; y++) data.fill(ink, y * width + x0, y * width + x1);
  }
  return { data, width, height };
}

describe('cleanTable', () => {
  const strokes: [number, number, number, number][] = [
    [20, 20, 24, 40],
    [40, 20, 44, 40],
    [60, 20, 64, 40],
  ];
  it.each([
    ['dark on light', 220, 30],
    ['light on dark', 40, 230],
    ['faint', 150, 110],
  ])('turns %s text into black on white', (_name, paper, ink) => {
    const { text } = cleanTable(draw(100, 60, paper, strokes, ink), 20);
    expect(findGlyphs(text, 20)).toHaveLength(3);
    expect(text.data[30 * 100 + 22]).toBeLessThan(60);
    expect(text.data[30 * 100 + 32]).toBeGreaterThan(200);
  });

  it('erases table rules', () => {
    const { text } = cleanTable(draw(100, 60, 220, [...strokes, [0, 50, 100, 52]], 30), 20);
    expect(findGlyphs(text, 20)).toHaveLength(3);
  });
});

it('straighten levels a tilted line', () => {
  const tilted = draw(80, 40, 255, [], 0);
  for (let x = 0; x < 80; x++) tilted.data[Math.round(20 + (x - 40) * 0.1) * 80 + x] = 0;
  const { data } = straighten(tilted, () => 0.1);
  const rowOf = (x: number) =>
    Array.from({ length: 40 }, (_, y) => data[y * 80 + x] ?? 255).reduce(
      (best, value, y, all) => (value < (all[best] ?? 255) ? y : best),
      0
    );
  expect(Math.abs(rowOf(8) - rowOf(72))).toBeLessThanOrEqual(1);
});

describe('number cells', () => {
  const digit = (x: number): Glyph => ({ x0: x, y0: 0, x1: x + 10, y1: 20 });
  const comma = (x: number): Glyph => ({ x0: x, y0: 17, x1: x + 3, y1: 24 });
  const unit = (x: number): Glyph => ({ x0: x, y0: 5, x1: x + 10, y1: 26 });

  it('tells digits, decimal point and unit apart by their shape', () => {
    const cell = parseCell([digit(0), digit(12), comma(24), digit(29), unit(46)], 20);
    expect(cell).toMatchObject({ digits: [2, 1], hasUnit: true });
    if (!cell) return;
    expect(readCell(cell, '469')).toBe(46.9);
    expect(readCell(cell, '46,9')).toBe(46.9);
    expect(readCell(cell, '4699')).toBeUndefined();
  });

  it('rejects touching digits and a unit standing alone', () => {
    expect(parseCell([{ x0: 0, y0: 0, x1: 22, y1: 20 }, digit(24)], 20)).toBeUndefined();
    const single = parseCell([unit(0)], 20);
    expect(single && readCell(single, '9')).toBeUndefined();
  });

  it('splits a row into cells at the gaps and skips other rows', () => {
    const below = { ...digit(0), y0: 40, y1: 60 };
    const cells = cutRow([digit(0), digit(12), digit(80), below], { x: 0, y: 10 }, 20, 0);
    expect(cells.map((cell) => cell.length)).toEqual([2, 1]);
  });
});
