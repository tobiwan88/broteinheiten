import { decodeImage, releaseCanvas, type DecodedImage } from './image.ts';
import { cleanTable } from './tableImage.ts';

/** Enough for small print on a whole package while the canvas stays below 32 MB. */
const MAX_LABEL_DIMENSION = 2800;
const DEFAULT_DIMENSION = 1280;
const MIN_STRETCH_RANGE = 20;
const OCR_CONTRAST_BOOST = 1.12;

/** Letters this high are kept when a whole page is freed of its background. */
const PAGE_TEXT_HEIGHT = 32;

/** The photo of a label, decoded once for all passes. The owner calls `dispose()`. */
export interface LabelImage {
  canvas: HTMLCanvasElement;
  /** Pixels of the photo per pixel of `canvas` */
  scale: number;
  /** Size of the photo */
  width: number;
  height: number;
  dispose: () => void;
}

export interface OcrImageOptions {
  /** Longest side in px */
  maxDimension?: number;
  /** Also scale small images up to `maxDimension` */
  enlarge?: boolean;
  /** Remove patterns, shading and dark backgrounds */
  clean?: boolean;
}

export function createCanvas(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('2D Canvas-Kontext nicht verfügbar.');
  }
  // Transparent areas would turn black in grayscale
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

export async function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Bild konnte nicht verarbeitet werden.');
  return blob;
}

/** Luminance of every pixel. */
export function readGray({ data }: ImageData): Uint8Array {
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const at = i * 4;
    gray[i] = ((data[at] ?? 0) * 77 + (data[at + 1] ?? 0) * 150 + (data[at + 2] ?? 0) * 29) >> 8;
  }
  return gray;
}

export function writeGray({ data }: ImageData, gray: Uint8Array): void {
  for (let i = 0; i < gray.length; i++) {
    const at = i * 4;
    data[at] = data[at + 1] = data[at + 2] = gray[i] ?? 0;
    data[at + 3] = 255;
  }
}

/** Spreads the luminance between the 2nd and 98th percentile over the full range. */
export function stretchContrast(gray: Uint8Array): void {
  const histogram = new Uint32Array(256);
  for (const value of gray) histogram[value] = (histogram[value] ?? 0) + 1;
  const percentile = (share: number): number => {
    let count = 0;
    return histogram.findIndex((pixels) => (count += pixels) >= gray.length * share);
  };
  const low = percentile(0.02);
  const range = percentile(0.98) - low;
  if (range < MIN_STRETCH_RANGE) return;
  for (let i = 0; i < gray.length; i++) {
    const stretched = (((gray[i] ?? 0) - low) * 255) / range;
    gray[i] = Math.min(255, Math.max(0, (stretched - 128) * OCR_CONTRAST_BOOST + 128));
  }
}

export async function openLabelImage(file: Blob): Promise<LabelImage> {
  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImage(file);
    const { width, height, source } = decoded;
    const scale = Math.max(1, Math.max(width, height) / MAX_LABEL_DIMENSION);
    const drawWidth = Math.max(1, Math.round(width / scale));
    const drawHeight = Math.max(1, Math.round(height / scale));
    const { canvas, ctx } = createCanvas(drawWidth, drawHeight);
    ctx.drawImage(source, 0, 0, drawWidth, drawHeight);
    return { canvas, scale, width, height, dispose: () => releaseCanvas(canvas) };
  } finally {
    decoded?.dispose();
  }
}

/** Whole photo in grayscale with spread contrast; `scale` is page px per photo px. */
export async function renderPage(
  image: LabelImage,
  { maxDimension = DEFAULT_DIMENSION, enlarge = false, clean = false }: OcrImageOptions = {}
): Promise<{ blob: Blob; scale: number }> {
  const { canvas: photo } = image;
  const fit = maxDimension / Math.max(photo.width, photo.height);
  const scale = enlarge ? fit : Math.min(1, fit);
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  const { canvas, ctx } = createCanvas(width, height);
  try {
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(photo, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    const gray = readGray(pixels);
    if (clean)
      writeGray(pixels, cleanTable({ data: gray, width, height }, PAGE_TEXT_HEIGHT).text.data);
    else {
      stretchContrast(gray);
      writeGray(pixels, gray);
    }
    ctx.putImageData(pixels, 0, 0);
    return { blob: await toPng(canvas), scale: scale / image.scale };
  } finally {
    releaseCanvas(canvas);
  }
}
