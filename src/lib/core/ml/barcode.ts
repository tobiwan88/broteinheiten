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

let zxingInitialized = false;
let detectorInstance: BarcodeDetector | null = null;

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

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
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

async function lookupViaApi(
  barcode: string,
  format: string | undefined,
  startedAt: number
): Promise<BarcodeResult | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

  try {
    const response = await fetch(`/api/barcode/${encodeURIComponent(barcode)}`, {
      method: 'GET',
      signal: controller.signal,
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
    globalThis.clearTimeout(timer);
  }
}

async function lookupOpenFoodFacts(
  barcode: string,
  format?: string
): Promise<BarcodeResult> {
  const startedAt = performance.now();

  if (isBrowserOffline()) {
    return makeOfflineResult(barcode, format, startedAt);
  }

  // Prefer same-origin SvelteKit proxy (sets proper User-Agent + Edge-Caching)
  const apiResult = await lookupViaApi(barcode, format, startedAt);
  if (apiResult) {
    return apiResult;
  }

  // Re-check online status after proxy failure to avoid a second doomed timeout
  if (isBrowserOffline()) {
    return makeOfflineResult(barcode, format, startedAt);
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  try {
    // Note: Do NOT set User-Agent header in browser fetch (forbidden header in Fetch spec)
    const response = await fetch(buildOffProductUrl(barcode), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });

    if (response.status === 404) {
      return {
        barcode,
        format,
        source: 'not-found',
        lookupMs: Math.round(performance.now() - startedAt),
      };
    }

    if (!response.ok) {
      return {
        barcode,
        format,
        source: 'error',
        error: `Open Food Facts HTTP ${response.status}`,
        lookupMs: Math.round(performance.now() - startedAt),
      };
    }

    const data = (await response.json()) as OffApiResponse;
    return {
      ...normalizeOffProduct(barcode, data, format),
      lookupMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const isOffline = !isAbort && (isBrowserOffline() || err instanceof TypeError);

    return {
      barcode,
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
    globalThis.clearTimeout(timer);
  }
}

/**
 * Scannt ein Bild auf EAN/UPC-Barcodes (self-hosted ZXing WASM) und fragt bei Treffer
 * die Open Food Facts API v2 ab.
 */
export async function scanBarcodeAndLookup(file: Blob): Promise<BarcodeResult | null> {
  let canvas: HTMLCanvasElement | null = null;
  let detectedBarcode: { rawValue: string; format?: string } | null = null;

  try {
    const drawn = await drawScaledToCanvas(file, MAX_SCAN_DIMENSION);
    canvas = drawn.canvas;
    const detector = ensureDetector();
    const results = await detector.detect(canvas);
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

  return lookupOpenFoodFacts(detectedBarcode.rawValue, detectedBarcode.format);
}
