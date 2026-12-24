import type { AmountUnit, FoodItem, FoodPortion, UnitMode } from '../../types/index.ts';

export const GRAMS_PER_BE = 12;
export const GRAMS_PER_KE = 10;

/** Display rounding only. Calculations stay exact so errors do not add up. */
export function round1(value: number): number {
  // toPrecision drops binary noise, so 33.15 rounds up to 33.2 as written.
  return Math.round(Number((value * 10).toPrecision(12))) / 10;
}

function positiveOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function calculateCarbs(grams: number, khPer100g: number): number {
  return (positiveOrZero(grams) * positiveOrZero(khPer100g)) / 100;
}

export function calculateBE(carbsGrams: number): number {
  return positiveOrZero(carbsGrams) / GRAMS_PER_BE;
}

export function calculateKE(carbsGrams: number): number {
  return positiveOrZero(carbsGrams) / GRAMS_PER_KE;
}

export function calculateUnits(carbsGrams: number, mode: UnitMode): number {
  return mode === 'BE' ? calculateBE(carbsGrams) : calculateKE(carbsGrams);
}

/** `ownAmount` is the user's own default for this food (see `portionDefaultsStore`). */
export function getDefaultPortion(food: FoodItem, ownAmount?: number): FoodPortion {
  if (ownAmount !== undefined && positiveOrZero(ownAmount) > 0) {
    return (
      food.portions.find((p) => p.grams === ownAmount) ?? { label: 'Eigene', grams: ownAmount }
    );
  }
  return (
    food.portions.find((p) => p.label === 'Mittel') ??
    food.portions[0] ?? { label: 'Mittel', grams: 100 }
  );
}

export function estimateFoodUnits(
  food: FoodItem,
  unitMode: UnitMode,
  ownAmount?: number
): {
  portion: FoodPortion;
  carbsGrams: number;
  units: number;
  unitText: AmountUnit;
} {
  const portion = getDefaultPortion(food, ownAmount);
  const carbsGrams = calculateCarbs(portion.grams, food.khPer100g);
  const units = calculateUnits(carbsGrams, unitMode);
  const unitText = food.isLiquid ? 'ml' : 'g';
  return { portion, carbsGrams, units, unitText };
}
