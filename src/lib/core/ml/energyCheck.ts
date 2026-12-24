/** Nährwerte je 100 g oder 100 ml. */
export interface EnergyInput {
  khPer100g: number;
  kcalPer100g?: number;
  fatPer100g?: number;
  proteinPer100g?: number;
  fiberPer100g?: number;
}

/**
 * - `contradicts`: Der Kohlenhydratwert ist mit der Energieangabe unvereinbar.
 * - `balanced`: Fett, Eiweiß und Kohlenhydrate ergeben zusammen die Energieangabe.
 * - `possible`: kein Widerspruch, aber für eine Bilanz fehlen Angaben.
 */
export type EnergyCheck = 'contradicts' | 'balanced' | 'possible';

/** Prüft Kohlenhydrate gegen die Energie (4 kcal je g KH und Eiweiß, 9 je g Fett, 2 je g Ballaststoffe). */
export function checkEnergy(values: EnergyInput): EnergyCheck | undefined {
  const { khPer100g, kcalPer100g: kcal, fatPer100g, proteinPer100g, fiberPer100g = 0 } = values;
  if (kcal === undefined) return undefined;

  const fromCarbs = 4 * khPer100g;
  if (fromCarbs > kcal + Math.min(25, Math.max(10, kcal * 0.15))) return 'contradicts';
  if (fatPer100g === undefined) return 'possible';
  // Eiweiß bleibt hier außen vor: Es ist oft verlesen und würde richtige Werte verwerfen
  const withFat = fromCarbs + 9 * fatPer100g;
  if (withFat > kcal * 1.06 + 8) return 'contradicts';
  if (proteinPer100g === undefined) return 'possible';

  const total = withFat + 4 * proteinPer100g + 2 * fiberPer100g;
  if (total < kcal * 0.85 - 10) return 'contradicts';
  return Math.abs(total - kcal) <= Math.max(8, kcal * 0.05) ? 'balanced' : 'possible';
}
