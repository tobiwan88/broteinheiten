import type { BlsEntry, FoodItem, OcrNutritionResult } from '../../types/index.ts';
import { loadBlsCatalog } from '../catalog/bls.ts';
import type { LabelReading } from './labelReading.ts';
import { matchFoodsInOcrText } from './ocrTextMatcher.ts';

/** The second frame costs about half as much again as the first; slow phones skip it. */
export const MAX_MS_BEFORE_SECOND_FRAME = 5000;
export const SECOND_FRAME_TEXT_HEIGHT = 32;

/** Foods named on a label without a legible value. */
async function findNamedFoods({ parsed, rawText }: LabelReading): Promise<FoodItem[]> {
  if (parsed.khPer100g !== undefined || rawText.trim().length < 3) return [];
  let blsEntries: BlsEntry[] = [];
  try {
    blsEntries = await loadBlsCatalog();
  } catch {
    // The built-in foods still match
  }
  return matchFoodsInOcrText(rawText, blsEntries, 3);
}

/** What the app shows of a reading, no matter which engine read it. */
export async function toOcrResult(
  reading: LabelReading,
  /** Asked last, so that the search for named foods counts as well */
  elapsed: () => number
): Promise<OcrNutritionResult> {
  const { parsed, rawText, confidence } = reading;
  const matchedFoods = await findNamedFoods(reading);
  return {
    rawText,
    khPer100g: parsed.khPer100g,
    sugarPer100g: parsed.sugarPer100g,
    fiberPer100g: parsed.fiberPer100g,
    kcalPer100g: parsed.kcalPer100g,
    servingGrams: parsed.servingGrams,
    servingUnit: parsed.servingUnit,
    khPerServing: parsed.khPerServing,
    isLiquid: parsed.isLiquid,
    confidence: typeof confidence === 'number' ? Math.round(confidence) : undefined,
    detectedLines: parsed.detectedLines,
    warnings: parsed.warnings,
    ingredients: parsed.ingredients,
    ...(matchedFoods.length > 0 ? { matchedFoods } : {}),
    table: reading.table?.region,
    unconfirmedSugar: reading.unconfirmedSugar,
    imageWidth: reading.width,
    imageHeight: reading.height,
    elapsedMs: Math.round(elapsed()),
  };
}
