import type { PhotoRegion } from '../../types/index.ts';

/** A recognized word with its box in pixels of the recognized image. */
export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Text line it was recognized in */
  line: number;
}

const centerX = (word: OcrWord): number => (word.x0 + word.x1) / 2;
const centerY = (word: OcrWord): number => (word.y0 + word.y1) / 2;
const height = (word: OcrWord): number => word.y1 - word.y0;

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}

/**
 * How the slope of the lines changes across the image, for labels on cans and jars:
 * slope(x, y) = base + acrossX * x + acrossY * y.
 */
export interface Bend {
  base: number;
  acrossX: number;
  acrossY: number;
}

/** Fits the bend to all lines, ignoring those that do not follow the others. */
export function estimateBend(words: OcrWord[]): Bend | undefined {
  let pieces = linePieces(words);
  if (pieces.length < 6) return undefined;
  const xs = pieces.map(({ x }) => x);
  const ys = pieces.map(({ y }) => y);
  const scale = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const x0 = median(xs);
  const y0 = median(ys);
  const middle = estimateSlope(words);
  pieces = pieces.filter(({ slope }) => Math.abs(slope - middle) < 0.25);
  let fit = [middle, 0, 0];
  for (let round = 0; round < 3; round++) {
    const matrix = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (const { x, y, slope, weight } of pieces) {
      const terms = [1, (x - x0) / scale, (y - y0) / scale];
      const error = Math.abs(slope - terms.reduce((sum, term, i) => sum + term * (fit[i] ?? 0), 0));
      const trust = weight / (1 + (error / 0.02) ** 2);
      matrix.forEach((line, i) => {
        terms.forEach((term, j) => (line[j] = (line[j] ?? 0) + trust * (terms[i] ?? 0) * term));
        line[3] = (line[3] ?? 0) + trust * (terms[i] ?? 0) * slope;
      });
    }
    // Without lines on both sides, the bend stays close to none
    const total = matrix[0]?.[0] ?? 0;
    matrix.forEach((line, i) => (line[i] = (line[i] ?? 0) + (i === 0 ? 1e-6 : 0.01 * total)));
    fit = solve(matrix);
  }
  const [base = 0, acrossX = 0, acrossY = 0] = fit;
  return {
    base: base - (acrossX * x0 + acrossY * y0) / scale,
    acrossX: acrossX / scale,
    acrossY: acrossY / scale,
  };
}

/** Gaussian elimination for a small, well-conditioned system. */
function solve(matrix: number[][]): number[] {
  const size = matrix.length;
  for (let i = 0; i < size; i++) {
    const pivot = matrix[i] ?? [];
    for (let k = 0; k < size; k++) {
      const line = matrix[k] ?? [];
      if (k === i) continue;
      const factor = (line[i] ?? 0) / (pivot[i] || 1);
      for (let j = i; j <= size; j++) line[j] = (line[j] ?? 0) - factor * (pivot[j] ?? 0);
    }
  }
  return matrix.map((line, i) => (line[size] ?? 0) / (line[i] || 1));
}

/** Letters or digits, not a table border or a speck read as punctuation. */
const isText = (word: OcrWord): boolean => /[\p{L}\d]/u.test(word.text);

interface LinePiece {
  x: number;
  y: number;
  slope: number;
  weight: number;
}

/** Baseline of a word; letters like "g" hang below it. */
const baseline = (word: OcrWord): number =>
  /[gjpqyQ,;()/|]/.test(word.text) ? word.y1 - height(word) * 0.2 : word.y1;

/** Slope of every recognized line of text. */
function linePieces(words: OcrWord[]): LinePiece[] {
  const lines = new Map<number, OcrWord[]>();
  for (const word of words) {
    if (isText(word)) lines.set(word.line, [...(lines.get(word.line) ?? []), word]);
  }
  const pieces: LinePiece[] = [];
  for (const line of lines.values()) {
    const first = line[0];
    const last = line.at(-1);
    if (!first || !last) continue;
    const dx = centerX(last) - centerX(first);
    if (dx < 4 * height(first)) continue;
    pieces.push({
      x: (centerX(first) + centerX(last)) / 2,
      y: (centerY(first) + centerY(last)) / 2,
      slope: (baseline(last) - baseline(first)) / dx,
      weight: dx,
    });
  }
  return pieces;
}

/** Rise per pixel of the text lines, as the median over all lines weighted by their length. */
export function estimateSlope(words: OcrWord[]): number {
  const slopes = linePieces(words).sort((a, b) => a.slope - b.slope);
  let rest = slopes.reduce((sum, { weight }) => sum + weight, 0) / 2;
  return slopes.find(({ weight }) => (rest -= weight) <= 0)?.slope ?? 0;
}

/**
 * Joins the words into table rows by position. Tesseract often splits a table into columns or cuts
 * a row where the packaging is curved; each row therefore follows its last word.
 */
export function layoutRows(words: OcrWord[]): OcrWord[][] {
  const texts = words.filter((word) => isText(word) || word.text === '%');
  if (texts.length === 0) return [];
  const slope = estimateSlope(texts);
  const typical = median(texts.filter(({ text }) => text.length > 2).map(height)) || 1;
  const rows: OcrWord[][] = [];
  for (const word of [...texts].sort((a, b) => a.x0 - b.x0)) {
    if (height(word) > 3 * typical || height(word) < typical / 4) continue;
    let best: OcrWord[] | undefined;
    let bestDistance = 0.5 * typical;
    for (const row of rows) {
      const last = row.at(-1);
      if (!last || word.x0 < last.x1 - typical * 0.7) continue;
      const expected = centerY(last) + slope * (centerX(word) - centerX(last));
      const distance = Math.abs(centerY(word) - expected);
      if (distance < bestDistance) {
        best = row;
        bestDistance = distance;
      }
    }
    if (best) best.push(word);
    else rows.push([word]);
  }
  const top = (row: OcrWord[]): number => {
    const first = row[0];
    return first ? centerY(first) - slope * centerX(first) : 0;
  };
  return rows.sort((a, b) => top(a) - top(b));
}

export function rowText(row: OcrWord[]): string {
  return row.map(({ text }) => text).join(' ');
}

/** Part of the image that holds the nutrition table, in pixels of the recognized image. */
export interface TableRegion extends PhotoRegion {
  /** Typical height of a word */
  textHeight: number;
}

/** Nutrient names on labels sold in Germany (German, English and the other common EU languages). */
const TABLE_WORDS = [
  'nährwerte',
  'nährwertangaben',
  'nährwertinformation',
  'nährwertdeklaration',
  'durchschnittliche',
  'energie',
  'energy',
  'brennwert',
  'kcal',
  'fett',
  'grasses',
  'grassi',
  'gesättigte',
  'fettsäuren',
  'saturates',
  'kohlenhydrate',
  'carbohydrate',
  'carbohydrates',
  'koolhydraten',
  'glucides',
  'carboidrati',
  'zucker',
  'sugars',
  'sucres',
  'suikers',
  'zuccheri',
  'ballaststoffe',
  'fibre',
  'fibres',
  'alimentaires',
  'eiweiß',
  'eiweiss',
  'protein',
  'protéines',
  'proteine',
  'eiwitten',
  'salz',
  'hidratos',
  'proteínas',
  'węglowodany',
  'białko',
  'tłuszcz',
  'cukry',
  'błonnik',
  'grasas',
  'saturadas',
  'azúcares',
  'nutricional',
  'hidrati',
  'nutrizionale',
  'nutritionnelles',
];

export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current.push(
        Math.min(
          (previous[j] ?? 0) + 1,
          (current[j - 1] ?? 0) + 1,
          (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
        )
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** Whether a word is a nutrient name, allowing one misread letter in five. */
function isTableWord(text: string): boolean {
  return text
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .some(
      (part) =>
        part.length >= 4 &&
        TABLE_WORDS.some(
          (word) =>
            Math.abs(word.length - part.length) <= word.length / 5 &&
            editDistance(part, word) <= word.length / 5
        )
    );
}

/** Finds the table by its nutrient names; undefined when too few are readable. */
export function locateTable(words: OcrWord[]): TableRegion | undefined {
  const texts = words.filter(isText);
  let anchors = texts.filter((word) => isTableWord(word.text));
  if (anchors.length < 2) return undefined;
  const textHeight = median(anchors.map(height));
  const slope = estimateSlope(texts);
  const levelY = (word: OcrWord): number => centerY(word) - slope * centerX(word);

  // Nutrient names also appear in running text: keep the group around the densest part
  const middle = median(anchors.map(levelY));
  const spread = median(anchors.map((word) => Math.abs(levelY(word) - middle)));
  const reach = Math.max(8 * textHeight, 4 * spread);
  anchors = anchors.filter((word) => Math.abs(levelY(word) - middle) <= reach);

  const top = Math.min(...anchors.map(levelY)) - 5 * textHeight;
  const bottom = Math.max(...anchors.map(levelY)) + 4 * textHeight;
  const inside = texts.filter((word) => levelY(word) >= top && levelY(word) <= bottom);
  const labelLeft = Math.min(...anchors.map((word) => word.x0));
  const left = Math.max(labelLeft - 6 * textHeight, Math.min(...inside.map((word) => word.x0)));
  const right = Math.max(...inside.map((word) => word.x1));
  const x0 = left - 1.5 * textHeight;
  const x1 = right + 2 * textHeight;
  const middleX = (x0 + x1) / 2;
  return {
    centerX: middleX,
    centerY: (top + bottom) / 2 + slope * middleX,
    width: (x1 - x0) * Math.hypot(1, slope),
    height: bottom - top,
    angle: Math.atan(slope),
    textHeight,
  };
}

/** Moves words from the photo into the region, which is upright and starts at its top left corner. */
export function toRegion(words: OcrWord[], region: TableRegion): OcrWord[] {
  const cos = Math.cos(-region.angle);
  const sin = Math.sin(-region.angle);
  return words.map((word) => {
    const dx = centerX(word) - region.centerX;
    const dy = centerY(word) - region.centerY;
    const x = dx * cos - dy * sin + region.width / 2;
    const y = dx * sin + dy * cos + region.height / 2;
    const halfWidth = (word.x1 - word.x0) / 2;
    const halfHeight = height(word) / 2;
    return {
      ...word,
      x0: x - halfWidth,
      x1: x + halfWidth,
      y0: y - halfHeight,
      y1: y + halfHeight,
    };
  });
}

/**
 * The region in the photo as taken, when `region` is from the photo turned counterclockwise by
 * `quarter` quarters, which made it `turned` in size.
 */
export function turnRegion<T extends PhotoRegion>(
  region: T,
  turned: { width: number; height: number },
  quarter: number
): T {
  let { centerX, centerY } = region;
  let { width, height } = turned;
  for (let i = 0; i < quarter; i++) {
    [centerX, centerY] = [height - centerY, centerX];
    [width, height] = [height, width];
  }
  return { ...region, centerX, centerY, angle: region.angle + (quarter * Math.PI) / 2 };
}
