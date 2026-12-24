import type { Glyph } from './tableImage.ts';
import { median } from './tableLayout.ts';

/** A number cut out of a table row, without its unit. */
export interface NumberCell {
  glyphs: Glyph[];
  /** Digits before and after the decimal point as seen in the glyphs, e.g. [2, 1] for "46,9" */
  digits: [whole: number, decimals: number];
  hasUnit: boolean;
  /** Height of its digits */
  height: number;
  x0: number;
  x1: number;
}

const heightOf = ({ y0, y1 }: Glyph): number => y1 - y0;
const centerX = ({ x0, x1 }: Glyph): number => (x0 + x1) / 2;
const centerY = ({ y0, y1 }: Glyph): number => (y0 + y1) / 2;

/** Glyphs of one table row right of `start`, following its curve; gaps split it into cells. */
export function cutRow(
  glyphs: Glyph[],
  start: { x: number; y: number },
  textHeight: number,
  slope: number
): Glyph[][] {
  const candidates = glyphs
    .filter((glyph) => glyph.x0 >= start.x && heightOf(glyph) <= textHeight * 1.5)
    .sort((a, b) => a.x0 - b.x0);
  const cells: Glyph[][] = [];
  let { x, y } = start;
  let lastRight = -Infinity;
  for (const glyph of candidates) {
    const expected = y + slope * (centerX(glyph) - x);
    const isTall = heightOf(glyph) >= textHeight * 0.45;
    // Commas hang below the center line
    const offset = centerY(glyph) - expected;
    if (isTall ? Math.abs(offset) > textHeight * 0.5 : Math.abs(offset) > textHeight * 0.75)
      continue;
    if (glyph.x0 - lastRight > textHeight * 0.75) cells.push([]);
    cells.at(-1)?.push(glyph);
    lastRight = Math.max(lastRight, glyph.x1);
    if (isTall) {
      y = (expected + centerY(glyph)) / 2;
      x = centerX(glyph);
    }
  }
  return cells;
}

/**
 * Splits the glyphs of a cell into digits, decimal point and unit by their shape: a point is small
 * and sits on the baseline, "g" starts lower than a digit and hangs below the baseline.
 * Undefined when it is no plain number ("<0,5 g", "3 %", text) or its characters touch.
 */
export function parseCell(cell: Glyph[], textHeight: number): NumberCell | undefined {
  const tall = cell.filter((glyph) => heightOf(glyph) >= textHeight * 0.45);
  const first = tall[0];
  if (!first || tall.length > 6) return undefined;
  // The unit is never first, so digits set the scale
  const height = median(tall.slice(0, Math.max(1, tall.length - 1)).map(heightOf));
  let body = cell.filter((glyph) => heightOf(glyph) > height * 0.08);

  let hasUnit = false;
  const last = tall.at(-1);
  const before = tall.at(-2);
  if (last && before) {
    const drop = last.y1 - before.y1;
    const top = last.y0 - before.y0;
    if (drop > height * 0.1 && top > height * 0.12) {
      hasUnit = true;
      body = body.filter((glyph) => glyph.x0 < last.x0 - height * 0.05 && glyph !== last);
    }
  }

  const digits: Glyph[] = [];
  let points = 0;
  let decimals = 0;
  for (const glyph of body) {
    const reference = digits.at(-1) ?? first;
    const size = heightOf(glyph);
    if (size >= height * 0.8 && size <= height * 1.25) {
      const width = glyph.x1 - glyph.x0;
      // Two digits that touch, or a slash or other sign
      if (width > height * 0.95) return undefined;
      digits.push(glyph);
      if (points > 0) decimals++;
    } else if (size <= height * 0.45 && glyph.y1 > reference.y1 - height * 0.25) {
      if (digits.length === 0) return undefined;
      points++;
    } else if (size <= height * 0.25) {
      // Speck
    } else return undefined;
  }
  if (digits.length === 0 || digits.length > 4 || points > 1 || (points === 1 && decimals === 0)) {
    return undefined;
  }
  return {
    glyphs: body,
    digits: [digits.length - decimals, decimals],
    hasUnit,
    height,
    x0: first.x0,
    x1: Math.max(...cell.map(({ x1 }) => x1)),
  };
}

/** Value of the recognized digits, provided their number matches the glyphs. */
export function readCell(cell: NumberCell, recognized: string): number | undefined {
  const digits = recognized.replace(/[^\d]/g, '');
  const [whole, decimals] = cell.digits;
  if (digits.length !== whole + decimals) return undefined;
  if (whole > 1 && digits.startsWith('0')) return undefined;
  // A unit set apart from its number
  if (digits === '9') return undefined;
  return Number(`${digits.slice(0, whole)}.${digits.slice(whole) || '0'}`);
}
