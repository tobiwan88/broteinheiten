import type {
  ExecutionBackend,
  FoodPackId,
  VisionCandidate,
  VisionModelVariant,
} from '../../types/index.ts';
import { startSpan } from '../observability/spans.ts';
import { decodeImage, releaseCanvas } from './image.ts';
import type {
  VisionWorkerRequest,
  VisionWorkerResponse,
} from './vision.worker.ts';

// Official Apple MobileCLIP2-S0 preprocess_cfg (timm/MobileCLIP2-S0-OpenCLIP):
// raw RGB in [0, 1] without ImageNet mean/std subtraction.
const IMAGE_SIZE = 256;

// Real-world MobileCLIP2-S0 FP32 benchmark gap (cosine similarity):
// - Real food Top-1: min 0.2393, median 0.2926, max 0.3802
// - Non-food (mug, desk, hand, table) Top-1: min 0.1043, median 0.1168, max 0.1343
// Threshold sits comfortably inside the 0.105 separation gap.
export const MIN_FOOD_COSINE_SCORE = 0.175;

/**
 * Returns true if the top vision candidate meets the minimum cosine similarity
 * required to be treated as food rather than background/non-food clutter.
 */
export function isLikelyFood(candidates: readonly VisionCandidate[]): boolean {
  return Boolean(candidates[0] && candidates[0].similarity >= MIN_FOOD_COSINE_SCORE);
}

export interface VisionProgress {
  stage: 'download' | 'vision';
  message: string;
  progress?: number;
}

export interface VisionInferenceResult {
  candidates: VisionCandidate[];
  anchorScores: {
    labelSimilarity: number;
    foodSimilarity: number;
  };
  actualBackend: ExecutionBackend;
  fallbackReason?: string;
  fromCache: boolean;
  modelDownloadMs: number;
  coldStartMs?: number;
  warmStartMs?: number;
  preprocessMs: number;
  inferenceMs: number;
  imageWidth: number;
  imageHeight: number;
}

export interface LiveVisionOptions {
  variant: VisionModelVariant;
  backend: ExecutionBackend;
  enabledPacks?: FoodPackId[];
}

export interface LiveVisionResult {
  candidates: VisionCandidate[];
  labelSimilarity: number;
  foodSimilarity: number;
  inferenceMs: number;
}

type PendingRequest = {
  reject: (err: Error) => void;
  onProgress?: (p: VisionProgress) => void;
} & (
  | { prepared: () => void }
  | { resolve: (value: Omit<VisionInferenceResult, 'preprocessMs' | 'imageWidth' | 'imageHeight'>) => void }
);

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();
let liveCanvas: HTMLCanvasElement | null = null;
let liveCtx: CanvasRenderingContext2D | null = null;

function rejectAllPending(reason: string): void {
  for (const req of pending.values()) {
    req.reject(new Error(reason));
  }
  pending.clear();
}

function getOrCreateWorker(): Worker {
  if (worker) return worker;

  const instance = new Worker(new URL('./vision.worker.ts', import.meta.url), {
    type: 'module',
  });

  instance.addEventListener('message', (event: MessageEvent<VisionWorkerResponse>) => {
    const msg = event.data;
    const req = pending.get(msg.requestId);
    if (!req) return;

    if (msg.type === 'progress') {
      req.onProgress?.({
        stage: msg.stage,
        message: msg.message,
        progress: msg.progress,
      });
      return;
    }

    pending.delete(msg.requestId);

    if (msg.type === 'error') {
      req.reject(new Error(msg.message));
      return;
    }

    if ('prepared' in req) {
      if (msg.type === 'prepared') req.prepared();
      else req.reject(new Error('Unexpected inference response'));
      return;
    }
    if (msg.type !== 'result') {
      req.reject(new Error('Unexpected preparation response'));
      return;
    }

    req.resolve({
      candidates: msg.candidates,
      anchorScores: msg.anchorScores,
      actualBackend: msg.actualBackend,
      fallbackReason: msg.fallbackReason,
      fromCache: msg.fromCache,
      modelDownloadMs: msg.modelDownloadMs,
      coldStartMs: msg.coldStartMs,
      warmStartMs: msg.warmStartMs,
      inferenceMs: msg.inferenceMs,
    });
  });

  instance.addEventListener('error', (event) => {
    if (worker === instance) {
      worker = null;
      rejectAllPending(event.message || 'Vision-Worker abgestürzt.');
    }
    instance.terminate();
  });

  instance.addEventListener('messageerror', () => {
    if (worker === instance) {
      worker = null;
      rejectAllPending('Vision-Worker-Nachricht konnte nicht deserialisiert werden.');
    }
    instance.terminate();
  });

  worker = instance;
  return instance;
}

export function prepareVisionModel(onProgress: (progress: number) => void): Promise<void> {
  const instance = getOrCreateWorker();
  const requestId = nextRequestId++;
  return new Promise((prepared, reject) => {
    pending.set(requestId, {
      prepared,
      reject,
      onProgress: ({ progress }) => onProgress(progress ?? 0),
    });
    instance.postMessage({ type: 'prepare', requestId } satisfies VisionWorkerRequest);
  });
}

function rgbaToChwBuffer(data: Uint8ClampedArray): ArrayBuffer {
  const channelSize = IMAGE_SIZE * IMAGE_SIZE;
  const chwBuffer = new ArrayBuffer(3 * channelSize * 4);
  const chw = new Float32Array(chwBuffer);

  // MobileCLIP2-S0 expects raw RGB in [0, 1] without ImageNet mean/std subtraction
  for (let i = 0; i < channelSize; i++) {
    const p = i * 4;
    chw[i] = (data[p] ?? 0) / 255;
    chw[channelSize + i] = (data[p + 1] ?? 0) / 255;
    chw[2 * channelSize + i] = (data[p + 2] ?? 0) / 255;
  }

  return chwBuffer;
}

function getLiveCanvasContext(): CanvasRenderingContext2D | null {
  if (!liveCanvas) {
    liveCanvas = document.createElement('canvas');
  }
  if (liveCanvas.width !== IMAGE_SIZE || liveCanvas.height !== IMAGE_SIZE) {
    liveCanvas.width = IMAGE_SIZE;
    liveCanvas.height = IMAGE_SIZE;
    liveCtx = null;
  }
  if (!liveCtx) {
    liveCtx = liveCanvas.getContext('2d', { willReadFrequently: true });
  }
  return liveCtx;
}

/**
 * 256×256 Center-Crop → RGB CHW Float32 Rohpixel im Bereich [0, 1] (MobileCLIP2-S0).
 * Gibt ImageBitmap & Canvas sofort für iOS Safari frei.
 */
async function preprocessImageToChw(file: Blob): Promise<{
  chwBuffer: ArrayBuffer;
  imageWidth: number;
  imageHeight: number;
}> {
  const canvas = document.createElement('canvas');
  canvas.width = IMAGE_SIZE;
  canvas.height = IMAGE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('2D Canvas-Kontext nicht verfügbar.');
  }

  let decoded = null;
  try {
    decoded = await decodeImage(file);
    const minDim = Math.min(decoded.width, decoded.height);
    const sx = (decoded.width - minDim) / 2;
    const sy = (decoded.height - minDim) / 2;
    ctx.drawImage(decoded.source, sx, sy, minDim, minDim, 0, 0, IMAGE_SIZE, IMAGE_SIZE);

    const { data } = ctx.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    const chwBuffer = rgbaToChwBuffer(data);

    return { chwBuffer, imageWidth: decoded.width, imageHeight: decoded.height };
  } finally {
    decoded?.dispose();
    releaseCanvas(canvas);
  }
}

export async function runVision(
  file: Blob,
  options: {
    variant: VisionModelVariant;
    backend: ExecutionBackend;
    enabledPacks?: FoodPackId[];
  },
  onProgress?: (p: VisionProgress) => void
): Promise<VisionInferenceResult> {
  const prepStart = performance.now();
  const { chwBuffer, imageWidth, imageHeight } = await preprocessImageToChw(file);
  const preprocessMs = Math.round(performance.now() - prepStart);

  const w = getOrCreateWorker();
  const requestId = nextRequestId++;

  const workerResult = await new Promise<
    Omit<VisionInferenceResult, 'preprocessMs' | 'imageWidth' | 'imageHeight'>
  >((resolve, reject) => {
    pending.set(requestId, { resolve, reject, onProgress });
    const message: VisionWorkerRequest = {
      type: 'infer',
      requestId,
      backend: options.backend,
      variant: options.variant,
      chwBuffer,
      imageSize: IMAGE_SIZE,
      enabledPacks: options.enabledPacks,
    };
    // Zero-copy transfer of the 786 KB CHW Float32 tensor buffer
    w.postMessage(message, [chwBuffer]);
  });

  return {
    ...workerResult,
    preprocessMs,
    imageWidth,
    imageHeight,
  };
}

/**
 * Führt eine leichtgewichtige Live-Klassifikation direkt auf einem <video>-Frame aus.
 * Überspringt den Frame sofort (`null`), wenn bereits ein Worker-Request läuft.
 * Schreibt weder Benchmarks noch Crash-Marker.
 */
export async function runLiveVisionFrame(
  video: HTMLVideoElement,
  options: LiveVisionOptions,
  onProgress?: (progress: VisionProgress) => void
): Promise<LiveVisionResult | null> {
  if (pending.size > 0) return null;
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }

  const ctx = getLiveCanvasContext();
  if (!ctx) return null;

  const span = startSpan('vision.live', {
    variant: options.variant,
    backend: options.backend,
  });

  try {
    // Focus on the central 72% square so handheld objects held in front of a webcam
    // aren't drowned out by face/desk/room background.
    const cropDim = Math.round(Math.min(video.videoWidth, video.videoHeight) * 0.72);
    const sx = (video.videoWidth - cropDim) / 2;
    const sy = (video.videoHeight - cropDim) / 2;
    ctx.drawImage(video, sx, sy, cropDim, cropDim, 0, 0, IMAGE_SIZE, IMAGE_SIZE);

    const { data } = ctx.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    const chwBuffer = rgbaToChwBuffer(data);

    const w = getOrCreateWorker();
    const requestId = nextRequestId++;

    const workerResult = await new Promise<
      Omit<VisionInferenceResult, 'preprocessMs' | 'imageWidth' | 'imageHeight'>
    >((resolve, reject) => {
      pending.set(requestId, { resolve, reject, onProgress });
      const message: VisionWorkerRequest = {
        type: 'infer',
        requestId,
        backend: options.backend,
        variant: options.variant,
        chwBuffer,
        imageSize: IMAGE_SIZE,
        enabledPacks: options.enabledPacks,
        silentProgress: !onProgress,
      };
      w.postMessage(message, [chwBuffer]);
    });

    span.end({
      ok: true,
      actualBackend: workerResult.actualBackend,
      fromCache: workerResult.fromCache,
      inferenceMs: workerResult.inferenceMs,
    });

    return {
      candidates: workerResult.candidates,
      labelSimilarity: workerResult.anchorScores.labelSimilarity,
      foodSimilarity: workerResult.anchorScores.foodSimilarity,
      inferenceMs: workerResult.inferenceMs,
    };
  } catch (err) {
    span.end({
      ok: false,
      error: err instanceof Error ? err.message : 'unknown',
    });
    throw err;
  }
}

export function resetLiveVisionCanvas(): void {
  releaseCanvas(liveCanvas);
  liveCtx = null;
  liveCanvas = null;
}

export function terminateVisionWorker(): void {
  if (!worker) return;
  const active = worker;
  worker = null;
  rejectAllPending('Vision-Worker wurde beendet.');
  active.terminate();
}
