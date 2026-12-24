import { readGramCells, type OcrCell } from './ocrNumbers.ts';
import type { Glyph } from './tableImage.ts';
import { median } from './tableLayout.ts';

/** Where the user tapped, in pixels of the photo. */
export interface NumberSpot {
  x: number;
  y: number;
  /** How far off the finger may be */
  reach: number;
  /** Clockwise tilt of the text in radians */
  angle: number;
}

type Point = Pick<NumberSpot, 'x' | 'y'>;

const heightOf = ({ y0, y1 }: Glyph): number => y1 - y0;
const centerY = ({ y0, y1 }: Glyph): number => (y0 + y1) / 2;

function distance({ x0, y0, x1, y1 }: Glyph, { x, y }: Point): number {
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
}

/** Height of the characters around the spot; undefined without any. */
export function estimateTextHeight(
  glyphs: Glyph[],
  spot: Point,
  reach: number
): number | undefined {
  const heights = glyphs.filter((glyph) => distance(glyph, spot) <= reach).map(heightOf);
  // Commas, dots and specks are less than half as high
  const tallest = heights.sort((a, b) => b - a)[Math.floor(heights.length * 0.2)];
  return tallest && median(heights.filter((height) => height > tallest * 0.5));
}

/** The words and numbers within reach of the spot, nearest first. */
export function cellsNear(
  glyphs: Glyph[],
  spot: Point,
  reach: number,
  textHeight: number
): Glyph[][] {
  const isTall = (glyph: Glyph) => heightOf(glyph) >= textHeight * 0.45;
  const seeds = glyphs
    .filter((glyph) => isTall(glyph) && distance(glyph, spot) <= reach)
    .sort((a, b) => distance(a, spot) - distance(b, spot));
  const used = new Set<Glyph>();
  return seeds.flatMap((seed) => {
    if (used.has(seed)) return [];
    const cell = [seed];
    used.add(seed);
    // Grows in both directions along the line until the gap is wider than one between characters
    for (let grown = true; grown; ) {
      grown = false;
      const x0 = Math.min(...cell.map((glyph) => glyph.x0));
      const x1 = Math.max(...cell.map((glyph) => glyph.x1));
      const tall = cell.filter(isTall);
      for (const glyph of glyphs) {
        const gap = Math.max(x0 - glyph.x1, glyph.x0 - x1);
        if (used.has(glyph) || gap > textHeight * 0.75) continue;
        const neighbor = tall.reduce((a, b) =>
          Math.abs(a.x0 - glyph.x0) < Math.abs(b.x0 - glyph.x0) ? a : b
        );
        // Commas hang below the center line
        const offset = Math.abs(centerY(glyph) - centerY(neighbor));
        if (offset > textHeight * (isTall(glyph) ? 0.5 : 0.75)) continue;
        cell.push(glyph);
        used.add(glyph);
        grown = true;
        break;
      }
    }
    return [cell.sort((a, b) => a.x0 - b.x0)];
  });
}

/** Whether something as small as a comma stands on the line between two characters. */
export function hasPoint(cell: Glyph[], textHeight: number): boolean {
  const tall = cell.filter((glyph) => heightOf(glyph) >= textHeight * 0.6);
  const bottom = median(tall.map(({ y1 }) => y1));
  return cell.some(
    (glyph) =>
      heightOf(glyph) < textHeight * 0.5 &&
      heightOf(glyph) > textHeight * 0.08 &&
      glyph.y1 > bottom - textHeight * 0.2 &&
      tall.some(({ x0 }) => x0 < glyph.x0) &&
      tall.some(({ x1 }) => x1 > glyph.x1)
  );
}

export interface DigitReading {
  value: number;
  /** The unit was told apart from the digits */
  hasUnit: boolean;
}

/**
 * Settles two readings of a number: `digits` knows from the shapes where the decimal point is,
 * `line` is the same place read as text, which often drops the point or takes the unit for a digit.
 * `null`: there is a number, but it is damaged or the readings disagree; `undefined`: no number.
 */
export function combineReadings(
  digits: DigitReading | undefined,
  line: string,
  pointSeen: boolean
): number | null | undefined {
  const [text] = readGramCells(line);
  const settled = settle(digits, text, line);
  if (settled === null || settled === undefined || settled % 1 !== 0) return settled;
  // "52,4 g" as "524 g": hardly any label states 100 g or more, so the point was lost
  if (settled >= 100) return null;
  // A single digit without its unit is mostly a piece of a number
  if (settled < 10 && !digits?.hasUnit && !readGramCells(line)[0]?.certain) return null;
  return pointSeen && !/[.,]\s*[0oO]/.test(line) ? null : settled;
}

function settle(
  digits: DigitReading | undefined,
  text: OcrCell | undefined,
  line: string
): number | null | undefined {
  if (digits === undefined) {
    // A word is no number; anything else at the spot is one that cannot be read
    if (text === undefined) return /\p{L}{2}/u.test(line) ? undefined : null;
    // Without unit or decimals the end may be a misread unit ("5,3 g" as "539")
    return text?.certain ? text.value : null;
  }
  // Labels give one decimal, so a second one is the unit ("6,4 g" as "6,49")
  const value = digits.hasUnit
    ? digits.value
    : Number(String(digits.value).replace(/(\.\d)[89]$/, '$1'));
  if (!text) return value;
  const plain = (number: number) => String(number).replace('.', '');
  const withoutUnit = (number: number) => plain(number).replace(/[89]$/, '');
  if (text.value % 1 !== 0 && value % 1 === 0) {
    // A faint decimal point may escape the shapes, but it is never made up
    return [plain(value), withoutUnit(value)].includes(plain(text.value)) ? text.value : null;
  }
  return [plain(text.value), withoutUnit(text.value)].includes(plain(value)) ? value : null;
}
