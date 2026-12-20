import { createWorker, type Worker as TesseractWorker } from 'tesseract.js';
import type { OcrNutritionResult } from '../../types/index.ts';
import { parseNutritionText } from './nutritionParser.ts';

// Verified HTTP 200 (deu ~854 KB, eng ~1.98 MB, rus ~1.55 MB)
const TESSDATA_FAST_URL = 'https://tessdata.projectnaptha.com/4.0.0_fast';
const MAX_OCR_DIMENSION = 1280;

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
    ocrWorkerPromise = createWorker(langs, undefined, {
      langPath: TESSDATA_FAST_URL,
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
 * Skaliert das Bild auf max. 1280 px, konvertiert zu Graustufen mit leichtem
 * Kontrast-Boost für kleine Nährwerttabellen und gibt die Canvas sofort frei.
 */
async function preprocessForOcr(file: Blob): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return file;
  }

  try {
    let w: number;
    let h: number;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, MAX_OCR_DIMENSION / Math.max(bitmap.width, bitmap.height));
        w = Math.max(1, Math.round(bitmap.width * scale));
        h = Math.max(1, Math.round(bitmap.height * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(bitmap, 0, 0, w, h);
      } finally {
        bitmap.close();
      }
    } else {
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
          el.src = url;
        });
        const scale = Math.min(1, MAX_OCR_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
        w = Math.max(1, Math.round(img.naturalWidth * scale));
        h = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(img, 0, 0, w, h);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;
    const contrast = 1.28;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const boosted = Math.min(255, Math.max(0, (lum - 128) * contrast + 128));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }

    ctx.putImageData(imageData, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/png');
    });

    return blob ?? file;
  } catch {
    return file;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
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
      const [preprocessedBlob, worker] = await Promise.all([
        preprocessForOcr(file),
        getOcrWorker(includeRussian),
      ]);

      const result = await worker.recognize(preprocessedBlob);
      const rawText = result.data.text ?? '';
      const parsed = parseNutritionText(rawText);

      return {
        rawText,
        engine: 'tesseract-fast',
        khPer100g: parsed.khPer100g,
        sugarPer100g: parsed.sugarPer100g,
        fiberPer100g: parsed.fiberPer100g,
        kcalPer100g: parsed.kcalPer100g,
        servingGrams: parsed.servingGrams,
        khPerServing: parsed.khPerServing,
        confidence:
          typeof result.data.confidence === 'number'
            ? Math.round(result.data.confidence)
            : undefined,
        detectedLines: parsed.detectedLines,
        warnings: parsed.warnings,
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
