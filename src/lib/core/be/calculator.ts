import type { FoodItem, FoodPortion, UnitMode } from '../../types/index.ts';

export const GRAMS_PER_BE = 12;
export const GRAMS_PER_KE = 10;

export function calculateCarbs(grams: number, khPer100g: number): number {
  if (!Number.isFinite(grams) || !Number.isFinite(khPer100g) || grams <= 0 || khPer100g <= 0) {
    return 0;
  }
  return round1((grams * khPer100g) / 100);
}

export function calculateBE(carbsGrams: number): number {
  if (!Number.isFinite(carbsGrams) || carbsGrams <= 0) {
    return 0;
  }
  return round1(carbsGrams / GRAMS_PER_BE);
}

export function calculateKE(carbsGrams: number): number {
  if (!Number.isFinite(carbsGrams) || carbsGrams <= 0) {
    return 0;
  }
  return round1(carbsGrams / GRAMS_PER_KE);
}

export function calculateUnits(carbsGrams: number, mode: UnitMode): number {
  return mode === 'BE' ? calculateBE(carbsGrams) : calculateKE(carbsGrams);
}

export function formatDecimalDe(value: number, fractionDigits = 1): string {
  return value.toLocaleString('de-DE', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export function getDefaultPortion(food: FoodItem): FoodPortion {
  return (
    food.portions.find((p) => p.label === 'Mittel') ??
    food.portions[0] ?? { label: 'Mittel', grams: 100 }
  );
}

export function estimateFoodUnits(
  food: FoodItem,
  unitMode: UnitMode
): {
  portion: FoodPortion;
  carbsGrams: number;
  units: number;
  unitText: 'ml' | 'g';
} {
  const portion = getDefaultPortion(food);
  const carbsGrams = calculateCarbs(portion.grams, food.khPer100g);
  const units = calculateUnits(carbsGrams, unitMode);
  const unitText = food.isLiquid ? 'ml' : 'g';
  return { portion, carbsGrams, units, unitText };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
