/// <reference lib="webworker" />

import type * as OrtModule from 'onnxruntime-web';
import * as ortWasm from 'onnxruntime-web/wasm';
import { DEFAULT_ENABLED_PACKS, getVisionFoodsByPacks } from '../catalog/foods.ts';
import { fetchModelWithCache } from './cache.ts';
import type {
  ExecutionBackend,
  FoodEmbeddingsFile,
  FoodPackId,
  VisionCandidate,
  VisionModelVariant,
} from '../../types/index.ts';

const MODEL_URLS: Record<VisionModelVariant, { key: string; url: string }> = {
  fp32: {
    key: 'mobileclip2-s0-vision-fp32.onnx',
    url: 'https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx/resolve/main/vision_model.onnx',
  },
  int8: {
    key: 'mobileclip2-s0-vision-int8.onnx',
    url: 'https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx/resolve/main/vision_model_quantized.onnx',
  },
};

const EMBEDDINGS_URL = '/models/food-embeddings.json';
const SOFTMAX_LOGIT_SCALE = 20;

export type VisionWorkerRequest =
  | {
      type: 'infer';
      requestId: number;
      backend: ExecutionBackend;
      variant: VisionModelVariant;
      chwBuffer: ArrayBuffer;
      imageSize: number;
      enabledPacks?: FoodPackId[];
      silentProgress?: boolean;
    }
  | {
      type: 'dispose';
    };

export type VisionWorkerResponse =
  | {
      type: 'progress';
      requestId: number;
      stage: 'download' | 'vision';
      message: string;
      progress?: number;
    }
  | {
      type: 'result';
      requestId: number;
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
      inferenceMs: number;
    }
  | {
      type: 'error';
      requestId: number;
      message: string;
    }
  | {
      type: 'disposed';
    };

let embeddingsPromise: Promise<FoodEmbeddingsFile> | null = null;
let currentSession: OrtModule.InferenceSession | null = null;
let currentOrt: typeof OrtModule = ortWasm;
let currentKey: string | null = null;
let currentBackend: ExecutionBackend | null = null;
let queue: Promise<void> = Promise.resolve();
const configuredOrts = new WeakSet<object>();

function isIosUserAgent(): boolean {
  const ua = typeof self.navigator !== 'undefined' ? self.navigator.userAgent : '';
  return /iPad|iPhone|iPod/i.test(ua);
}

function configureOrt(ortInstance: typeof OrtModule): void {
  if (configuredOrts.has(ortInstance)) return;
  const isIos = isIosUserAgent();
  const canThread = !isIos && self.crossOriginIsolated === true;

  ortInstance.env.wasm.wasmPaths = '/ort/';
  ortInstance.env.wasm.simd = true;
  ortInstance.env.wasm.proxy = false;
  ortInstance.env.wasm.numThreads = canThread
    ? Math.min(4, self.navigator.hardwareConcurrency || 2)
    : 1;

  configuredOrts.add(ortInstance);
}

async function loadEmbeddings(): Promise<FoodEmbeddingsFile> {
  if (!embeddingsPromise) {
    embeddingsPromise = fetch(EMBEDDINGS_URL).then(async (resp) => {
      if (!resp.ok) {
        throw new Error(`Embeddings konnten nicht geladen werden (HTTP ${resp.status}).`);
      }
      return (await resp.json()) as FoodEmbeddingsFile;
    }).catch((err) => {
      embeddingsPromise = null;
      throw err;
    });
  }
  return embeddingsPromise;
}

async function releaseSession(): Promise<void> {
  if (!currentSession) return;
  const session = currentSession;
  currentSession = null;
  currentKey = null;
  currentBackend = null;
  try {
    await session.release();
  } catch {
    // Ignore release errors
  }
}

function hasWebGpuInWorker(): boolean {
  return (
    typeof self.navigator !== 'undefined' &&
    'gpu' in self.navigator &&
    Boolean((self.navigator as Navigator & { gpu?: unknown }).gpu)
  );
}

async function ensureSession(
  requestId: number,
  variant: VisionModelVariant,
  backend: ExecutionBackend,
  silentProgress = false
): Promise<{
  ortInstance: typeof OrtModule;
  session: OrtModule.InferenceSession;
  actualBackend: ExecutionBackend;
  fallbackReason?: string;
  fromCache: boolean;
  modelDownloadMs: number;
  isColdStart: boolean;
}> {
  configureOrt(ortWasm);

  const desiredKey = `${variant}:${backend}`;
  if (currentSession && currentKey === desiredKey && currentBackend) {
    return {
      ortInstance: currentOrt,
      session: currentSession,
      actualBackend: currentBackend,
      fromCache: true,
      modelDownloadMs: 0,
      isColdStart: false,
    };
  }

  // Always release previous session to stay within iOS Jetsam limits
  await releaseSession();

  const modelSpec = MODEL_URLS[variant];
  let lastProgressPct = -1;
  let lastProgressAt = 0;
  const { buffer, fromCache, downloadMs } = await fetchModelWithCache(
    modelSpec.key,
    modelSpec.url,
    (loaded, total) => {
      if (silentProgress) return;
      const ratio = total && total > 0 ? Math.min(1, loaded / total) : undefined;
      const pct = ratio !== undefined ? Math.floor(ratio * 100) : -1;
      const now = performance.now();
      const shouldEmit = ratio !== undefined ? pct !== lastProgressPct : now - lastProgressAt >= 200;
      if (shouldEmit) {
        lastProgressPct = pct;
        lastProgressAt = now;
        const mbLoaded = (loaded / (1024 * 1024)).toFixed(1).replace('.', ',');
        const mbTotal = total ? ` / ${(total / (1024 * 1024)).toFixed(1).replace('.', ',')} MB` : ' MB';
        post({
          type: 'progress',
          requestId,
          stage: 'download',
          message: `Lade Vision-Modell (${variant.toUpperCase()}): ${mbLoaded}${mbTotal}`,
          progress: ratio,
        });
      }
    }
  );

  if (!silentProgress) {
    post({
      type: 'progress',
      requestId,
      stage: 'vision',
      message: `Initialisiere Vision-Modell (${variant.toUpperCase()})…`,
    });
  }

  let ortInstance: typeof OrtModule = ortWasm;
  let actualBackend: ExecutionBackend = backend;
  let fallbackReason: string | undefined;
  let session: OrtModule.InferenceSession;

  if (backend === 'webgpu') {
    if (!hasWebGpuInWorker()) {
      actualBackend = 'wasm';
      fallbackReason = 'WebGPU in diesem Browser/Worker nicht verfügbar – Fallback auf WASM.';
      session = await ortWasm.InferenceSession.create(buffer, {
        executionProviders: ['wasm'],
      });
    } else {
      try {
        const ortWebGpu = await import('onnxruntime-web/webgpu');
        configureOrt(ortWebGpu);
        session = await ortWebGpu.InferenceSession.create(buffer, {
          executionProviders: ['webgpu'],
        });
        ortInstance = ortWebGpu;
      } catch (err) {
        actualBackend = 'wasm';
        fallbackReason =
          err instanceof Error
            ? `WebGPU-Initialisierung fehlgeschlagen (${err.message}) – Fallback auf WASM.`
            : 'WebGPU-Initialisierung fehlgeschlagen – Fallback auf WASM.';
        session = await ortWasm.InferenceSession.create(buffer, {
          executionProviders: ['wasm'],
        });
      }
    }
  } else {
    session = await ortWasm.InferenceSession.create(buffer, {
      executionProviders: ['wasm'],
    });
  }

  currentOrt = ortInstance;
  currentSession = session;
  currentBackend = actualBackend;
  currentKey = `${variant}:${actualBackend}`;

  return {
    ortInstance,
    session,
    actualBackend,
    fallbackReason,
    fromCache,
    modelDownloadMs: downloadMs,
    isColdStart: true,
  };
}

function l2Normalize(vec: ArrayLike<number>): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i] ?? 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = (vec[i] ?? 0) / norm;
  }
  return out;
}

function dot(a: Float32Array, b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return sum;
}

function softmax(values: number[], scale: number): number[] {
  if (values.length === 0) return [];
  let maxLogit = -Infinity;
  for (const v of values) {
    const l = v * scale;
    if (l > maxLogit) maxLogit = l;
  }
  const exps = values.map((v) => Math.exp(v * scale - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

function post(message: VisionWorkerResponse): void {
  self.postMessage(message);
}

async function handleMessage(msg: VisionWorkerRequest): Promise<void> {
  if (msg.type === 'dispose') {
    await releaseSession();
    post({ type: 'disposed' });
    return;
  }

  if (msg.type !== 'infer') return;

  const {
    requestId,
    backend,
    variant,
    chwBuffer,
    imageSize,
    enabledPacks,
    silentProgress = false,
  } = msg;

  try {
    const totalInitStart = performance.now();
    const embeddings = await loadEmbeddings();

    const desiredKey = `${variant}:${backend}`;
    const needsSessionInit = !(currentSession && currentKey === desiredKey && currentBackend);
    if (!silentProgress && needsSessionInit) {
      post({
        type: 'progress',
        requestId,
        stage: 'vision',
        message: 'Initialisiere Vision-Modell…',
      });
    }

    const {
      ortInstance,
      session,
      actualBackend,
      fallbackReason,
      fromCache,
      modelDownloadMs,
      isColdStart,
    } = await ensureSession(requestId, variant, backend, silentProgress);

    const initElapsedMs = Math.max(0, Math.round(performance.now() - totalInitStart - modelDownloadMs));

    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    if (!inputName || !outputName) {
      throw new Error('ONNX-Session besitzt keine gültigen Input-/Output-Tensoren.');
    }

    const inputData = new Float32Array(chwBuffer);
    const inputTensor = new ortInstance.Tensor('float32', inputData, [1, 3, imageSize, imageSize]);

    const inferStart = performance.now();
    let outputs: OrtModule.InferenceSession.OnnxValueMapType | null = null;
    let embedding: Float32Array;

    try {
      outputs = await session.run({ [inputName]: inputTensor });
      const outputTensor = outputs[outputName];
      if (!outputTensor) {
        throw new Error(`Output-Tensor "${outputName}" fehlt im Ergebnis.`);
      }
      const rawOutput = outputTensor.data as ArrayLike<number> | undefined;
      if (
        !rawOutput ||
        typeof rawOutput.length !== 'number' ||
        rawOutput.length < embeddings.dimension
      ) {
        const actualLength =
          rawOutput && typeof rawOutput.length === 'number' ? rawOutput.length : 0;
        throw new Error(
          `Output-Tensor "${outputName}" hat ungültige Länge (${actualLength} < ${embeddings.dimension}).`
        );
      }
      embedding = l2Normalize(rawOutput);
    } finally {
      inputTensor.dispose();
      if (outputs) {
        for (const tensor of Object.values(outputs)) {
          if (tensor && typeof tensor.dispose === 'function') {
            tensor.dispose();
          }
        }
      }
    }

    const inferenceMs = Math.round(performance.now() - inferStart);

    const labelSimilarity = Math.round(dot(embedding, embeddings.labelAnchor) * 10000) / 10000;
    const foodSimilarity = Math.round(dot(embedding, embeddings.foodAnchor) * 10000) / 10000;

    const activeFoods = getVisionFoodsByPacks(enabledPacks ?? DEFAULT_ENABLED_PACKS);
    const rawSims: { food: (typeof activeFoods)[number]; similarity: number }[] = [];
    for (const food of activeFoods) {
      const vec = embeddings.items[food.id];
      if (!vec) continue;
      rawSims.push({ food, similarity: dot(embedding, vec) });
    }

    const probs = softmax(
      rawSims.map((item) => item.similarity),
      SOFTMAX_LOGIT_SCALE
    );

    const candidates: VisionCandidate[] = rawSims
      .map((item, idx) => ({
        foodId: item.food.id,
        nameDe: item.food.nameDe,
        category: item.food.category,
        similarity: Math.round(item.similarity * 10000) / 10000,
        confidence: Math.round((probs[idx] ?? 0) * 10000) / 10000,
        khPer100g: item.food.khPer100g,
      }))
      .sort((a, b) => b.similarity - a.similarity);

    post({
      type: 'result',
      requestId,
      candidates,
      anchorScores: {
        labelSimilarity,
        foodSimilarity,
      },
      actualBackend,
      fallbackReason,
      fromCache,
      modelDownloadMs,
      coldStartMs: isColdStart ? initElapsedMs : undefined,
      warmStartMs: isColdStart ? undefined : 0,
      inferenceMs,
    });
  } catch (err) {
    post({
      type: 'error',
      requestId,
      message: err instanceof Error ? err.message : 'Unbekannter Vision-Worker-Fehler.',
    });
  }
}

self.addEventListener('message', (event: MessageEvent<VisionWorkerRequest>) => {
  const msg = event.data;
  queue = queue
    .then(() => handleMessage(msg))
    .catch(() => {
      // Keep worker queue alive after unexpected errors
    });
});
