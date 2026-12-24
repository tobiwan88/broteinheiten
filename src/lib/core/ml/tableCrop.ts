import { releaseCanvas } from './image.ts';
import type { TableCell, TablePass } from './labelTable.ts';
import {
  createCanvas,
  readGray,
  stretchContrast,
  toPng,
  writeGray,
  type LabelImage,
} from './ocrImage.ts';
import { cleanTable, findGlyphs, straighten, type GrayImage } from './tableImage.ts';
import {
  estimateBend,
  estimateSlope,
  layoutRows,
  median,
  toRegion,
  type OcrWord,
  type TableRegion,
} from './tableLayout.ts';
import { cutRow, parseCell, readCell, type NumberCell } from './tableNumbers.ts';
import { findNutrientRows, type NutrientRow } from './tableNutrients.ts';

/** `text`: a uniform block of text; `digits`: the same, but numbers only; `line`: a single line */
export type RecognizeMode = 'text' | 'digits' | 'line';
export type Recognize = (image: Blob, mode: RecognizeMode) => Promise<OcrWord[]>;

const MAX_SCALE = 4;
const MAX_CROP_DIMENSION = 2200;
/** Digit height in the sheet of single numbers */
const DIGIT_HEIGHT = 36;
const HEADING_LINES = 6;

type CellNumber = NumberCell & Pick<TableCell, 'kind' | 'row'>;

const scaleWords = (words: OcrWord[], factor: number, shiftY = 0): OcrWord[] =>
  words.map((word) => ({
    ...word,
    x0: word.x0 * factor,
    x1: word.x1 * factor,
    y0: (word.y0 + shiftY) * factor,
    y1: (word.y1 + shiftY) * factor,
  }));

/** Reads numbers cut out of the table, one per line, so that nothing around them interferes. */
export async function readNumbers(
  crop: HTMLCanvasElement,
  numbers: NumberCell[],
  recognize: Recognize
): Promise<(number | undefined)[]> {
  if (numbers.length === 0) return [];
  const lineHeight = DIGIT_HEIGHT * 2;
  const top = (i: number): number => lineHeight * i + DIGIT_HEIGHT * 0.6;
  const { canvas, ctx } = createCanvas(
    DIGIT_HEIGHT * 8,
    lineHeight * numbers.length + DIGIT_HEIGHT
  );
  let words: OcrWord[];
  try {
    numbers.forEach(({ glyphs, height }, i) => {
      const scale = DIGIT_HEIGHT / height;
      const left = Math.min(...glyphs.map(({ x0 }) => x0));
      const upper = Math.min(...glyphs.map(({ y0 }) => y0));
      for (const { x0, y0, x1, y1 } of glyphs) {
        const width = x1 - x0 + 2;
        const height = y1 - y0 + 2;
        ctx.drawImage(
          crop,
          x0 - 1,
          y0 - 1,
          width,
          height,
          DIGIT_HEIGHT + (x0 - left - 1) * scale,
          top(i) + (y0 - upper - 1) * scale,
          width * scale,
          height * scale
        );
      }
    });
    words = await recognize(await toPng(canvas), 'digits');
  } finally {
    releaseCanvas(canvas);
  }
  return numbers.map((number, i) => {
    const text = words
      .filter(
        ({ y0, y1 }) => Math.abs((y0 + y1) / 2 - top(i) - DIGIT_HEIGHT / 2) < DIGIT_HEIGHT * 0.8
      )
      .sort((a, b) => a.x0 - b.x0)
      .map((word) => word.text)
      .join('');
    return readCell(number, text);
  });
}

/** Reads the lines above the first nutrient as photographed and in the opposite polarity. */
async function readHeadings(
  gray: GrayImage,
  opposite: GrayImage,
  until: number,
  textHeight: number,
  recognize: Recognize
): Promise<OcrWord[][]> {
  const bottom = Math.min(gray.height, Math.round(until));
  const top = Math.max(0, Math.round(bottom - textHeight * HEADING_LINES));
  const height = bottom - top;
  const { width } = gray;
  if (height <= textHeight) return [];
  const margin = 10;
  const second = height + 3 * margin;
  const strip = (image: GrayImage) => image.data.slice(top * width, bottom * width);
  const photographed = strip(gray);
  stretchContrast(photographed);

  const { canvas, ctx } = createCanvas(width, second + height + margin);
  try {
    for (const [data, y] of [
      [photographed, margin],
      [strip(opposite), second],
    ] as const) {
      const pixels = ctx.createImageData(width, height);
      writeGray(pixels, data);
      ctx.putImageData(pixels, 0, y);
    }
    const words = await recognize(await toPng(canvas), 'text');
    const isSecond = ({ y0, y1 }: OcrWord) => (y0 + y1) / 2 > height + 2 * margin;
    return [
      scaleWords(
        words.filter((word) => !isSecond(word)),
        1,
        top - margin
      ),
      scaleWords(words.filter(isSecond), 1, top - second),
    ];
  } finally {
    releaseCanvas(canvas);
  }
}

function cutNumbers(
  image: GrayImage,
  rows: NutrientRow[],
  textHeight: number,
  slope: number
): CellNumber[] {
  const glyphs = findGlyphs(image, textHeight);
  return rows.flatMap((start, row) => {
    const { kind } = start;
    if (kind === 'other' || kind === 'kcal') return [];
    return cutRow(glyphs, start, textHeight, slope).flatMap((cell) => {
      const number = parseCell(cell, textHeight);
      return number ? [{ ...number, kind, row }] : [];
    });
  });
}

/**
 * Reads the table enlarged so that its letters are `textHeight` px high: rotated upright,
 * straightened and freed of rules and shading, once as text and once number by number.
 * All positions in the result are in pixels of the photo relative to the region.
 */
export async function readTableCrop(
  image: LabelImage,
  region: TableRegion,
  pageWords: OcrWord[],
  textHeight: number,
  recognize: Recognize
): Promise<TablePass> {
  const scale = Math.min(
    textHeight / region.textHeight,
    MAX_SCALE,
    MAX_CROP_DIMENSION / Math.max(region.width, region.height)
  );
  const width = Math.max(1, Math.round(region.width * scale));
  const height = Math.max(1, Math.round(region.height * scale));
  const letters = region.textHeight * scale;
  const { canvas, ctx } = createCanvas(width, height);
  try {
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-region.angle);
    ctx.scale(scale, scale);
    ctx.translate(-region.centerX, -region.centerY);
    ctx.scale(image.scale, image.scale);
    ctx.drawImage(image.canvas, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const pixels = ctx.getImageData(0, 0, width, height);
    const known = scaleWords(toRegion(pageWords, region), scale).filter(
      ({ x0, y0, x1, y1 }) => x1 > 0 && y1 > 0 && x0 < width && y0 < height
    );
    let gray: GrayImage = { data: readGray(pixels), width, height };
    const bend = estimateBend(known);
    if (bend) {
      gray = straighten(gray, (x, y) => bend.base + bend.acrossX * x + bend.acrossY * y);
    }
    const { text, opposite } = cleanTable(gray, letters);
    writeGray(pixels, text.data);
    ctx.putImageData(pixels, 0, 0);

    const words = await recognize(await toPng(canvas), 'text');
    const rows = findNutrientRows(layoutRows(words));
    const rowHeight =
      median(rows.map(({ row }) => median(row.map(({ y0, y1 }) => y1 - y0)))) || letters;
    const first = rows.find(({ kind }) => kind !== 'other');
    const cells = cutNumbers(text, rows, rowHeight, estimateSlope(words));
    const values = await readNumbers(canvas, cells, recognize);
    const numbers = cells.flatMap(({ kind, row, x0, x1 }, i): TableCell[] => {
      const value = values[i];
      if (value === undefined) return [];
      return [{ kind, row, x: (x0 + x1) / 2 / scale, candidates: [{ value, cost: 0 }] }];
    });
    const headings = first
      ? await readHeadings(gray, opposite, first.y - rowHeight * 0.6, letters, recognize)
      : [];
    return {
      words: scaleWords(words, 1 / scale),
      numbers,
      headings: headings.map((heading) => scaleWords(heading, 1 / scale)),
    };
  } finally {
    releaseCanvas(canvas);
  }
}
