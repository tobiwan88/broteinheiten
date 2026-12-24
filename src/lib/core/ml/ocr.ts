import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js';
import type { BlsEntry, FoodItem, OcrNutritionResult } from '../../types/index.ts';
import { loadBlsCatalog } from '../catalog/bls.ts';
import { preprocessForOcr } from './ocrImage.ts';
import { readNutritionLabel, type LabelReading } from './labelReading.ts';
import { matchFoodsInOcrText } from './ocrTextMatcher.ts';

// Self-hosted Tesseract runtime + fast German/English/Russian language models (100% offline, no CDN)
const TESSERACT_WORKER_PATH = '/tesseract/worker.min.js';
const TESSERACT_CORE_PATH = '/tesseract';
const TESSDATA_LOCAL_PATH = '/tessdata';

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

async function readLabel(file: Blob, includeRussian: boolean): Promise<LabelReading> {
  const worker = await getOcrWorker(includeRussian);
  return readNutritionLabel(async (options) => {
    const { blob, width, height } = await preprocessForOcr(file, options);
    const { data } = await worker.recognize(blob);
    return { rawText: data.text ?? '', confidence: data.confidence, width, height };
  });
}

function isMostlyLatin(text: string): boolean {
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  return count(/\p{Script=Latin}/gu) > count(/\p{Script=Cyrillic}/gu);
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
      let reading = await readLabel(file, includeRussian);
      // With the Russian model loaded, some Latin labels are misread (Russian speakers in Germany)
      if (
        includeRussian &&
        reading.parsed.khPer100g === undefined &&
        isMostlyLatin(reading.rawText)
      ) {
        const latin = await readLabel(file, false);
        if (latin.parsed.khPer100g !== undefined) reading = latin;
      }
      const { rawText: chosenRawText, parsed: chosenParsed } = reading;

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
        khPer100g: chosenParsed.khPer100g,
        sugarPer100g: chosenParsed.sugarPer100g,
        fiberPer100g: chosenParsed.fiberPer100g,
        kcalPer100g: chosenParsed.kcalPer100g,
        servingGrams: chosenParsed.servingGrams,
        servingUnit: chosenParsed.servingUnit,
        khPerServing: chosenParsed.khPerServing,
        isLiquid: chosenParsed.isLiquid,
        confidence:
          typeof reading.confidence === 'number' ? Math.round(reading.confidence) : undefined,
        detectedLines: chosenParsed.detectedLines,
        warnings: chosenParsed.warnings,
        ingredients: chosenParsed.ingredients,
        ...(matchedFoods ? { matchedFoods } : {}),
        imageWidth: reading.width,
        imageHeight: reading.height,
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
