import type {
  AnalysisMode,
  BarcodeResult,
  BenchmarkRun,
  ExecutionBackend,
  FoodPackId,
  OcrEngine,
  OcrNutritionResult,
  RouteTarget,
  VisionCandidate,
} from '../../types/index.ts';
import { DEFAULT_ENABLED_PACKS, normalizeEnabledPacks } from '../catalog/foods.ts';
import { createId } from '../id.ts';
import { markInferenceEnd, markInferenceStart, recordBenchmark } from '../observability/diagnostics.ts';
import { startSpan } from '../observability/spans.ts';
import { runExclusiveOcr, runExclusiveVision, type OnProgress } from './exclusive.ts';
import { runPrecheck } from './precheck.ts';

export { releaseMlResources, runExclusiveNumberOcr, type AnalysisProgress } from './exclusive.ts';

const ANCHOR_LABEL_MARGIN = 0.03;

export interface AnalysisOptions {
  mode: AnalysisMode;
  backend: ExecutionBackend;
  enabledPacks?: FoodPackId[];
  ocrRussian?: boolean;
  ocrEngine?: OcrEngine;
  /** Taken moments after the photo; a label reading has to hold in both */
  secondFrame?: Blob;
}

export interface AnalysisResult {
  route: RouteTarget;
  /** Also set next to `ocr` when the barcode had no carb value */
  barcode?: BarcodeResult;
  ocr?: OcrNutritionResult;
  vision?: VisionCandidate[];
}

type Metrics = Omit<BenchmarkRun, 'id' | 'timestamp' | 'totalMs' | 'notes' | 'error'> & {
  startedAt: number;
  notes: string[];
};

function startMetrics(
  route: RouteTarget,
  requestedMode: AnalysisMode,
  backend: ExecutionBackend
): Metrics {
  return {
    route,
    requestedMode,
    backend,
    preprocessMs: 0,
    inferenceMs: 0,
    imageWidth: 0,
    imageHeight: 0,
    startedAt: performance.now(),
    notes: [],
  };
}

function record({ startedAt, notes, ...metrics }: Metrics, error?: unknown): void {
  recordBenchmark({
    ...metrics,
    id: createId('run'),
    timestamp: new Date().toISOString(),
    totalMs: Math.round(performance.now() - startedAt),
    notes: notes.join(' · ') || undefined,
    error: error === undefined ? undefined : error instanceof Error ? error.message : String(error),
  });
}

interface Scan {
  file: Blob;
  options: AnalysisOptions;
  metrics: Metrics;
  onProgress?: OnProgress;
}

async function readBarcode({ file, metrics, onProgress }: Scan): Promise<BarcodeResult | undefined> {
  onProgress?.({ message: 'Suche nach Barcode…' });
  const startedAt = performance.now();
  const span = startSpan('pipeline.barcode');
  try {
    const { scanBarcodeAndLookup } = await import('./barcode.ts');
    const barcode = await scanBarcodeAndLookup(file);
    if (!barcode) return undefined;
    metrics.inferenceMs += Math.round(performance.now() - startedAt);
    metrics.notes.push(`Barcode ${barcode.barcode} (${barcode.source})`);
    return barcode;
  } finally {
    span.end();
  }
}

async function readLabel({ file, options, metrics, onProgress }: Scan): Promise<OcrNutritionResult> {
  const engine = options.ocrEngine ?? 'tesseract';
  const includeRussian = engine === 'tesseract' && (options.ocrRussian ?? false);
  if (engine === 'paddle') metrics.notes.push('OCR: PP-OCR');
  onProgress?.({ message: 'Lese Nährwerttabelle…', progress: 0 });
  const span = startSpan('pipeline.ocr', { engine, includeRussian });
  const ocr = await runExclusiveOcr(
    file,
    { engine, includeRussian },
    onProgress,
    options.secondFrame
  ).finally(() => span.end());
  metrics.inferenceMs += ocr.elapsedMs;
  metrics.ocr = { engine, elapsedMs: ocr.elapsedMs, hasValue: ocr.khPer100g !== undefined };
  if (ocr.modelDownloadMs) metrics.modelDownloadMs = ocr.modelDownloadMs;
  if (ocr.script) metrics.notes.push(`Schrift: ${ocr.script}`);
  metrics.imageWidth = ocr.imageWidth;
  metrics.imageHeight = ocr.imageHeight;
  if (includeRussian) metrics.notes.push('OCR: deu+eng+rus');
  return ocr;
}

async function recognizeFood({ file, options, metrics, onProgress }: Scan) {
  onProgress?.({ message: 'Erkenne Lebensmittel…' });
  const span = startSpan('pipeline.vision', { backend: options.backend });
  const vision = await runExclusiveVision(
    file,
    {
      backend: options.backend,
      enabledPacks: normalizeEnabledPacks(options.enabledPacks ?? DEFAULT_ENABLED_PACKS),
    },
    onProgress
  ).finally(() => span.end());
  metrics.backend = vision.actualBackend;
  metrics.modelDownloadMs = vision.modelDownloadMs || undefined;
  metrics.coldStartMs = vision.coldStartMs;
  metrics.warmStartMs = vision.warmStartMs;
  metrics.preprocessMs += vision.preprocessMs;
  metrics.inferenceMs += vision.inferenceMs;
  metrics.imageWidth = vision.imageWidth;
  metrics.imageHeight = vision.imageHeight;
  if (vision.fallbackReason) metrics.notes.push(vision.fallbackReason);
  if (vision.fromCache) metrics.notes.push('Modell aus Cache');
  return vision;
}

/**
 * iOS-sichere Kaskade:
 * - food: Vision
 * - label: Barcode -> OCR
 * - auto: Barcode -> Canvas-Precheck -> (klares Label: OCR | klares Food: Vision | Grauzone: Vision-Anchor -> ggf. OCR)
 */
async function runCascade(scan: Scan): Promise<AnalysisResult> {
  const { mode } = scan.options;
  const { notes } = scan.metrics;
  if (mode === 'food') {
    return { route: 'food', vision: (await recognizeFood(scan)).candidates };
  }

  const barcode = await readBarcode(scan);
  if (barcode?.khPer100g !== undefined) return { route: 'barcode', barcode };
  if (barcode) {
    // A barcode means packaging: the label may have the values the lookup did not
    try {
      return { route: 'label', barcode, ocr: await readLabel(scan) };
    } catch (err) {
      notes.push(`OCR fehlgeschlagen (${err instanceof Error ? err.message : String(err)})`);
      return { route: 'barcode', barcode };
    }
  }
  if (mode === 'label') return { route: 'label', ocr: await readLabel(scan) };

  scan.onProgress?.({ message: 'Prüfe Bildtyp…' });
  const span = startSpan('pipeline.precheck');
  const precheck = await runPrecheck(scan.file).finally(() => span.end());
  scan.metrics.preprocessMs += precheck.elapsedMs;
  notes.push(`Precheck ${precheck.recommendedRoute} (${precheck.labelScore})`);
  if (!precheck.isGrayZone && precheck.recommendedRoute === 'label') {
    return { route: 'label', ocr: await readLabel(scan) };
  }

  const { candidates, anchorScores } = await recognizeFood(scan);
  if (precheck.isGrayZone) {
    const { labelSimilarity, foodSimilarity } = anchorScores;
    const isLabel = labelSimilarity > foodSimilarity + ANCHOR_LABEL_MARGIN;
    notes.push(
      `Grauzone: ${isLabel ? 'Etikett' : 'Essen'} (${labelSimilarity.toFixed(3)} vs ${foodSimilarity.toFixed(3)})`
    );
    if (isLabel) {
      try {
        return { route: 'label', ocr: await readLabel(scan) };
      } catch (err) {
        notes.push(`OCR fehlgeschlagen (${err instanceof Error ? err.message : String(err)})`);
      }
    }
  }
  return { route: 'food', vision: candidates };
}

export async function analyzeImage(
  file: Blob,
  options: AnalysisOptions,
  onProgress?: OnProgress
): Promise<AnalysisResult> {
  const { mode, backend } = options;
  const metrics = startMetrics(mode === 'food' ? 'food' : 'label', mode, backend);
  // Says after a crash whether the experimental reader was on
  const reader = options.ocrEngine === 'paddle' ? ':paddle' : '';
  const crashToken = markInferenceStart(`analyze:${mode}:${backend}${reader}`);
  const span = startSpan('pipeline.total', { mode, backend });
  try {
    const result = await runCascade({ file, options, metrics, onProgress });
    metrics.route = result.route;
    record(metrics);
    return result;
  } catch (err) {
    record(metrics, err);
    throw err;
  } finally {
    span.end({ route: metrics.route });
    markInferenceEnd(crashToken);
  }
}

/** Looks up a barcode found in the live camera image. */
export async function analyzeBarcode(
  code: string,
  format: string | undefined,
  backend: ExecutionBackend
): Promise<AnalysisResult> {
  const metrics = startMetrics('barcode', 'auto', backend);
  const { lookupBarcode } = await import('./barcode.ts');
  const barcode = await lookupBarcode(code, format);
  metrics.inferenceMs = barcode.lookupMs;
  metrics.notes.push(`Live-Barcode ${barcode.barcode} (${barcode.source})`);
  record(metrics);
  return { route: 'barcode', barcode };
}
