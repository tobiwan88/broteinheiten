import { decodeImage, releaseCanvas, type DecodedImage } from './image.ts';
import { cellsNear, combineReadings, estimateTextHeight, hasPoint, type NumberSpot } from './numberSpot.ts';
import { createCanvas, readGray, toPng, writeGray } from './ocrImage.ts';
import { readNumbers, type Recognize } from './tableCrop.ts';
import { cleanTable, findGlyphs, type Glyph } from './tableImage.ts';
import { parseCell, type NumberCell } from './tableNumbers.ts';

export interface TappedNumber {
  /** Missing when there is no clearly legible number at the spot */
  value?: number;
  /** The part of the photo that was read */
  crop: Blob;
}

/** Heights of the text when it is read; a comma that touches a digit at one may not at the other */
const TEXT_HEIGHTS = [40, 56, 80];
/** Pixels per `reach` while the size of the text is still unknown */
const SEARCH_REACH = 48;
const MAX_CELLS = 4;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Upright part of the photo around the spot, which is at its center. */
function drawAround(
  { source }: DecodedImage,
  { x, y, angle }: NumberSpot,
  halfWidth: number,
  halfHeight: number,
  scale: number
) {
  const width = Math.max(1, Math.round(2 * halfWidth * scale));
  const height = Math.max(1, Math.round(2 * halfHeight * scale));
  const { canvas, ctx } = createCanvas(width, height);
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-angle);
  ctx.scale(scale, scale);
  ctx.drawImage(source, -x, -y);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { canvas, ctx, width, height };
}

/** Size of the characters within reach in pixels of the photo. */
function measureText(
  photo: DecodedImage,
  spot: NumberSpot,
  reach: number
): number | undefined {
  const scale = SEARCH_REACH / reach;
  const { canvas, ctx, width, height } = drawAround(photo, spot, reach * 3, reach * 2, scale);
  try {
    const gray = { data: readGray(ctx.getImageData(0, 0, width, height)), width, height };
    const guess = SEARCH_REACH * 0.8;
    const glyphs = findGlyphs(cleanTable(gray, guess).text, guess);
    const found = estimateTextHeight(glyphs, { x: width / 2, y: height / 2 }, SEARCH_REACH);
    return found && found / scale;
  } finally {
    releaseCanvas(canvas);
  }
}

async function cut(canvas: HTMLCanvasElement, box: Box, margin: number): Promise<Blob> {
  const x = Math.max(0, box.x0 - margin);
  const y = Math.max(0, box.y0 - margin);
  const part = createCanvas(
    Math.max(1, Math.round(Math.min(canvas.width, box.x1 + margin) - x)),
    Math.max(1, Math.round(Math.min(canvas.height, box.y1 + margin) - y))
  );
  try {
    part.ctx.drawImage(canvas, -x, -y);
    return await toPng(part.canvas);
  } finally {
    releaseCanvas(part.canvas);
  }
}

const boxOf = (cell: Glyph[]): Box => ({
  x0: Math.min(...cell.map(({ x0 }) => x0)),
  y0: Math.min(...cell.map(({ y0 }) => y0)),
  x1: Math.max(...cell.map(({ x1 }) => x1)),
  y1: Math.max(...cell.map(({ y1 }) => y1)),
});

/** A comma that touches its digit makes it reach lower than the others. */
function isLevel({ glyphs, height }: NumberCell): boolean {
  const bottoms = glyphs.filter(({ y0, y1 }) => y1 - y0 > height * 0.5).map(({ y1 }) => y1);
  return Math.max(...bottoms) - Math.min(...bottoms) < height * 0.12;
}

/** Reads a cell twice: its digits one by one, and the photographed line as text. */
async function readCellValue(
  cleaned: HTMLCanvasElement,
  photographed: HTMLCanvasElement,
  cell: Glyph[],
  textHeight: number,
  recognize: Recognize
): Promise<number | null | undefined> {
  const shape = parseCell(cell, textHeight);
  const [value] = shape && isLevel(shape) ? await readNumbers(cleaned, [shape], recognize) : [];
  const digits = shape && value !== undefined ? { value, hasUnit: shape.hasUnit } : undefined;
  const readLine = async (canvas: HTMLCanvasElement) => {
    const words = await recognize(await cut(canvas, boxOf(cell), textHeight * 0.4), 'line');
    return words.map(({ text }) => text).join(' ');
  };
  let line = await readLine(photographed);
  // Shading or a pattern behind the number
  if (digits === undefined && !/[\p{L}\d]/u.test(line)) line = await readLine(cleaned);
  return combineReadings(digits, line, hasPoint(cell, textHeight));
}

/** Reads the nearest number with the text enlarged or reduced to `letters` px. */
async function readAt(
  photo: DecodedImage,
  spot: NumberSpot,
  textHeight: number,
  letters: number,
  recognize: Recognize
): Promise<TappedNumber> {
  const scale = letters / textHeight;
  const reach = spot.reach * scale;
  const view = drawAround(
    photo,
    spot,
    spot.reach + 8 * textHeight,
    spot.reach + 2 * textHeight,
    scale
  );
  const { canvas, ctx, width, height } = view;
  let cleaned: ReturnType<typeof createCanvas> | undefined;
  try {
    const center = { x: width / 2, y: height / 2 };
    const pixels = ctx.getImageData(0, 0, width, height);
    cleaned = createCanvas(width, height);
    const { text, opposite } = cleanTable({ data: readGray(pixels), width, height }, letters);
    // Only in the right polarity do the characters look like digits
    const readings = [text, opposite]
      .map((image) => {
        const cells = cellsNear(findGlyphs(image, letters), center, reach, letters);
        return { image, cells, numbers: cells.filter((cell) => parseCell(cell, letters)).length };
      })
      .sort((a, b) => b.numbers - a.numbers);
    const nearest = readings[0]?.cells[0];
    for (const { image, cells } of readings) {
      writeGray(pixels, image.data);
      cleaned.ctx.putImageData(pixels, 0, 0);
      for (const cell of cells.slice(0, MAX_CELLS)) {
        const value = await readCellValue(cleaned.canvas, canvas, cell, letters, recognize);
        if (value === undefined) continue;
        return { value: value ?? undefined, crop: await cut(canvas, boxOf(cell), letters * 0.6) };
      }
    }
    const { x, y } = center;
    const around = { x0: x - reach, y0: y - reach / 2, x1: x + reach, y1: y + reach / 2 };
    return { crop: await cut(canvas, nearest ? boxOf(nearest) : around, letters * 0.6) };
  } finally {
    releaseCanvas(canvas);
    releaseCanvas(cleaned?.canvas);
  }
}

/**
 * Reads the number nearest to the spot. A damaged number is reported as such rather than replaced
 * by the next one, which would belong to another row.
 */
export async function readTappedNumber(
  file: Blob,
  spot: NumberSpot,
  recognize: Recognize
): Promise<TappedNumber> {
  const photo = await decodeImage(file);
  try {
    const near = measureText(photo, spot, spot.reach);
    const wide = measureText(photo, spot, spot.reach * 3);
    // Zoomed in far, the characters are larger than the finger
    const textHeight = (wide && wide > spot.reach * 1.6 ? wide : near) ?? wide ?? spot.reach;
    let result: TappedNumber | undefined;
    for (const height of TEXT_HEIGHTS) {
      result = await readAt(photo, spot, textHeight, height, recognize);
      if (result.value !== undefined) break;
    }
    return result ?? { crop: file };
  } finally {
    photo.dispose();
  }
}
