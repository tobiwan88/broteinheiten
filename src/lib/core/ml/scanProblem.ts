import type { BarcodeResult } from '../../types/index.ts';

/** Why a scan gave no values, in terms the user can act on. */
export type ScanProblem =
  | 'offline'
  | 'image'
  | 'failed'
  | 'product-unknown'
  | 'product-incomplete'
  | 'product-implausible'
  | 'product-unavailable';

// Errors cross worker boundaries as plain text, so each engine's wording is all there is.
const CONNECTION_ERROR =
  /failed to fetch|load failed|network ?error|importing a module script failed|error loading dynamically imported module|zeitüberschreitung/i;
const IMAGE_ERROR = /could not be decoded|cannot decode|Bild konnte nicht geladen werden/i;

export function classifyScanError(err: unknown): ScanProblem {
  const message = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (CONNECTION_ERROR.test(message)) return 'offline';
  if (IMAGE_ERROR.test(message) || name === 'EncodingError' || name === 'InvalidStateError') {
    return 'image';
  }
  return 'failed';
}

/** Only for barcodes without a carb value. */
export function classifyBarcode({ source, implausible }: BarcodeResult): ScanProblem {
  if (implausible) return 'product-implausible';
  switch (source) {
    case 'offline':
      return 'offline';
    case 'not-found':
      return 'product-unknown';
    case 'openfoodfacts':
      return 'product-incomplete';
    case 'error':
      return 'product-unavailable';
  }
}
