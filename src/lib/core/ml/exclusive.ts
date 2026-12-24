import type { ExecutionBackend, FoodPackId, OcrEngine, OcrNutritionResult } from '../../types/index.ts';
import type { NumberSpot } from './numberSpot.ts';
import type { TappedNumber } from './tappedNumber.ts';
import {
  prepareVisionModel,
  runLiveVisionFrame,
  runVision,
  terminateVisionWorker,
  type LiveVisionOptions,
  type VisionInferenceResult,
  type VisionProgress,
} from './vision.ts';

export interface AnalysisProgress {
  message: string;
  progress?: number;
}

export type OnProgress = (progress: AnalysisProgress) => void;

/** Users wait for "recognition", not for a model: only the first download needs explaining. */
function describeVisionProgress({ stage, progress }: VisionProgress): AnalysisProgress {
  if (stage !== 'download') return { message: 'Erkenne Lebensmittel…' };
  const percent = progress === undefined ? '' : ` ${Math.round(progress * 100)} %`;
  return { message: `Erkennung wird vorbereitet…${percent}`, progress };
}

type OcrModule = typeof import('./ocr.ts');

let ocrModulePromise: Promise<OcrModule> | null = null;

function loadOcrModule(): Promise<OcrModule> {
  if (!ocrModulePromise) {
    ocrModulePromise = import('./ocr.ts').catch((err) => {
      ocrModulePromise = null;
      throw err;
    });
  }
  return ocrModulePromise;
}

async function terminateOcrIfLoaded(): Promise<void> {
  if (!ocrModulePromise) return;
  const mod = await ocrModulePromise.catch(() => null);
  if (mod) {
    await mod.terminateOcrWorker();
  }
}

type PaddleModule = typeof import('./paddleOcr.ts');

/** Set once the experimental reader was used. Its worker never outlives a task. */
let paddleModule: PaddleModule | null = null;

async function loadPaddleModule(): Promise<PaddleModule> {
  paddleModule ??= await import('./paddleOcr.ts');
  return paddleModule;
}

function terminatePreemptible(): void {
  terminateVisionWorker();
  paddleModule?.terminatePaddleWorker();
}

let mlQueue: Promise<void> = Promise.resolve();

function enqueueExclusiveMl<T>(task: () => Promise<T>): Promise<T> {
  const next = mlQueue.then(task, task);
  mlQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// Live frames and offline setup may sit on a 43 MB model download. A text scan
// must not wait for that: it stops the running task and skips the queued ones.
let ocrRequests = 0;
let preemptibleRunning = false;

function enqueuePreemptibleMl<T>(task: () => Promise<T>, skipped: () => T): Promise<T> {
  const seenOcrRequests = ocrRequests;
  return enqueueExclusiveMl(async () => {
    await terminateOcrIfLoaded();
    if (seenOcrRequests !== ocrRequests) return skipped();
    preemptibleRunning = true;
    try {
      return await task();
    } finally {
      preemptibleRunning = false;
    }
  });
}

export function prepareOfflineModel(onProgress: (progress: number) => void): Promise<void> {
  return enqueuePreemptibleMl(
    () => prepareVisionModel(onProgress),
    () => {
      throw new Error('Vision-Worker wurde beendet.');
    }
  );
}

/** Downloads the models of the experimental label reader. */
export function prepareOfflinePaddle(onProgress: (progress: number) => void): Promise<void> {
  return enqueuePreemptibleMl(
    async () => {
      terminateVisionWorker();
      const { preparePaddleModels } = await loadPaddleModule();
      await preparePaddleModels(onProgress);
    },
    () => {
      throw new Error('Paddle-Worker wurde beendet.');
    }
  );
}

export function runExclusiveLiveFrame(
  video: HTMLVideoElement,
  options: LiveVisionOptions,
  onProgress?: OnProgress
) {
  return enqueuePreemptibleMl(
    () =>
      runLiveVisionFrame(video, options, (p) =>
        onProgress?.(describeVisionProgress(p))
      ),
    () => null
  );
}

export function runExclusiveVision(
  file: Blob,
  options: { backend: ExecutionBackend; enabledPacks: FoodPackId[] },
  onProgress?: OnProgress
): Promise<VisionInferenceResult> {
  return enqueueExclusiveMl(async () => {
    // Never keep OCR and Vision WASM heaps alive simultaneously on iOS Safari
    await terminateOcrIfLoaded();
    return runVision(file, options, (p) =>
      onProgress?.(describeVisionProgress(p))
    );
  });
}

export function runExclusiveOcr(
  file: Blob,
  { engine, includeRussian }: { engine: OcrEngine; includeRussian: boolean },
  onProgress?: OnProgress,
  secondFrame?: Blob
): Promise<OcrNutritionResult> {
  const onRead = (progress: number): void =>
    onProgress?.({ message: `Lese Text… ${Math.round(progress * 100)} %`, progress });
  if (engine === 'paddle') {
    return enqueueReading(async () => {
      await terminateOcrIfLoaded();
      const { runPaddleOcr } = await loadPaddleModule();
      return runPaddleOcr(
        file,
        (stage, progress) =>
          stage === 'read'
            ? onRead(progress)
            : onProgress?.(describeVisionProgress({ stage, message: '', progress })),
        secondFrame
      );
    });
  }
  return enqueueOcrTask(({ runOcr }) => runOcr(file, onRead, includeRussian, secondFrame));
}

/** Reads the number at a tapped spot of the photo, always with Tesseract. */
export function runExclusiveNumberOcr(file: Blob, spot: NumberSpot): Promise<TappedNumber> {
  return enqueueOcrTask(({ runNumberOcr }) => runNumberOcr(file, spot));
}

function enqueueOcrTask<T>(task: (ocr: OcrModule) => Promise<T>): Promise<T> {
  return enqueueReading(async () => task(await loadOcrModule()));
}

function enqueueReading<T>(task: () => Promise<T>): Promise<T> {
  ocrRequests += 1;
  if (preemptibleRunning) terminatePreemptible();
  return enqueueExclusiveMl(() => {
    // Terminate Vision worker before booting another WASM heap to avoid iOS Jetsam kills
    terminateVisionWorker();
    return task();
  });
}

/**
 * Beendet Vision- und OCR-Worker sofort, um RAM (insb. auf iOS Safari) freizugeben.
 */
export async function releaseMlResources(): Promise<void> {
  terminatePreemptible();
  await terminateOcrIfLoaded();
}
