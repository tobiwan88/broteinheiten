import { decodeImage, releaseCanvas, type DecodedImage } from './image.ts';

const DEFAULT_DIMENSION = 1280;
const MIN_STRETCH_RANGE = 20;
const OCR_CONTRAST_BOOST = 1.12;

export interface PreprocessedOcrImage {
  blob: Blob;
  width: number;
  height: number;
}

export interface OcrImageOptions {
  /** Central part of the image to read, 0..1 */
  cropFraction?: number;
  /** Longest side in px */
  maxDimension?: number;
  /** Also scale small images up to `maxDimension` */
  enlarge?: boolean;
}

/**
 * Skaliert das Bild (optional als zentraler Fokus-Ausschnitt) auf `maxDimension`,
 * konvertiert zu Graustufen mit 2%–98%-Luminanz-Histogramm-Kontrastspreizung
 * für Nährwerttabellen und gibt Bild & Canvas sofort frei.
 */
export async function preprocessForOcr(
  file: Blob,
  { cropFraction, maxDimension = DEFAULT_DIMENSION, enlarge = false }: OcrImageOptions = {}
): Promise<PreprocessedOcrImage> {
  let decoded: DecodedImage | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let width = 0;
  let height = 0;

  try {
    decoded = await decodeImage(file);
    width = decoded.width;
    height = decoded.height;

    const useCrop = cropFraction !== undefined && cropFraction > 0 && cropFraction < 1;
    const srcW = useCrop ? Math.max(1, Math.round(width * cropFraction)) : width;
    const srcH = useCrop ? Math.max(1, Math.round(height * cropFraction)) : height;
    const srcX = useCrop ? Math.floor((width - srcW) / 2) : 0;
    const srcY = useCrop ? Math.floor((height - srcH) / 2) : 0;

    const fit = maxDimension / Math.max(srcW, srcH);
    const scale = enlarge ? fit : Math.min(1, fit);
    const drawWidth = Math.max(1, Math.round(srcW * scale));
    const drawHeight = Math.max(1, Math.round(srcH * scale));

    canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('2D Canvas-Kontext nicht verfügbar.');
    }

    canvas.width = drawWidth;
    canvas.height = drawHeight;
    ctx.drawImage(decoded.source, srcX, srcY, srcW, srcH, 0, 0, drawWidth, drawHeight);
    decoded.dispose();
    decoded = null;

    const imageData = ctx.getImageData(0, 0, drawWidth, drawHeight);
    const data = imageData.data;
    const pixelCount = drawWidth * drawHeight;
    const histogram = new Uint32Array(256);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const lum = Math.min(255, Math.max(0, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
      data[i] = lum;
      histogram[lum] = (histogram[lum] ?? 0) + 1;
    }

    const lowThreshold = pixelCount * 0.02;
    const highThreshold = pixelCount * 0.98;
    let cumulative = 0;
    let p2 = 0;
    let p98 = 255;
    let foundLow = false;

    for (let bin = 0; bin < 256; bin++) {
      cumulative += histogram[bin] ?? 0;
      if (!foundLow && cumulative >= lowThreshold) {
        p2 = bin;
        foundLow = true;
      }
      if (cumulative >= highThreshold) {
        p98 = bin;
        break;
      }
    }

    const range = p98 - p2;
    const shouldStretch = range >= MIN_STRETCH_RANGE;

    for (let i = 0; i < data.length; i += 4) {
      const lum = data[i] ?? 0;
      const stretched = shouldStretch ? ((lum - p2) * 255) / range : lum;
      const boosted = Math.min(255, Math.max(0, (stretched - 128) * OCR_CONTRAST_BOOST + 128));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }

    ctx.putImageData(imageData, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas?.toBlob((b) => resolve(b), 'image/png');
    });

    return { blob: blob ?? file, width, height };
  } catch {
    return { blob: file, width, height };
  } finally {
    decoded?.dispose();
    releaseCanvas(canvas);
  }
}
