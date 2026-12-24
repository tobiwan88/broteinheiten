import { checkEnergy } from './energyCheck.ts';
import { parseNutritionText, type ParsedNutrition } from './nutritionParser.ts';
import type { OcrImageOptions } from './ocrImage.ts';

export interface OcrPassResult {
  rawText: string;
  confidence?: number;
  /** Size of the original image */
  width: number;
  height: number;
}

export type LabelReading = OcrPassResult & { parsed: ParsedNutrition };

const FULL: OcrImageOptions = {};
/** Different character sizes make Tesseract stumble over different places. */
const ENLARGED: OcrImageOptions = { maxDimension: 1700, enlarge: true };
const CENTER: OcrImageOptions = { cropFraction: 0.76 };
const MIN_CENTER_DIMENSION = 600;
const MAX_DIFFERENCE = 0.2;
const NOT_RECOGNIZED = 'Kohlenhydrate pro 100 g konnten nicht sicher erkannt werden.';

function agrees(a: ParsedNutrition, b: ParsedNutrition): boolean {
  return (
    a.khPer100g !== undefined &&
    b.khPer100g !== undefined &&
    Math.abs(a.khPer100g - b.khPer100g) <= MAX_DIFFERENCE + Number.EPSILON * 100
  );
}

/** Whether the energy value supports `reading` and nothing in the other pass speaks against it. */
function isUnopposed(reading: ParsedNutrition, other: ParsedNutrition): boolean {
  const { khPer100g, khSupport } = reading;
  return (
    khPer100g !== undefined &&
    khSupport === 'energy' &&
    other.khPer100g === undefined &&
    checkEnergy({ khPer100g, kcalPer100g: other.kcalPer100g }) !== 'contradicts'
  );
}

/** Keeps the text, but none of the numbers that would end up in a calculation. */
function withoutCarbs(reading: LabelReading): LabelReading {
  const { warnings } = reading.parsed;
  return {
    ...reading,
    parsed: {
      ...reading.parsed,
      khPer100g: undefined,
      khSupport: undefined,
      khPerServing: undefined,
      sugarPer100g: undefined,
      warnings: warnings.includes(NOT_RECOGNIZED) ? warnings : [...warnings, NOT_RECOGNIZED],
    },
  };
}

/**
 * Reads a nutrition label. A carb value counts only if the table itself confirms it (serving column
 * or energy balance), a second pass reads the same, or the stated energy allows it and the second
 * pass does not object. Everything else is reported as "not recognized" rather than guessed.
 */
export async function readNutritionLabel(
  recognize: (image: OcrImageOptions) => Promise<OcrPassResult>
): Promise<LabelReading> {
  const read = async (image: OcrImageOptions): Promise<LabelReading> => {
    const result = await recognize(image);
    return { ...result, parsed: parseNutritionText(result.rawText) };
  };
  const pick = (reading: LabelReading, other: LabelReading): LabelReading | undefined => {
    if (reading.parsed.khSupport === 'table') return reading;
    if (other.parsed.khSupport === 'table') return other;
    if (agrees(reading.parsed, other.parsed)) {
      // Only one pass may have read the "100 ml" of the header
      return other.parsed.isLiquid ? other : reading;
    }
    return isUnopposed(reading.parsed, other.parsed) ? reading : undefined;
  };

  const full = await read(FULL);
  if (full.parsed.khSupport === 'table') return full;
  const enlarged = await read(ENLARGED);
  const picked = pick(full, enlarged);
  if (picked) return picked;

  const readings = [full, enlarged];
  const canCrop = Math.min(full.width, full.height) >= MIN_CENTER_DIMENSION;
  if (full.parsed.khPer100g === undefined && canCrop) {
    const center = await read(CENTER);
    const pickedCenter = pick(center, enlarged);
    if (pickedCenter) return pickedCenter;
    readings.push(center);
  }

  const best = readings.reduce((a, b) =>
    b.parsed.detectedLines.length > a.parsed.detectedLines.length ? b : a
  );
  return withoutCarbs(best);
}
