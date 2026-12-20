import {
  BarcodeDetector,
  prepareZXingModule,
  type BarcodeFormat,
} from 'barcode-detector/ponyfill';
import type { BarcodeResult } from '../../types/index.ts';
import { drawScaledToCanvas, releaseCanvas } from './image.ts';
import { buildOffProductUrl, normalizeOffProduct, type OffApiResponse } from './off.ts';

const SUPPORTED_FORMATS: BarcodeFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const MAX_SCAN_DIMENSION = 960;
const PROXY_TIMEOUT_MS = 3500;
const OFF_TIMEOUT_MS = 5000;
const BARCODE_CACHE_KEY = 'broteinheiten.barcodes.v1';
const BARCODE_CACHE_MAX_ENTRIES = 100;
const BARCODE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface CachedBarcodeEntry {
  result: BarcodeResult;
  cachedAt: number;
}

type BarcodeCacheMap = Record<string, CachedBarcodeEntry>;

function readBarcodeCache(): BarcodeCacheMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(BARCODE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as BarcodeCacheMap;
  } catch {
    return {};
  }
}

function writeBarcodeCache(cache: BarcodeCacheMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(BARCODE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore quota/private mode storage errors
  }
}

function getCachedBarcode(barcode: string, allowStale: boolean): BarcodeResult | null {
  const cache = readBarcodeCache();
  const entry = cache[barcode];
  if (!entry || !entry.result || entry.result.source !== 'openfoodfacts') {
    return null;
  }
  const ageMs = Date.now() - entry.cachedAt;
  if (!allowStale && (!Number.isFinite(entry.cachedAt) || ageMs < 0 || ageMs >= BARCODE_CACHE_TTL_MS)) {
    return null;
  }
  return entry.result;
}

function cacheBarcodeResult(result: BarcodeResult): void {
  if (result.source !== 'openfoodfacts') return;
  const key = result.barcode.trim();
  if (!key) return;

  const cache = readBarcodeCache();
  cache[key] = {
    result: { ...result, barcode: key },
    cachedAt: Date.now(),
  };

  const entries = Object.entries(cache);
  if (entries.length > BARCODE_CACHE_MAX_ENTRIES) {
    entries.sort((a, b) => (b[1]?.cachedAt ?? 0) - (a[1]?.cachedAt ?? 0));
    const trimmed: BarcodeCacheMap = {};
    for (const [k, v] of entries.slice(0, BARCODE_CACHE_MAX_ENTRIES)) {
      trimmed[k] = v;
    }
    writeBarcodeCache(trimmed);
    return;
  }

  writeBarcodeCache(cache);
}

let zxingInitialized = false;
let detectorInstance: BarcodeDetector | null = null;
let detectorQueue: Promise<void> = Promise.resolve();
let detectorInFlightCount = 0;

function ensureDetector(): BarcodeDetector {
  if (!zxingInitialized) {
    prepareZXingModule({
      overrides: {
        locateFile: () => '/wasm/zxing_reader.wasm',
      },
    });
    zxingInitialized = true;
  }
  if (!detectorInstance) {
    detectorInstance = new BarcodeDetector({ formats: SUPPORTED_FORMATS });
  }
  return detectorInstance;
}

function runExclusiveDetect<T>(task: () => Promise<T>): Promise<T> {
  detectorInFlightCount += 1;
  const run = async () => {
    try {
      return await task();
    } finally {
      detectorInFlightCount -= 1;
    }
  };
  const next = detectorQueue.then(run, run);
  detectorQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function makeCachedResult(
  cached: BarcodeResult,
  barcode: string,
  format: string | undefined,
  startedAt: number
): BarcodeResult {
  return {
    ...cached,
    barcode,
    format: format ?? cached.format,
    lookupMs: Math.round(performance.now() - startedAt),
  };
}

function getOfflineFallback(
  barcode: string,
  format: string | undefined,
  startedAt: number
): BarcodeResult {
  const staleCached = getCachedBarcode(barcode, true);
  if (staleCached) {
    return makeCachedResult(staleCached, barcode, format, startedAt);
  }
  return makeOfflineResult(barcode, format, startedAt);
}

function makeOfflineResult(barcode: string, format: string | undefined, startedAt: number): BarcodeResult {
  return {
    barcode,
    format,
    source: 'offline',
    error: 'Keine Internetverbindung für Open Food Facts Abfrage.',
    lookupMs: Math.round(performance.now() - startedAt),
  };
}

function createAbortWithTimeout(timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  const onOffline = () => controller.abort();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('offline', onOffline, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('offline', onOffline);
      }
    },
  };
}

async function lookupViaApi(
  barcode: string,
  format: string | undefined,
  startedAt: number
): Promise<BarcodeResult | null> {
  const { signal, cleanup } = createAbortWithTimeout(PROXY_TIMEOUT_MS);

  try {
    const response = await fetch(`/api/barcode/${encodeURIComponent(barcode)}`, {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as Partial<BarcodeResult>;
    if (data.source === 'openfoodfacts' || data.source === 'not-found') {
      return {
        barcode: data.barcode ?? barcode,
        format,
        source: data.source,
        productName: data.productName,
        brands: data.brands,
        imageUrl: data.imageUrl,
        servingSizeText: data.servingSizeText,
        servingGrams: data.servingGrams,
        khPer100g: data.khPer100g,
        sugarPer100g: data.sugarPer100g,
        khPerServing: data.khPerServing,
        lookupMs: Math.round(performance.now() - startedAt),
      };
    }

    return null;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

/**
 * Fragt Produktdaten für einen Barcode über den Cache, den SvelteKit-Proxy oder
 * direkt über die Open Food Facts API v2 ab.
 */
export async function lookupBarcode(
  barcode: string,
  format?: string
): Promise<BarcodeResult> {
  const startedAt = performance.now();
  const normalizedBarcode = barcode.trim();
  if (!normalizedBarcode) {
    return {
      barcode: normalizedBarcode,
      format,
      source: 'error',
      error: 'Kein gültiger Barcode.',
      lookupMs: Math.round(performance.now() - startedAt),
    };
  }

  const offline = isBrowserOffline();

  const cached = getCachedBarcode(normalizedBarcode, offline);
  if (cached) {
    return makeCachedResult(cached, normalizedBarcode, format, startedAt);
  }

  if (offline) {
    return makeOfflineResult(normalizedBarcode, format, startedAt);
  }

  // Prefer same-origin SvelteKit proxy (sets proper User-Agent + Edge-Caching)
  const apiResult = await lookupViaApi(normalizedBarcode, format, startedAt);
  if (apiResult) {
    if (apiResult.source === 'openfoodfacts') {
      cacheBarcodeResult(apiResult);
    }
    return apiResult;
  }

  // Re-check online status after proxy failure to avoid a second doomed timeout
  if (isBrowserOffline()) {
    return getOfflineFallback(normalizedBarcode, format, startedAt);
  }

  const { signal, cleanup } = createAbortWithTimeout(OFF_TIMEOUT_MS);

  try {
    // Note: Do NOT set User-Agent header in browser fetch (forbidden header in Fetch spec)
    const response = await fetch(buildOffProductUrl(normalizedBarcode), {
      method: 'GET',
      signal,
      headers: {
        Accept: 'application/json',
      },
    });

    if (response.status === 404) {
      return {
        barcode: normalizedBarcode,
        format,
        source: 'not-found',
        lookupMs: Math.round(performance.now() - startedAt),
      };
    }

    if (!response.ok) {
      return {
        barcode: normalizedBarcode,
        format,
        source: 'error',
        error: `Open Food Facts HTTP ${response.status}`,
        lookupMs: Math.round(performance.now() - startedAt),
      };
    }

    const data = (await response.json()) as OffApiResponse;
    const normalized: BarcodeResult = {
      ...normalizeOffProduct(normalizedBarcode, data, format),
      lookupMs: Math.round(performance.now() - startedAt),
    };
    if (normalized.source === 'openfoodfacts') {
      cacheBarcodeResult(normalized);
    }
    return normalized;
  } catch (err) {
    if (isBrowserOffline()) {
      return getOfflineFallback(normalizedBarcode, format, startedAt);
    }

    const isAbort = err instanceof Error && err.name === 'AbortError';
    const isOffline = !isAbort && err instanceof TypeError;

    return {
      barcode: normalizedBarcode,
      format,
      source: isOffline ? 'offline' : 'error',
      error: isAbort
        ? `Zeitüberschreitung bei Open Food Facts (${Math.round(OFF_TIMEOUT_MS / 1000)} s).`
        : err instanceof Error
          ? err.message
          : 'Unbekannter Fehler bei der Barcode-Abfrage.',
      lookupMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    cleanup();
  }
}

/**
 * Erkennt EAN/UPC-Barcodes direkt in einem Live-Video-Frame (self-hosted ZXing WASM).
 * Gibt die temporäre Canvas immer im finally-Block frei (iOS Safari Speicherhygiene).
 */
export async function detectBarcodeFromVideo(
  video: HTMLVideoElement
): Promise<{ rawValue: string; format: string } | null> {
  if (
    detectorInFlightCount > 0 ||
    typeof document === 'undefined' ||
    !video ||
    video.readyState < 2 ||
    video.videoWidth <= 0 ||
    video.videoHeight <= 0
  ) {
    return null;
  }

  let canvas: HTMLCanvasElement | null = null;
  try {
    const scale = Math.min(1, MAX_SCAN_DIMENSION / Math.max(video.videoWidth, video.videoHeight));
    const drawWidth = Math.max(1, Math.round(video.videoWidth * scale));
    const drawHeight = Math.max(1, Math.round(video.videoHeight * scale));
    canvas = document.createElement('canvas');
    canvas.width = drawWidth;
    canvas.height = drawHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, drawWidth, drawHeight);
    const scanCanvas = canvas;
    const results = await runExclusiveDetect(() => ensureDetector().detect(scanCanvas));
    const first = results.find((item) => item.rawValue && item.rawValue.trim().length > 0);
    if (!first) return null;

    return {
      rawValue: first.rawValue.trim(),
      format: first.format,
    };
  } catch {
    return null;
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Scannt ein Bild auf EAN/UPC-Barcodes (self-hosted ZXing WASM) und fragt bei Treffer
 * die Open Food Facts API v2 (mit lokalem Offline-Cache) ab.
 */
export async function scanBarcodeAndLookup(file: Blob): Promise<BarcodeResult | null> {
  let canvas: HTMLCanvasElement | null = null;
  let detectedBarcode: { rawValue: string; format?: string } | null = null;

  try {
    const drawn = await drawScaledToCanvas(file, MAX_SCAN_DIMENSION);
    canvas = drawn.canvas;
    const scanCanvas = canvas;
    const results = await runExclusiveDetect(() => ensureDetector().detect(scanCanvas));
    const first = results.find((item) => item.rawValue && item.rawValue.trim().length > 0);
    if (first) {
      detectedBarcode = {
        rawValue: first.rawValue.trim(),
        format: first.format,
      };
    }
  } catch {
    return null;
  } finally {
    releaseCanvas(canvas);
  }

  if (!detectedBarcode) {
    return null;
  }

  return lookupBarcode(detectedBarcode.rawValue, detectedBarcode.format);
}
