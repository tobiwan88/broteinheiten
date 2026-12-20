import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js';
import type { BlsEntry, FoodItem, OcrNutritionResult } from '../../types/index.ts';
import { loadBlsCatalog } from '../catalog/bls.ts';
import { decodeImage, releaseCanvas, type DecodedImage } from './image.ts';
import { parseNutritionText } from './nutritionParser.ts';
import { matchFoodsInOcrText } from './ocrTextMatcher.ts';

// Self-hosted Tesseract runtime + fast German/English/Russian language models (100% offline, no CDN)
const TESSERACT_WORKER_PATH = '/tesseract/worker.min.js';
const TESSERACT_CORE_PATH = '/tesseract';
const TESSDATA_LOCAL_PATH = '/tessdata';
const MAX_OCR_DIMENSION = 1280;
const CENTER_CROP_FRACTION = 0.76;
const MIN_CROP_FALLBACK_DIM = 600;
const MIN_STRETCH_RANGE = 20;
const OCR_CONTRAST_BOOST = 1.12;

interface PreprocessedOcrImage {
  blob: Blob;
  width: number;
  height: number;
}

let ocrWorkerPromise: Promise<TesseractWorker> | null = null;
let ocrWorkerLangKey: string | null = null;
let activeProgressCallback: ((progress: number) => void) | null = null;
let ocrQueue: Promise<void> = Promise.resolve();

function enqueueOcr<T>(task: () => Promise<T>): Promise<T> {
  const next = ocrQueue.then(task, task);
  ocrQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function terminateOcrWorkerInternal(): Promise<void> {
  if (!ocrWorkerPromise) return;
  const pending = ocrWorkerPromise;
  ocrWorkerPromise = null;
  ocrWorkerLangKey = null;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    // Ignore errors during worker shutdown
  }
}

async function getOcrWorker(includeRussian = false): Promise<TesseractWorker> {
  const langs = includeRussian ? ['deu', 'eng', 'rus'] : ['deu', 'eng'];
  const langKey = langs.join('+');

  if (ocrWorkerPromise && ocrWorkerLangKey !== langKey) {
    await terminateOcrWorkerInternal();
  }

  if (!ocrWorkerPromise) {
    ocrWorkerLangKey = langKey;
    ocrWorkerPromise = createWorker(langs, OEM.LSTM_ONLY, {
      workerPath: TESSERACT_WORKER_PATH,
      corePath: TESSERACT_CORE_PATH,
      langPath: TESSDATA_LOCAL_PATH,
      workerBlobURL: false,
      gzip: true,
      logger: (msg) => {
        if (typeof msg.progress === 'number' && Number.isFinite(msg.progress)) {
          activeProgressCallback?.(Math.min(1, Math.max(0, msg.progress)));
        }
      },
    }).catch((err) => {
      ocrWorkerPromise = null;
      ocrWorkerLangKey = null;
      throw err;
    });
  }
  return ocrWorkerPromise;
}

/**
 * Skaliert das Bild (optional als zentraler Fokus-Ausschnitt) auf max. 1280 px,
 * konvertiert zu Graustufen mit 2%–98%-Luminanz-Histogramm-Kontrastspreizung
 * für Nährwerttabellen und gibt Bild & Canvas sofort frei.
 */
async function preprocessForOcr(file: Blob, cropFraction?: number): Promise<PreprocessedOcrImage> {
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

    const scale = Math.min(1, MAX_OCR_DIMENSION / Math.max(srcW, srcH));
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

export function runOcr(
  file: Blob,
  onProgress?: (progress: number) => void,
  includeRussian = false
): Promise<OcrNutritionResult> {
  return enqueueOcr(async () => {
    const startedAt = performance.now();
    activeProgressCallback = onProgress ?? null;

    try {
      const [preprocessed, worker] = await Promise.all([
        preprocessForOcr(file),
        getOcrWorker(includeRussian),
      ]);

      const firstResult = await worker.recognize(preprocessed.blob);
      const firstRawText = firstResult.data.text ?? '';
      const firstParsed = parseNutritionText(firstRawText);

      let chosenResult = firstResult;
      let chosenRawText = firstRawText;
      let chosenParsed = firstParsed;

      if (
        firstParsed.khPer100g === undefined &&
        Math.min(preprocessed.width, preprocessed.height) >= MIN_CROP_FALLBACK_DIM
      ) {
        const cropped = await preprocessForOcr(file, CENTER_CROP_FRACTION);
        const cropResult = await worker.recognize(cropped.blob);
        const cropRawText = cropResult.data.text ?? '';
        const cropParsed = parseNutritionText(cropRawText);

        if (
          cropParsed.khPer100g !== undefined ||
          cropParsed.detectedLines.length > firstParsed.detectedLines.length
        ) {
          chosenResult = cropResult;
          chosenRawText = cropRawText;
          chosenParsed = cropParsed;
        }
      }

      let matchedFoods: FoodItem[] | undefined;
      if (chosenParsed.khPer100g === undefined && chosenRawText.trim().length >= 3) {
        let blsEntries: BlsEntry[] = [];
        try {
          blsEntries = await loadBlsCatalog();
        } catch {
          blsEntries = [];
        }
        const hits = matchFoodsInOcrText(chosenRawText, blsEntries, 3);
        if (hits.length > 0) {
          matchedFoods = hits;
        }
      }

      return {
        rawText: chosenRawText,
        engine: 'tesseract-fast',
        khPer100g: chosenParsed.khPer100g,
        sugarPer100g: chosenParsed.sugarPer100g,
        fiberPer100g: chosenParsed.fiberPer100g,
        kcalPer100g: chosenParsed.kcalPer100g,
        servingGrams: chosenParsed.servingGrams,
        khPerServing: chosenParsed.khPerServing,
        isLiquid: chosenParsed.isLiquid,
        confidence:
          typeof chosenResult.data.confidence === 'number'
            ? Math.round(chosenResult.data.confidence)
            : undefined,
        detectedLines: chosenParsed.detectedLines,
        warnings: chosenParsed.warnings,
        ingredients: chosenParsed.ingredients,
        ...(matchedFoods ? { matchedFoods } : {}),
        elapsedMs: Math.round(performance.now() - startedAt),
      };
    } finally {
      activeProgressCallback = null;
    }
  });
}

export function terminateOcrWorker(): Promise<void> {
  return enqueueOcr(() => terminateOcrWorkerInternal());
}
