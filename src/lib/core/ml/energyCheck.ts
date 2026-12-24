/** Nährwerte je 100 g oder 100 ml. */
export interface EnergyInput {
  khPer100g: number;
  kcalPer100g?: number;
  fatPer100g?: number;
  proteinPer100g?: number;
  fiberPer100g?: number;
  /** Weitere bekannte Energie, z. B. aus Alkohol oder Polyolen außerhalb der Kohlenhydrate */
  otherKcal?: number;
  /** Alkohol oder Polyole in unbekannter Menge: Fehlende Energie ist dann kein Widerspruch. */
  hasOtherEnergy?: boolean;
}

/**
 * - `contradicts`: Der Kohlenhydratwert ist mit der Energieangabe unvereinbar.
 * - `balanced`: Fett, Eiweiß und Kohlenhydrate ergeben zusammen die Energieangabe.
 * - `possible`: kein Widerspruch, aber für eine Bilanz fehlen Angaben.
 * - `unexplained`: kein Widerspruch, aber ein großer Teil der Energie ist offen (17 g als 7 g gelesen).
 */
export type EnergyCheck = 'contradicts' | 'balanced' | 'possible' | 'unexplained';

/** Fehlen Fett oder Eiweiß, müssen die übrigen Werte mindestens diesen Anteil erklären. */
const MIN_EXPLAINED_SHARE = 0.6;

/** Prüft Kohlenhydrate gegen die Energie (4 kcal je g KH und Eiweiß, 9 je g Fett, 2 je g Ballaststoffe). */
export function checkEnergy(values: EnergyInput): EnergyCheck | undefined {
  const { khPer100g, kcalPer100g: kcal, fatPer100g, proteinPer100g, fiberPer100g } = values;
  if (kcal === undefined) return undefined;

  const fromCarbs = 4 * khPer100g;
  if (fromCarbs > kcal + Math.min(25, Math.max(10, kcal * 0.15))) return 'contradicts';
  // Eiweiß bleibt hier außen vor: Es ist oft verlesen und würde richtige Werte verwerfen
  const withFat = fromCarbs + 9 * (fatPer100g ?? 0);
  if (withFat > kcal * 1.06 + 8) return 'contradicts';

  const total =
    withFat + 4 * (proteinPer100g ?? 0) + 2 * (fiberPer100g ?? 0) + (values.otherKcal ?? 0);
  const tolerance = Math.max(8, kcal * 0.05);
  if (fatPer100g === undefined || proteinPer100g === undefined) {
    return total >= kcal * MIN_EXPLAINED_SHARE - tolerance ? 'possible' : 'unexplained';
  }
  if (Math.abs(total - kcal) <= tolerance) return 'balanced';
  if (total > kcal) return 'possible';
  // Spielraum für organische Säuren und nicht angegebene Ballaststoffe
  const isTooLow = total < kcal * 0.85 - 15;
  return isTooLow && !values.hasOtherEnergy ? 'contradicts' : 'unexplained';
}
