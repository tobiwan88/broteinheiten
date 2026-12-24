import type { ConfirmationSubject } from '../../types/index.ts';
import type { AnalysisResult } from './pipeline.ts';

type NutritionSubject = Extract<ConfirmationSubject, { kind: 'nutrition' }>;

/** What a barcode or label scan found; `khPer100g` is missing until read or typed in. */
export type NutritionReading = Omit<NutritionSubject, 'khPer100g'> & { khPer100g?: number };

/** Null for food photos. */
export function getNutritionReading(result: AnalysisResult): NutritionReading | null {
  const { barcode, ocr } = result;
  if (result.route === 'food') return null;

  if (ocr && ocr.khPer100g !== undefined) {
    return {
      kind: 'nutrition',
      source: 'ocr',
      name: barcode?.productName || 'Etikett / Nährwerttabelle',
      khPer100g: ocr.khPer100g,
      sugarPer100g: ocr.sugarPer100g,
      servingGrams: ocr.servingGrams,
      servingUnit: ocr.servingUnit,
      isLiquid: ocr.isLiquid,
      barcode: barcode?.barcode,
      imageUrl: barcode?.imageUrl,
    };
  }
  if (barcode) {
    return {
      kind: 'nutrition',
      source: 'barcode',
      name: barcode.productName || `Barcode ${barcode.barcode}`,
      khPer100g: barcode.khPer100g,
      sugarPer100g: barcode.sugarPer100g,
      servingGrams: barcode.servingGrams,
      servingUnit: barcode.servingGrams === undefined ? undefined : (barcode.unit ?? 'g'),
      isLiquid: barcode.unit === 'ml' || undefined,
      barcode: barcode.barcode,
      imageUrl: barcode.imageUrl,
      ...(barcode.source === 'openfoodfacts' ? { sourceUrl: barcode.sourceUrl } : {}),
      ...(barcode.implausible ? { implausible: true } : {}),
    };
  }
  return {
    kind: 'nutrition',
    source: 'ocr',
    name: 'Etikett / Nährwerttabelle',
    sugarPer100g: ocr?.sugarPer100g,
    servingGrams: ocr?.servingGrams,
    servingUnit: ocr?.servingUnit,
    isLiquid: ocr?.isLiquid,
  };
}
