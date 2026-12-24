import { createWorker, OEM, PSM, type Page, type Worker as TesseractWorker } from 'tesseract.js';
import type { OcrNutritionResult } from '../../types/index.ts';
import type { NumberSpot } from './numberSpot.ts';
import { openLabelImage, renderPage, type LabelImage } from './ocrImage.ts';
import {
  isConfirmedBy,
  readNutritionLabel,
  rejectCarbs,
  type LabelReading,
  type PageOptions,
} from './labelReading.ts';
import { MAX_MS_BEFORE_SECOND_FRAME, SECOND_FRAME_TEXT_HEIGHT, toOcrResult } from './ocrResult.ts';
import { readTableCrop, type RecognizeMode } from './tableCrop.ts';
import type { OcrWord } from './tableLayout.ts';
import { readTappedNumber, type TappedNumber } from './tappedNumber.ts';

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
  // German alone reads other Latin labels as well and takes half the time of German plus English
  const langs = includeRussian ? ['deu', 'eng', 'rus'] : ['deu'];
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

const MODES: Record<
  RecognizeMode | PageOptions['layout'],
  { segmentation: PSM; characters: string }
> = {
  page: { segmentation: PSM.AUTO, characters: '' },
  sparse: { segmentation: PSM.SPARSE_TEXT, characters: '' },
  text: { segmentation: PSM.SINGLE_BLOCK, characters: '' },
  line: { segmentation: PSM.SINGLE_LINE, characters: '' },
  digits: { segmentation: PSM.SINGLE_BLOCK, characters: '0123456789,.' },
};

function wordsOf({ blocks }: Page): OcrWord[] {
  const lines = (blocks ?? []).flatMap(({ paragraphs }) =>
    paragraphs.flatMap(({ lines }) => lines)
  );
  return lines.flatMap(({ words }, line) =>
    words.map(({ text, bbox: { x0, y0, x1, y1 } }) => ({ text, x0, y0, x1, y1, line }))
  );
}

type RecognizePage = (blob: Blob, mode: keyof typeof MODES) => Promise<Page>;

function recognizeWith(worker: TesseractWorker): RecognizePage {
  return async (blob, mode) => {
    const { segmentation, characters } = MODES[mode];
    await worker.setParameters({
      tessedit_pageseg_mode: segmentation,
      tessedit_char_whitelist: characters,
    });
    return (await worker.recognize(blob, {}, { text: true, blocks: true })).data;
  };
}

async function withLabelImage<T>(
  file: Blob,
  includeRussian: boolean,
  read: (image: LabelImage, recognize: RecognizePage) => Promise<T>
): Promise<T> {
  const image = await openLabelImage(file);
  try {
    return await read(image, recognizeWith(await getOcrWorker(includeRussian)));
  } finally {
    image.dispose();
  }
}

function readLabel(file: Blob, includeRussian: boolean): Promise<LabelReading> {
  return withLabelImage(file, includeRussian, (image, recognize) =>
    readNutritionLabel({
      width: image.width,
      height: image.height,
      readPage: async ({ layout, ...options }) => {
        const { blob, scale } = await renderPage(image, options);
        const page = await recognize(blob, layout);
        const words = wordsOf(page).map((word) => ({
          ...word,
          x0: word.x0 / scale,
          y0: word.y0 / scale,
          x1: word.x1 / scale,
          y1: word.y1 / scale,
        }));
        return { rawText: page.text, confidence: page.confidence, words };
      },
      readTable: (region, words, textHeight) =>
        readTableCrop(image, region, words, textHeight, async (blob, mode) =>
          wordsOf(await recognize(blob, mode))
        ),
    })
  );
}

/** Reads the table once more in a second frame, taken moments after the first. */
function isConfirmedInFrame(
  frame: Blob,
  reading: LabelReading,
  { region, words }: NonNullable<LabelReading['table']>,
  includeRussian: boolean
): Promise<boolean> {
  return withLabelImage(frame, includeRussian, async (image, recognize) =>
    isConfirmedBy(
      reading,
      await readTableCrop(image, region, words, SECOND_FRAME_TEXT_HEIGHT, async (blob, mode) =>
        wordsOf(await recognize(blob, mode))
      )
    )
  );
}

/** Reads the number at the tapped spot of a photo. */
export function runNumberOcr(file: Blob, spot: NumberSpot): Promise<TappedNumber> {
  return enqueueOcr(async () => {
    // Digits look the same in every language: a loaded worker will do
    const recognize = recognizeWith(await (ocrWorkerPromise ?? getOcrWorker()));
    return readTappedNumber(file, spot, async (blob, mode) => wordsOf(await recognize(blob, mode)));
  });
}

function isMostlyLatin(text: string): boolean {
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  return count(/\p{Script=Latin}/gu) > count(/\p{Script=Cyrillic}/gu);
}

export function runOcr(
  file: Blob,
  onProgress?: (progress: number) => void,
  includeRussian = false,
  /** Another photo of the same label that has to agree, if the device is fast enough */
  secondFrame?: Blob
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
      if (
        secondFrame &&
        reading.table &&
        reading.parsed.khPer100g !== undefined &&
        performance.now() - startedAt <= MAX_MS_BEFORE_SECOND_FRAME &&
        !(await isConfirmedInFrame(secondFrame, reading, reading.table, includeRussian))
      ) {
        reading = rejectCarbs(reading);
      }
      return await toOcrResult(reading, () => performance.now() - startedAt);
    } finally {
      activeProgressCallback = null;
    }
  });
}

export function terminateOcrWorker(): Promise<void> {
  return enqueueOcr(() => terminateOcrWorkerInternal());
}
