import type { ExecutionBackend, FoodPackId, OcrNutritionResult } from '../../types/index.ts';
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

let ocrModulePromise: Promise<typeof import('./ocr.ts')> | null = null;

function loadOcrModule(): Promise<typeof import('./ocr.ts')> {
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
  includeRussian: boolean,
  onProgress?: OnProgress
): Promise<OcrNutritionResult> {
  ocrRequests += 1;
  if (preemptibleRunning) terminateVisionWorker();
  return enqueueExclusiveMl(async () => {
    // Terminate Vision worker before booting Tesseract WASM to avoid iOS Jetsam kills
    terminateVisionWorker();
    const { runOcr } = await loadOcrModule();
    return runOcr(
      file,
      (progress) =>
        onProgress?.({ message: `Lese Text… ${Math.round(progress * 100)} %`, progress }),
      includeRussian
    );
  });
}

/**
 * Beendet Vision- und OCR-Worker sofort, um RAM (insb. auf iOS Safari) freizugeben.
 */
export async function releaseMlResources(): Promise<void> {
  terminateVisionWorker();
  await terminateOcrIfLoaded();
}
