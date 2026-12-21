import type {
  AnalysisMode,
  BarcodeResult,
  BenchmarkRun,
  ExecutionBackend,
  FoodPackId,
  OcrNutritionResult,
  PrecheckResult,
  RouteTarget,
  VisionCandidate,
  VisionModelVariant,
} from '../../types/index.ts';
import { DEFAULT_ENABLED_PACKS, normalizeEnabledPacks } from '../catalog/foods.ts';
import { markInferenceEnd, markInferenceStart, recordBenchmark } from '../observability/diagnostics.ts';
import { startSpan } from '../observability/spans.ts';
import { runPrecheck } from './precheck.ts';
import { prepareVisionModel, runLiveVisionFrame, runVision, terminateVisionWorker } from './vision.ts';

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

export function runExclusiveLiveFrame(...args: Parameters<typeof runLiveVisionFrame>) {
  return enqueuePreemptibleMl(
    () => runLiveVisionFrame(...args),
    () => null
  );
}

function runExclusiveVision(
  file: Blob,
  options: { variant: VisionModelVariant; backend: ExecutionBackend; enabledPacks: FoodPackId[] },
  onProgress?: (p: AnalysisProgress) => void
) {
  return enqueueExclusiveMl(async () => {
    // Never keep OCR and Vision WASM heaps alive simultaneously on iOS Safari
    await terminateOcrIfLoaded();
    return runVision(file, options, (vp) => onProgress?.(vp));
  });
}

function runExclusiveOcr(
  file: Blob,
  includeRussian: boolean,
  onProgress?: (p: AnalysisProgress) => void
): Promise<OcrNutritionResult> {
  ocrRequests += 1;
  if (preemptibleRunning) terminateVisionWorker();
  return enqueueExclusiveMl(async () => {
    // Terminate Vision worker before booting Tesseract WASM to avoid iOS Jetsam kills
    terminateVisionWorker();
    const { runOcr } = await loadOcrModule();
    return runOcr(
      file,
      (p) =>
        onProgress?.({
          stage: 'ocr',
          message: `Lese Text… ${Math.round(p * 100)} %`,
          progress: p,
        }),
      includeRussian
    );
  });
}

const ANCHOR_LABEL_MARGIN = 0.03;

export interface AnalysisOptions {
  mode: AnalysisMode;
  visionVariant: VisionModelVariant;
  backend: ExecutionBackend;
  enabledPacks?: FoodPackId[];
  ocrRussian?: boolean;
}

export interface AnalysisProgress {
  stage: 'barcode' | 'precheck' | 'download' | 'ocr' | 'vision' | 'done';
  message: string;
  progress?: number;
}

export interface AnalysisResult {
  route: RouteTarget;
  precheck: PrecheckResult;
  barcode?: BarcodeResult;
  ocr?: OcrNutritionResult;
  vision?: VisionCandidate[];
  benchmark: BenchmarkRun;
}

function createBenchmarkId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeSyntheticPrecheck(
  recommendedRoute: RouteTarget,
  reason: string,
  elapsedMs = 0,
  barcodeDetected?: string
): PrecheckResult {
  return {
    recommendedRoute,
    labelScore: recommendedRoute === 'food' ? 0 : 1,
    isGrayZone: false,
    reason,
    signals: {
      edgeDensity: 0,
      meanSaturation: 0,
      projectionPeriodicity: 0,
      blobUniformity: 0,
    },
    barcodeDetected,
    elapsedMs,
  };
}

async function readImageDimensions(file: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return { width: bitmap.width, height: bitmap.height };
      } finally {
        bitmap.close();
      }
    } catch {
      return { width: 0, height: 0 };
    }
  }
  return { width: 0, height: 0 };
}

/**
 * Haupt-Analyse-Pipeline mit iOS-sicherer Kaskade:
 * - auto: Barcode -> Canvas-Precheck -> (klares Label: OCR | klares Food: Vision | Grauzone: Vision-Anchor -> ggf. OCR)
 * - label: Barcode -> OCR
 * - food: Vision
 */
export async function analyzeImage(
  file: Blob,
  options: AnalysisOptions,
  onProgress?: (p: AnalysisProgress) => void
): Promise<AnalysisResult> {
  const startedAt = performance.now();
  const enabledPacks = normalizeEnabledPacks(options.enabledPacks ?? DEFAULT_ENABLED_PACKS);
  const includeRussian = options.ocrRussian ?? false;
  const label = `analyze:${options.mode}:${options.visionVariant}:${options.backend}`;
  const crashToken = markInferenceStart(label);
  const totalSpan = startSpan('pipeline.total', {
    mode: options.mode,
    variant: options.visionVariant,
    backend: options.backend,
  });

  let route: RouteTarget = options.mode === 'food' ? 'food' : 'label';
  let actualBackend: ExecutionBackend = options.backend;
  let modelVariant: VisionModelVariant | undefined =
    options.mode === 'food' ? options.visionVariant : undefined;
  let modelDownloadMs: number | undefined;
  let coldStartMs: number | undefined;
  let warmStartMs: number | undefined;
  let preprocessMs = 0;
  let inferenceMs = 0;
  let imageWidth = 0;
  let imageHeight = 0;
  const notes: string[] = [];

  try {
    let barcode: BarcodeResult | undefined;
    let ocr: OcrNutritionResult | undefined;
    let vision: VisionCandidate[] | undefined;
    let precheck: PrecheckResult;

    // ─── MODE: FOOD ──────────────────────────────────────────────────────────
    if (options.mode === 'food') {
      onProgress?.({ stage: 'vision', message: 'Erkenne Lebensmittel…' });
      const visionSpan = startSpan('pipeline.vision', {
        variant: options.visionVariant,
        backend: options.backend,
      });
      const vRes = await runExclusiveVision(
        file,
        { variant: options.visionVariant, backend: options.backend, enabledPacks },
        onProgress
      ).finally(() => visionSpan.end());

      route = 'food';
      vision = vRes.candidates;
      actualBackend = vRes.actualBackend;
      modelVariant = options.visionVariant;
      modelDownloadMs = vRes.modelDownloadMs || undefined;
      coldStartMs = vRes.coldStartMs;
      warmStartMs = vRes.warmStartMs;
      preprocessMs = vRes.preprocessMs;
      inferenceMs = vRes.inferenceMs;
      imageWidth = vRes.imageWidth;
      imageHeight = vRes.imageHeight;
      if (vRes.fallbackReason) notes.push(vRes.fallbackReason);
      if (vRes.fromCache) notes.push('Modell aus Cache');

      precheck = {
        ...makeSyntheticPrecheck('food', 'Manuell als loses Lebensmittel analysiert.'),
        anchorScores: vRes.anchorScores,
      };
    } else {
      // ─── MODE: AUTO or LABEL (Barcode Pre-Check first) ─────────────────────
      onProgress?.({ stage: 'barcode', message: 'Suche nach Barcode…' });
      const barcodeStart = performance.now();
      const barcodeSpan = startSpan('pipeline.barcode');
      const { scanBarcodeAndLookup } = await import('./barcode.ts');
      const barcodeHit = await scanBarcodeAndLookup(file).finally(() => barcodeSpan.end());
      const barcodeElapsed = Math.round(performance.now() - barcodeStart);

      if (barcodeHit) {
        barcode = barcodeHit;
        if (barcodeHit.khPer100g !== undefined) {
          route = 'barcode';
          inferenceMs = barcodeElapsed;
          const dims = await readImageDimensions(file);
          imageWidth = dims.width;
          imageHeight = dims.height;
          precheck = makeSyntheticPrecheck(
            'barcode',
            `Barcode erkannt (${barcodeHit.barcode}) – Daten aus Open Food Facts.`,
            barcodeElapsed,
            barcodeHit.barcode
          );
          notes.push(`Barcode ${barcodeHit.barcode} (${barcodeHit.source})`);

          const benchmark: BenchmarkRun = {
            id: createBenchmarkId(),
            timestamp: new Date().toISOString(),
            route,
            requestedMode: options.mode,
            backend: actualBackend,
            preprocessMs,
            inferenceMs,
            totalMs: Math.round(performance.now() - startedAt),
            imageWidth,
            imageHeight,
            notes: notes.join(' · ') || undefined,
          };
          recordBenchmark(benchmark);
          totalSpan.end({ route, barcode: barcodeHit.barcode, source: barcodeHit.source });
          onProgress?.({ stage: 'done', message: 'Fertig!', progress: 1 });
          return { route, precheck, barcode, benchmark };
        }
        notes.push(`Barcode ${barcodeHit.barcode} erkannt (${barcodeHit.source})`);
      }

      if (options.mode === 'label') {
        onProgress?.({ stage: 'ocr', message: 'Lese Nährwerttabelle…', progress: 0 });
        precheck = makeSyntheticPrecheck(
          'label',
          'Manuell als Etikett / Nährwerttabelle analysiert.',
          barcodeElapsed,
          barcode?.barcode
        );
        const ocrSpan = startSpan('pipeline.ocr', { includeRussian });
        ocr = await runExclusiveOcr(file, includeRussian, onProgress).finally(() => ocrSpan.end());
        if (includeRussian) notes.push('OCR: deu+eng+rus');
        route = 'label';
        inferenceMs = ocr.elapsedMs;
        const dims = await readImageDimensions(file);
        imageWidth = dims.width;
        imageHeight = dims.height;
      } else {
        // ─── MODE: AUTO (Heuristic + optional Anchor check) ─────────────────
        onProgress?.({ stage: 'precheck', message: 'Prüfe Bildtyp…' });
        const precheckSpan = startSpan('pipeline.precheck');
        precheck = await runPrecheck(file).finally(() => precheckSpan.end());
        if (barcode?.barcode) {
          precheck.barcodeDetected = barcode.barcode;
        }
        preprocessMs = precheck.elapsedMs;

        if (!precheck.isGrayZone && precheck.recommendedRoute === 'label') {
          onProgress?.({ stage: 'ocr', message: 'Lese Nährwerttabelle…', progress: 0 });
          const ocrSpan = startSpan('pipeline.ocr', { includeRussian });
          ocr = await runExclusiveOcr(file, includeRussian, onProgress).finally(() => ocrSpan.end());
          if (includeRussian) notes.push('OCR: deu+eng+rus');
          route = 'label';
          inferenceMs = ocr.elapsedMs;
          const dims = await readImageDimensions(file);
          imageWidth = dims.width;
          imageHeight = dims.height;
          notes.push(`Precheck label (${precheck.labelScore})`);
        } else {
          // Clear food OR gray zone -> run Vision (reuses embeddings for anchor check)
          onProgress?.({ stage: 'vision', message: 'Erkenne Lebensmittel…' });
          const visionSpan = startSpan('pipeline.vision', {
            variant: options.visionVariant,
            backend: options.backend,
          });
          const vRes = await runExclusiveVision(
            file,
            { variant: options.visionVariant, backend: options.backend, enabledPacks },
            onProgress
          ).finally(() => visionSpan.end());

          actualBackend = vRes.actualBackend;
          modelVariant = options.visionVariant;
          modelDownloadMs = vRes.modelDownloadMs || undefined;
          coldStartMs = vRes.coldStartMs;
          warmStartMs = vRes.warmStartMs;
          preprocessMs += vRes.preprocessMs;
          inferenceMs = vRes.inferenceMs;
          imageWidth = vRes.imageWidth;
          imageHeight = vRes.imageHeight;
          precheck.anchorScores = vRes.anchorScores;
          if (vRes.fallbackReason) notes.push(vRes.fallbackReason);
          if (vRes.fromCache) notes.push('Modell aus Cache');

          const labelWinsAnchor =
            precheck.isGrayZone &&
            vRes.anchorScores.labelSimilarity >
              vRes.anchorScores.foodSimilarity + ANCHOR_LABEL_MARGIN;

          if (labelWinsAnchor) {
            notes.push(
              `Grauzone → Anchor wählt Etikett (${vRes.anchorScores.labelSimilarity.toFixed(
                3
              )} vs ${vRes.anchorScores.foodSimilarity.toFixed(3)})`
            );
            precheck.recommendedRoute = 'label';
            precheck.reason =
              'Grauzone durch Vision-Anchor als Nährwert-Etikett eingestuft.';
            onProgress?.({ stage: 'ocr', message: 'Lese Nährwerttabelle…', progress: 0 });
            try {
              const ocrSpan = startSpan('pipeline.ocr', { includeRussian, fromGrayZone: true });
              ocr = await runExclusiveOcr(file, includeRussian, onProgress).finally(() =>
                ocrSpan.end()
              );
              if (includeRussian) notes.push('OCR: deu+eng+rus');
              route = 'label';
              inferenceMs += ocr.elapsedMs;
              vision = vRes.candidates;
            } catch (ocrErr) {
              const reason =
                ocrErr instanceof Error ? ocrErr.message : 'Unbekannter OCR-Fehler';
              notes.push(`OCR fehlgeschlagen (${reason}) – Fallback auf Vision-Kandidaten`);
              precheck.recommendedRoute = 'food';
              precheck.reason =
                'OCR nach Grauzonen-Prüfung fehlgeschlagen – zeige Vision-Kandidaten als Fallback.';
              route = 'food';
              vision = vRes.candidates;
            }
          } else {
            if (precheck.isGrayZone) {
              notes.push(
                `Grauzone → Anchor wählt Essen (${vRes.anchorScores.foodSimilarity.toFixed(
                  3
                )} vs ${vRes.anchorScores.labelSimilarity.toFixed(3)})`
              );
              precheck.recommendedRoute = 'food';
              precheck.reason =
                'Grauzone durch Vision-Anchor als Lebensmittel eingestuft.';
            } else {
              notes.push(`Precheck food (${precheck.labelScore})`);
            }
            route = 'food';
            vision = vRes.candidates;
          }
        }
      }
    }

    const benchmark: BenchmarkRun = {
      id: createBenchmarkId(),
      timestamp: new Date().toISOString(),
      route,
      requestedMode: options.mode,
      backend: actualBackend,
      modelVariant,
      modelDownloadMs,
      coldStartMs,
      warmStartMs,
      preprocessMs,
      inferenceMs,
      totalMs: Math.round(performance.now() - startedAt),
      imageWidth,
      imageHeight,
      notes: notes.length > 0 ? notes.join(' · ') : undefined,
    };

    recordBenchmark(benchmark);
    totalSpan.end({ route, backend: actualBackend });
    onProgress?.({ stage: 'done', message: 'Fertig!', progress: 1 });

    return {
      route,
      precheck,
      barcode,
      ocr,
      vision,
      benchmark,
    };
  } catch (err) {
    const benchmark: BenchmarkRun = {
      id: createBenchmarkId(),
      timestamp: new Date().toISOString(),
      route,
      requestedMode: options.mode,
      backend: actualBackend,
      modelVariant,
      modelDownloadMs,
      coldStartMs,
      warmStartMs,
      preprocessMs,
      inferenceMs,
      totalMs: Math.round(performance.now() - startedAt),
      imageWidth,
      imageHeight,
      notes: notes.length > 0 ? notes.join(' · ') : undefined,
      error: err instanceof Error ? err.message : 'Unbekannter Analysefehler',
    };
    recordBenchmark(benchmark);
    totalSpan.end({
      route,
      backend: actualBackend,
      error: err instanceof Error ? err.message : 'Unbekannter Analysefehler',
    });
    throw err;
  } finally {
    markInferenceEnd(crashToken);
  }
}

/**
 * Beendet Vision- und OCR-Worker sofort, um RAM (insb. auf iOS Safari) freizugeben.
 */
export async function releaseMlResources(): Promise<void> {
  terminateVisionWorker();
  await terminateOcrIfLoaded();
}
