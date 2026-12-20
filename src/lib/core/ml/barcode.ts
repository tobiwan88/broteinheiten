import {
  BarcodeDetector,
  prepareZXingModule,
  type BarcodeFormat,
} from 'barcode-detector/ponyfill';
import type { BarcodeResult } from '../../types/index.ts';

const SUPPORTED_FORMATS: BarcodeFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const MAX_SCAN_DIMENSION = 960;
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

async function drawScaledToCanvas(
  file: Blob,
  maxDim: number
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('2D Canvas-Kontext nicht verfügbar.');
  }

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
        const w = Math.max(1, Math.round(bitmap.width * scale));
        const h = Math.max(1, Math.round(bitmap.height * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(bitmap, 0, 0, w, h);
        return { canvas, width: bitmap.width, height: bitmap.height };
      } finally {
        bitmap.close();
      }
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
        el.src = url;
      });
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(img, 0, 0, w, h);
      return { canvas, width: img.naturalWidth, height: img.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    canvas.width = 0;
    canvas.height = 0;
    throw err;
  }
}

interface OffApiResponse {
  status?: number;
  product?: {
    product_name?: string;
    brands?: string;
    serving_size?: string;
    serving_quantity?: number | string;
    image_front_small_url?: string;
    nutriments?: {
      carbohydrates_100g?: number | string;
      sugars_100g?: number | string;
      carbohydrates_serving?: number | string;
    };
  };
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 10) / 10;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.replace(',', '.'));
    if (Number.isFinite(parsed)) return Math.round(parsed * 10) / 10;
  }
  return undefined;
}

function parseServingGrams(servingSize?: string, servingQuantity?: unknown): number | undefined {
  const fromQty = toFiniteNumber(servingQuantity);
  if (fromQty !== undefined && fromQty > 0) return fromQty;
  if (!servingSize) return undefined;
  const match = servingSize.match(/([0-9]+(?:[.,][0-9]+)?)\s*(?:g|ml)\b/i);
  if (!match?.[1]) return undefined;
  const parsed = Number.parseFloat(match[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10) / 10 : undefined;
}

async function lookupViaApi(
  barcode: string,
  format: string | undefined,
  startedAt: number
): Promise<BarcodeResult | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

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

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      barcode,
      format,
      source: 'offline',
      error: 'Keine Internetverbindung für Open Food Facts Abfrage.',
      lookupMs: Math.round(performance.now() - startedAt),
    };
  }

  // Prefer same-origin SvelteKit proxy (sets proper User-Agent + Edge-Caching)
  const apiResult = await lookupViaApi(barcode, format, startedAt);
  if (apiResult) {
    return apiResult;
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
      barcode
    )}.json?fields=product_name,brands,serving_size,serving_quantity,nutriments,image_front_small_url`;

    // Note: Do NOT set User-Agent header in browser fetch (forbidden header in Fetch spec)
    const response = await fetch(url, {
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
    if (data.status !== 1 || !data.product) {
      return {
        barcode,
        format,
        source: 'not-found',
        lookupMs: Math.round(performance.now() - startedAt),
      };
    }

    const product = data.product;
    const nutriments = product.nutriments;
    const khPer100g = toFiniteNumber(nutriments?.carbohydrates_100g);
    const sugarPer100g = toFiniteNumber(nutriments?.sugars_100g);
    const servingGrams = parseServingGrams(product.serving_size, product.serving_quantity);
    let khPerServing = toFiniteNumber(nutriments?.carbohydrates_serving);
    if (khPerServing === undefined && khPer100g !== undefined && servingGrams !== undefined) {
      khPerServing = Math.round(((khPer100g * servingGrams) / 100) * 10) / 10;
    }

    return {
      barcode,
      format,
      source: 'openfoodfacts',
      productName: product.product_name?.trim() || undefined,
      brands: product.brands?.trim() || undefined,
      imageUrl: product.image_front_small_url || undefined,
      servingSizeText: product.serving_size?.trim() || undefined,
      servingGrams,
      khPer100g,
      sugarPer100g,
      khPerServing,
      lookupMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const isOffline =
      !isAbort &&
      ((typeof navigator !== 'undefined' && navigator.onLine === false) ||
        err instanceof TypeError);

    return {
      barcode,
      format,
      source: isOffline ? 'offline' : 'error',
      error: isAbort
        ? 'Zeitüberschreitung bei Open Food Facts (5 s).'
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
    if (canvas) {
      // Release backing store immediately on iOS WebKit
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  if (!detectedBarcode) {
    return null;
  }

  return lookupOpenFoodFacts(detectedBarcode.rawValue, detectedBarcode.format);
}
