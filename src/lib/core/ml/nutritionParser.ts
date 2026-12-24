import type { ParsedIngredients } from '../../types/index.ts';
import { round1 } from '../be/calculator.ts';
import { checkEnergy } from './energyCheck.ts';
import { parseIngredientsSection } from './ingredientsParser.ts';
import {
  findServing,
  mentionsPer100,
  PER_100_ML_REGEX,
  readBasis,
  readColumns,
  resolveRow,
  stripColumnHeaders,
  type ResolvedRow,
} from './nutritionColumns.ts';
import { readGramCells, readKcalCells, type OcrCell } from './ocrNumbers.ts';

export { parseIngredientsSection };
export type { ParsedIngredients };

export interface ParsedNutrition {
  /** Kohlenhydrate je 100 g (100 ml bei `isLiquid`); bei reinen Portionsetiketten umgerechnet. */
  khPer100g?: number;
  /**
   * Was `khPer100g` stützt: `table` = Portionsspalte oder vollständige Energiebilanz,
   * `energy` = kcal-Angabe ohne Widerspruch. Fehlt: Der Wert ist ungeprüft.
   */
  khSupport?: 'table' | 'energy';
  sugarPer100g?: number;
  fiberPer100g?: number;
  kcalPer100g?: number;
  /** Portionsgröße in `servingUnit`; fehlt bei Widerspruch zu Einheit oder Portionswert der Tabelle. */
  servingGrams?: number;
  /** Einheit von `servingGrams`; genau dann gesetzt, wenn `servingGrams` gesetzt ist. */
  servingUnit?: 'g' | 'ml';
  /** Kann ohne `khPer100g` vorliegen: Portionswert ohne bekannte Portionsgröße. */
  khPerServing?: number;
  isLiquid?: boolean;
  detectedLines: string[];
  warnings: string[];
  ingredients?: ParsedIngredients;
}

const CARB_LABEL_SYNONYMS = [
  'k[o0]hlenhydrate?',
  'k[o0]h1enhydrate?',
  'carb[o0]hydrates?',
  'total\\s+carb(?:s|ohydrates?)?',
  'glucides?',
  'k[o0][o0]lhydraten',
  'kulhydrat(?:er)?',
  'karbohydrat(?:er)?',
  'kolhydrat(?:er)?',
  'hidratos\\s+de\\s+carbono',
  'carb[o0]idrati',
  'ogljikovi\\s+hidrati',
  'w[eę]glowodany',
  'углев[оo0]д(?:ы|[оo0]в|а)?',
];

const CARB_LABEL_REGEX = new RegExp(
  `(?:${CARB_LABEL_SYNONYMS.join('|')}|^\\s*kh(?:\\s*[:/]|\\s*$))`,
  'i'
);
const CARB_SYNONYM_CHAIN_REGEX = new RegExp(
  `^(?:[\\s/,;:\\-–•·|]+(?:${CARB_LABEL_SYNONYMS.join('|')}))+`,
  'i'
);
const MULTI_COLUMN_TABLE_REGEX =
  /(?:porti[o0]n|serving|%\s*(?:ri|ar|nrv|vnr)|\b(?:ri|ar|nrv|vnr)\b|(?:je|pro|per)\s*st[üu]ck)/i;
export const REFERENCE_INTAKE_LINE_REGEX =
  /(?:referenzmenge|reference\s*intake|referentie-?inname|ingest[ao]\s+de\s+refer|apport\s+de\s+r[ée]f[ée]rence|durchschnittlichen?\s+erwachsenen|8[\s.,]?400\s*k[Jj3]|2[\s.,]?000\s*kcal)/i;
const SUGAR_LABEL_REGEX =
  /(?:dav[o0]n\s*zucker|of\s*which\s*sugars?|в\s*т(?:[оo0]м)?\.?\s*ч(?:исле)?\.?\s*сахар(?:а|[оo0]в)?|\bzucker\b|\bsugars?\b|сахар(?:а|[оo0]в)?)/i;
const FIBER_LABEL_REGEX =
  /(?:ballastst[o0]ffe?|dieta?ry\s*fib(?:er|re)|\bfib(?:er|re)\b|пищев(?:ые|их)\s*в[оo0]л[оo0]кн(?:а|[оo0])?|клетчатк(?:а|и)?)/i;
const ENERGY_LABEL_REGEX =
  /(?:energie|brennwert|energy|calories|kcal|энергетическ(?:ая|ой)\s*ценност[ьи]|калорийност[ьи]|ккал|кдж)/i;

const FAT_LABEL_REGEX =
  /(?<!\p{L})(?:total\s+fat|fett|fat|fedt|vetten|mati[èe]res\s+grasses|grassi|grasas|жиры)(?!\p{L})/iu;
const PROTEIN_LABEL_REGEX = /eiwei(?:ß|ss|B)|eiwitten|prot[eé][ií]n|белки/iu;
const SATURATED_REGEX = /ges[äa]tt|satur|насыщ/iu;

/** Weitere Namen hinter dem ersten ("Fett / Matières grasses / Grassi") */
const MACRO_SYNONYMS_REGEX = /^(?:[\s/,;()|-]+\p{L}+(?![\p{L}\d.,]))*/u;

const NUTRIENT_LINE_START_REGEX =
  /^(?:energ|brennwert|fett|fat|total\s+(?:fat|carb)|k[o0]hlenhydrat|carb|dav[o0]n|of\s+which|ballast|dietary|fib|eiwei|protein|углевод|жиры|белки|в\s+том)/i;
const VALUE_ONLY_LINE_REGEX =
  /^<?\s*[0-9OoIl]{1,3}(?:[.,][0-9OoIl]{1,2})?\s*(?:gr\.?|гр\.?|[gqг])?$/i;

const RUSSIAN_TABLE_REGEX = /углев|белк|жир/i;
/** OCR liest das kyrillische "г" hinter Zahlen oft als lateinisches "r" ("79,0r"). */
const LATIN_R_UNIT_REGEX = /(?<=\d\s?)r(?![\p{L}\d])/gu;

const MAX_GRAMS_PER_100 = 100;
const MAX_KCAL_PER_100 = 950;

/** Wörter zwischen Name und erster Zahl: Spalte 1 ist vermutlich unleserlich. */
function hasGarbageGap(rowText: string): boolean {
  const withoutUnitHint = rowText.replace(/\(\s*(?:gr\.?|гр\.?|[gqг])\s*\)/gi, ' ');
  const gap = /^\D*(?=\d)/.exec(withoutUnitHint)?.[0] ?? '';
  // Eine verlesene Ziffer direkt vor der Zahl ("l,2") gehört zur Zahl
  return /\p{L}/u.test(gap.replace(/[OoIl][.,]?$/, ''));
}

/** Liest die Wertzellen hinter einem Nährstoffnamen, notfalls aus reinen Wertzeilen darunter. */
function readRow(lines: string[], row: number, rowText: string): OcrCell[] {
  if (/\d/.test(rowText)) return readGramCells(rowText);
  // Folgen mehrere Namen ohne Wert aufeinander, wurde spaltenweise gelesen: Zuordnung unbekannt
  const previous = lines[row - 1];
  if (previous && NUTRIENT_LINE_START_REGEX.test(previous) && !/\d/.test(previous)) return [];

  const cells = readGramCells(rowText);
  for (let i = row + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!/\d/.test(line) || !VALUE_ONLY_LINE_REGEX.test(line)) break;
    cells.push(...readGramCells(line));
  }
  return cells;
}

/**
 * Deterministischer Parser für deutsche, EU-mehrsprachige, englische & kyrillische/russische Nährwerttabellen (OCR-fehlertolerant).
 */
export function parseNutritionText(ocrText: string): ParsedNutrition {
  const rawText = RUSSIAN_TABLE_REGEX.test(ocrText)
    ? ocrText.replace(LATIN_R_UNIT_REGEX, 'г')
    : ocrText;
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const detectedLines: string[] = [];
  const warnings: string[] = [];
  const hasSecondColumn = MULTI_COLUMN_TABLE_REGEX.test(rawText);

  const declaredServing = findServing(lines);
  const carbRow = lines.findIndex((line) => CARB_LABEL_REGEX.test(line));
  const basis = readBasis(lines, carbRow < 0 ? lines.length - 1 : carbRow);
  const isLiquid = basis.unit
    ? basis.unit === 'ml'
    : PER_100_ML_REGEX.test(rawText) || (declaredServing?.unit === 'ml' && !mentionsPer100(lines));
  // Portion in ml auf einer 100-g-Tabelle (z. B. Pulver, zubereitet) ist nicht umrechenbar
  const serving = declaredServing?.unit === (isLiquid ? 'ml' : 'g') ? declaredServing : undefined;

  let carbs: ResolvedRow = {};
  let sugarPer100g: number | undefined;
  let fiberPer100g: number | undefined;
  let kcalPer100g: number | undefined;
  let fatPer100g: number | undefined;
  let proteinPer100g: number | undefined;

  const columnsOf = (row: number) => {
    const columns = readColumns(lines, row);
    return basis.mixed && columns.startsWith('per100') ? 'two-bases' : columns;
  };
  const readGrams = (row: number, from: number, to?: number): ResolvedRow => {
    const line = lines[row] ?? '';
    const rowText = stripColumnHeaders(line.slice(from, to));
    if ((hasSecondColumn || line.includes('%')) && hasGarbageGap(rowText)) return {};
    const columns = columnsOf(row);
    return resolveRow(
      readRow(lines, row, rowText),
      // Ein bereits gelesener KH-Wert hat den 100-g-Bezug belegt
      columns === 'ambiguous' && carbs.per100 !== undefined ? 'per100-only' : columns,
      serving,
      MAX_GRAMS_PER_100
    );
  };

  lines.forEach((line, row) => {
    const sugar = SUGAR_LABEL_REGEX.exec(line);
    let detected = false;

    if (carbs.per100 === undefined) {
      const carb = CARB_LABEL_REGEX.exec(line);
      if (carb && (!sugar || carb.index < sugar.index)) {
        const labelEnd = carb.index + carb[0].length;
        const synonyms = CARB_SYNONYM_CHAIN_REGEX.exec(line.slice(labelEnd))?.[0].length ?? 0;
        const values = readGrams(row, labelEnd + synonyms, sugar?.index);
        if (Object.keys(values).length > 0) {
          carbs = values;
          detected = values.per100 !== undefined || values.perServing !== undefined;
        }
      }
    }

    if (sugarPer100g === undefined && sugar) {
      sugarPer100g = readGrams(row, sugar.index + sugar[0].length).per100;
      detected ||= sugarPer100g !== undefined;
    }

    if (fiberPer100g === undefined) {
      const fiber = FIBER_LABEL_REGEX.exec(line);
      if (fiber) {
        fiberPer100g = readGrams(row, fiber.index + fiber[0].length).per100;
        detected ||= fiberPer100g !== undefined;
      }
    }

    const readMacro = (label: RegExp): number | undefined => {
      const match = label.exec(line);
      const end = match ? match.index + match[0].length : 0;
      if (!match || SATURATED_REGEX.test(line.slice(0, end))) return undefined;
      const synonyms = MACRO_SYNONYMS_REGEX.exec(line.slice(end))?.[0].length ?? 0;
      return readGrams(row, end + synonyms).per100;
    };
    fatPer100g ??= readMacro(FAT_LABEL_REGEX);
    proteinPer100g ??= readMacro(PROTEIN_LABEL_REGEX);

    // EU-Fußnoten wie "(8400 kJ / 2000 kcal)" sind keine Produktwerte
    if (
      kcalPer100g === undefined &&
      ENERGY_LABEL_REGEX.test(line) &&
      !REFERENCE_INTAKE_LINE_REGEX.test(line)
    ) {
      let cells = readKcalCells(line);
      const nextLine = lines[row + 1];
      if (cells.length === 0 && nextLine && !REFERENCE_INTAKE_LINE_REGEX.test(nextLine)) {
        cells = readKcalCells(nextLine);
      }
      const kcal = resolveRow(cells, columnsOf(row), serving, MAX_KCAL_PER_100).per100;
      if (kcal !== undefined) {
        kcalPer100g = Math.round(kcal);
        detected = true;
      }
    }

    if (detected) detectedLines.push(line);
  });

  // Widerspricht der gedruckte Portionswert der Portionsgröße, ist sie vermutlich verlesen
  const trustedServing = carbs.servingMismatch ? undefined : serving;

  let khPer100g = carbs.per100;
  let khPerServing = carbs.perServing;
  const dropCarbs = () => {
    khPer100g = undefined;
    khPerServing = undefined;
  };
  if (basis.unclear) dropCarbs();

  const energy =
    khPer100g === undefined
      ? undefined
      : checkEnergy({
          khPer100g,
          kcalPer100g,
          fatPer100g,
          proteinPer100g,
          fiberPer100g,
        });
  // Getränke ohne kcal: höchstens 25 g
  if (
    energy === 'contradicts' ||
    (energy === undefined && isLiquid && khPer100g !== undefined && khPer100g > 25)
  ) {
    dropCarbs();
    warnings.push('Erkannter Kohlenhydratwert passt nicht zur Kalorienangabe – bitte kurz prüfen.');
  }

  // Einer der beiden Werte ist falsch, und welcher, ist nicht zu erkennen
  if (khPer100g !== undefined && sugarPer100g !== undefined && sugarPer100g > khPer100g + 0.1) {
    dropCarbs();
    sugarPer100g = undefined;
    warnings.push('Hinweis: Erkannter Zuckerwert ist höher als Kohlenhydrate – bitte kurz prüfen.');
  }

  if (khPer100g !== undefined && khPerServing === undefined && trustedServing) {
    khPerServing = round1((trustedServing.amount * khPer100g) / 100);
  }

  if (isLiquid) {
    warnings.push('Werte scheinen sich auf 100 ml zu beziehen (Getränk/Flüssigkeit).');
  }

  if (khPer100g === undefined) {
    warnings.push('Kohlenhydrate pro 100 g konnten nicht sicher erkannt werden.');
  }

  const ingredients = parseIngredientsSection(rawText);

  const khSupport =
    khPer100g === undefined
      ? undefined
      : carbs.confirmed || energy === 'balanced'
        ? 'table'
        : energy === 'possible'
          ? 'energy'
          : undefined;

  return {
    khPer100g,
    khSupport,
    sugarPer100g,
    fiberPer100g,
    kcalPer100g,
    servingGrams: trustedServing?.amount,
    servingUnit: trustedServing?.unit,
    khPerServing,
    isLiquid: isLiquid || undefined,
    detectedLines,
    warnings,
    ...(ingredients ? { ingredients } : {}),
  };
}
