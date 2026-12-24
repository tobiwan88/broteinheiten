import { checkEnergy } from './energyCheck.ts';
import { findServing, mentionsPer100, readBasis, readColumns } from './nutritionColumns.ts';
import { REFERENCE_INTAKE_LINE_REGEX } from './nutritionParser.ts';
import { layoutRows, median, rowText, type OcrWord } from './tableLayout.ts';
import { findNutrientRows, type Nutrient, type NutrientRow } from './tableNutrients.ts';

/** A possible value of a cell. `cost` 0: as read; 1: assumes a misread unit or decimal point. */
export interface Candidate {
  value: number;
  cost: number;
}

/** A number in a nutrient row. */
export interface TableCell {
  kind: Nutrient;
  /** Row within its pass */
  row: number;
  x: number;
  candidates: Candidate[];
}

/** One recognition pass. All passes of a label share one coordinate system. */
export interface TablePass {
  words: OcrWord[];
  /** Numbers read character by character (`tableNumbers.ts`), if the pass did so */
  numbers?: TableCell[];
  /** Separate readings of the lines above the first nutrient */
  headings?: OcrWord[][];
}

export interface TableResult {
  khPer100g: number;
  sugarPer100g?: number;
  fiberPer100g?: number;
  kcalPer100g?: number;
  servingGrams?: number;
  servingUnit?: 'g' | 'ml';
  isLiquid: boolean;
}

type GramNutrient = Exclude<Nutrient, 'kcal'>;
const GRAM_NUTRIENTS: GramNutrient[] = ['carbs', 'sugar', 'fat', 'protein', 'fiber'];

const heightOf = (word: OcrWord): number => word.y1 - word.y0;
const centerX = ({ x0, x1 }: { x0: number; x1: number }): number => (x0 + x1) / 2;

const NUMERIC_WORD_REGEX = /^[<~(|]*[\dOoIl]*\d[\dOoIl.,]*(?:g|q|gr)?[)|\]*.]*$/u;
const UNIT_WORD_REGEX = /^(?:g|q|9|8|gr)[\]|]?$/u;

/** The value cells of a row of words from left to right, without percentages. */
function textCells(row: OcrWord[], from: number): { text: string; x0: number; x1: number }[] {
  const cells: { text: string; x0: number; x1: number; percent: boolean }[] = [];
  let previous: OcrWord | undefined;
  for (const word of row) {
    const text = word.text.trim();
    const last = cells.at(-1);
    const gap = previous ? word.x0 - previous.x1 : Infinity;
    const follows = last !== undefined && previous !== undefined && last.x1 === previous.x1;
    if (follows && /^[%"]/.test(text) && gap < heightOf(word) * 1.5) last.percent = true;
    else if (
      follows &&
      UNIT_WORD_REGEX.test(text) &&
      gap < heightOf(word) * 0.8 &&
      !/[gq]/.test(last.text)
    ) {
      last.text += ` ${text}`;
      last.x1 = word.x1;
    } else if (/%/.test(text)) cells.push({ text, x0: word.x0, x1: word.x1, percent: true });
    else if (word.x0 >= from && NUMERIC_WORD_REGEX.test(text)) {
      cells.push({ text, x0: word.x0, x1: word.x1, percent: false });
    }
    previous = word;
  }
  return cells.filter(({ percent }) => !percent);
}

/**
 * All values a cell may stand for. Typical misreadings: the unit as a digit ("3,0 g" as "3,09"),
 * a lost decimal point ("46,9 g" as "469 g").
 */
export function candidatesOf(cellText: string): Candidate[] {
  const text = cellText
    .replace(/[<~()|\]*]/g, '')
    .replace(/[Oo]/g, '0')
    .replace(/[lI]/g, '1')
    .replace(/(?<=\d)[.,]+$/, '')
    .trim();
  const match = /^(\d+)(?:[.,](\d+))?\s*(g|q|gr|9|8)?$/.exec(text);
  if (!match?.[1]) return [];
  const [, whole, fraction, unit] = match;
  if (/^0\d/.test(whole)) return [];
  if (fraction !== undefined) {
    const isUnit = unit === undefined && fraction.length === 2 && /[89]$/.test(fraction);
    const decimals = isUnit ? fraction.slice(0, 1) : fraction;
    if (decimals.length > 2 && whole !== '0') return [];
    return [{ value: Number(`${whole}.${decimals}`), cost: 0 }];
  }
  const value = Number(whole);
  const candidates: Candidate[] = [{ value, cost: 0 }];
  if (whole.length >= 2 && unit === undefined && /[89]$/.test(whole)) {
    // "229" is rather "22 g" than "22,9"
    const digits = Number(whole.slice(0, -1));
    candidates.push({ value: digits, cost: 1 });
    if (digits >= 10) candidates.push({ value: digits / 10, cost: 1.5 });
  } else if (whole.length >= 2) candidates.push({ value: value / 10, cost: 1 });
  return candidates.filter((candidate) => candidate.value <= 100);
}

/** Cells of the nutrient rows as read in running text. */
function cellsFromText(nutrients: NutrientRow[]): TableCell[] {
  return nutrients.flatMap(({ kind, row, x }, index) =>
    kind === 'other' || kind === 'kcal'
      ? []
      : textCells(row, x - 1).map((cell) => ({
          kind,
          row: index,
          x: centerX(cell),
          candidates: candidatesOf(cell.text),
        }))
  );
}

/** Everything the carbs rows of a pass may say, in any column. */
export function readCarbCells({ words, numbers = [] }: TablePass): number[] {
  return [...cellsFromText(findNutrientRows(layoutRows(words))), ...numbers]
    .filter(({ kind }) => kind === 'carbs')
    .flatMap(({ candidates }) => candidates.map(({ value }) => value));
}

/** Centers of the value columns from left to right. */
function findColumns(cells: TableCell[], textHeight: number): number[] {
  const groups: number[][] = [];
  for (const x of cells.map((cell) => cell.x).sort((a, b) => a - b)) {
    const group = groups.at(-1);
    if (group && x - (group.at(-1) ?? 0) < textHeight * 1.2) group.push(x);
    else groups.push([x]);
  }
  const largest = Math.max(0, ...groups.map((group) => group.length));
  return groups.filter((group) => group.length >= Math.max(2, largest * 0.25)).map(median);
}

/** "100 g", also with the unit misread as a digit ("1009", "1000") */
const HUNDRED_HEADING_REGEX =
  /(?<![\d.,])[1Iıil][0Oo]{2}(?:\.?[gq¢980]|\s*m[l1I|]?)?(?![\p{L}\d%])/u;

/** Centers of all "100 g/ml" headings above the values. */
function findHundreds(rows: OcrWord[][], until: number): number[] {
  return rows
    .slice(0, until)
    .flatMap((row) => row.filter(({ text }) => HUNDRED_HEADING_REGEX.test(text)))
    .map(centerX);
}

const AMOUNT_HEADING_REGEX = /^[^\d\p{L}]*(\d{1,3}(?:[.,]\d)?)(?:g|9|ml)\b/u;

/** Amounts above the values that may be a serving size, "30 g" also as "309". */
function findAmounts(rows: OcrWord[][]): number[] {
  return rows
    .flat()
    .map(({ text }) => Number(AMOUNT_HEADING_REGEX.exec(text)?.[1]?.replace(',', '.')))
    .filter((amount) => amount >= 5 && amount !== 100);
}

interface EnergyValue {
  value: number;
  x: number;
}

/** "kcal" and its usual misreadings */
const KCAL = 'k[ce]a[l1I|]';
const KCAL_WORD_REGEX = new RegExp(KCAL, 'i');
const KCAL_AFTER_REGEX = new RegExp(`^\\W?${KCAL}`, 'i');
const KCAL_BEFORE_REGEX = new RegExp(`(?:^|[^\\d])${KCAL}\\W*$`, 'i');
/** Digits misread as letters in front of a unit: "1BOKJ" */
const ENERGY_NUMBER_REGEX = /[\dBOo]{2,4}(?=\s*k[jJcC])/g;

/** kcal values of the energy rows; kJ and kcal side by side prove each other. */
function readEnergy(rows: OcrWord[][], nutrients: NutrientRow[]): EnergyValue[] {
  const lines = rows.map(rowText);
  const named = nutrients.find(({ kind }) => kind === 'kcal');
  // The name may be unreadable, but energy comes first in every table
  const until = nutrients.find(({ kind }) => kind === 'carbs')?.row;
  const start = named
    ? rows.indexOf(named.row)
    : lines
        .slice(0, until ? rows.indexOf(until) : 0)
        .findIndex((line) => KCAL_WORD_REGEX.test(line) && !REFERENCE_INTAKE_LINE_REGEX.test(line));
  if (start < 0) return [];

  const numbers: EnergyValue[] = [];
  const stated: EnergyValue[] = [];
  for (const row of rows.slice(start, start + 3)) {
    if (REFERENCE_INTAKE_LINE_REGEX.test(rowText(row))) break;
    row.forEach((word, i) => {
      const text = word.text
        .replace(/(\d)[.,'’](\d{3})(?!\d)/g, '$1$2')
        .replace(ENERGY_NUMBER_REGEX, (digits) => digits.replace(/B/g, '8').replace(/[Oo]/g, '0'));
      for (const match of text.matchAll(/(?<![\d.,])\d{1,4}(?![\d.,%])/g)) {
        const entry = { value: Number(match[0]), x: centerX(word) };
        numbers.push(entry);
        const before = text.slice(0, match.index) || (row[i - 1]?.text ?? '');
        const after = text.slice(match.index + match[0].length) || (row[i + 1]?.text ?? '');
        if (KCAL_AFTER_REGEX.test(after) || KCAL_BEFORE_REGEX.test(before)) stated.push(entry);
      }
    });
  }
  const proven = numbers.flatMap((kj) =>
    numbers.filter(
      (kcal) =>
        kj.value >= 40 && Math.abs(kj.value / 4.184 - kcal.value) <= Math.max(1, kcal.value * 0.015)
    )
  );
  return proven.length > 0 ? proven : stated;
}

interface Pooled extends Candidate {
  /** Number of independent readings with this value */
  votes: number;
}

function pool(readings: Candidate[][], tolerance: number): Pooled[] {
  const pooled: Pooled[] = [];
  for (const reading of readings) {
    for (const { value, cost } of reading) {
      const known = pooled.find((entry) => Math.abs(entry.value - value) <= tolerance);
      if (known) {
        known.votes++;
        known.cost = Math.min(known.cost, cost);
      } else pooled.push({ value, cost, votes: 1 });
    }
  }
  return pooled.sort((a, b) => b.votes - a.votes || a.cost - b.cost);
}

/** One set of cells read from one pass by one method. */
interface Reading {
  cells: TableCell[];
  energy: EnergyValue[];
}

/** Index of the 100 g/ml column, or undefined when the heading leaves it open. */
function findMainColumn(
  columns: number[],
  readings: Reading[],
  columnOf: (x: number) => number,
  header: { hundreds: number[]; servings: number[]; onlyPer100: boolean },
  textHeight: number
): { index: number; share?: number } | undefined {
  /** Columns that are a fixed multiple of the column to their left */
  const related = new Set<number>();
  // The ratio of two columns must be the serving size: the strongest evidence
  for (let left = 0; left + 1 < columns.length; left++) {
    const ratios: number[] = [];
    for (const { cells } of readings) {
      for (const cell of cells) {
        const a = cell.candidates[0];
        if (columnOf(cell.x) !== left || !a) continue;
        const b = cells.find(
          (other) =>
            other.kind === cell.kind && other.row === cell.row && columnOf(other.x) === left + 1
        )?.candidates[0];
        if (b && Math.min(a.value, b.value) >= 1) ratios.push(b.value / a.value);
      }
    }
    if (ratios.length < 2) continue;
    const typical = median(ratios);
    if (ratios.filter((ratio) => Math.abs(ratio / typical - 1) < 0.15).length > ratios.length / 2) {
      related.add(left + 1);
    }
    for (const amount of header.servings) {
      const fits = (ratio: number, share: number) => Math.abs(ratio / share - 1) <= 0.06;
      const share = amount / 100;
      const leftFirst = ratios.filter((ratio) => fits(ratio, share)).length;
      const rightFirst = ratios.filter((ratio) => fits(1 / ratio, share)).length;
      if (Math.max(leftFirst, rightFirst) < Math.max(2, ratios.length * 0.5)) continue;
      return { index: leftFirst > rightFirst ? left : left + 1, share };
    }
  }
  const spacing = columns.slice(1).map((x, i) => x - (columns[i] ?? 0));
  const reach = Math.min(textHeight * 5, ...spacing.map((space) => space * 0.45));
  const named = new Set(
    header.hundreds.flatMap((x) =>
      columns.flatMap((column, i) => (Math.abs(column - x) <= reach ? [i] : []))
    )
  );
  const [index] = named;
  if (named.size === 1 && index !== undefined) {
    // Labels name 100 g first. A matching column to the left means the heading was misplaced
    return index > 0 && related.has(index) ? undefined : { index };
  }
  return header.onlyPer100 && columns.length === 1 ? { index: 0 } : undefined;
}

/**
 * Reads the table from all passes together. A carb value needs an independent witness: a second
 * reading, the serving column or an energy balance that closes; and nothing may speak against it.
 */
export function readLabelTable(passes: TablePass[]): TableResult | undefined {
  const readings: Reading[] = [];
  const hundreds: number[] = [];
  const servings: { amount: number; unit: 'g' | 'ml' }[] = [];
  const amounts: number[] = [];
  const units: ('g' | 'ml')[] = [];
  let onlyPer100 = false;
  let otherColumns = false;
  const heights: number[] = [];

  for (const heading of passes.flatMap(({ headings }) => headings ?? [])) {
    const rows = layoutRows(heading);
    const lines = rows.map(rowText);
    hundreds.push(...findHundreds(rows, rows.length));
    amounts.push(...findAmounts(rows));
    const { unit } = readBasis(lines, lines.length - 1);
    if (unit) units.push(unit);
    const serving = findServing(lines);
    if (serving && serving.amount !== 100) servings.push(serving);
    const layout = readColumns(lines, lines.length - 1);
    if (layout === 'per100-only' && mentionsPer100(lines)) onlyPer100 = true;
    else if (layout !== 'per100-only') otherColumns = true;
  }
  for (const { words, numbers } of passes) {
    if (words.length === 0) continue;
    const rows = layoutRows(words);
    const lines = rows.map(rowText);
    const nutrients = findNutrientRows(rows);
    const first = nutrients.find(({ kind }) => kind !== 'other');
    if (!first) continue;
    heights.push(median(words.filter(({ text }) => text.length > 2).map(heightOf)));
    const carbs = nutrients.find(({ kind }) => kind === 'carbs') ?? first;
    const headerEnd = rows.indexOf(first.row);
    const carbRow = rows.indexOf(carbs.row);
    const basis = readBasis(lines, carbRow);
    if (basis.unclear || basis.mixed) return undefined;
    if (basis.unit) units.push(basis.unit);
    hundreds.push(...findHundreds(rows, headerEnd + 1));
    amounts.push(...findAmounts(rows.slice(0, headerEnd)));
    const serving = findServing(lines);
    if (serving && serving.amount !== 100) servings.push(serving);
    const layout = readColumns(lines, carbRow);
    if (layout === 'per100-only' && mentionsPer100(lines)) onlyPer100 = true;
    else if (layout !== 'per100-only') otherColumns = true;

    readings.push({ cells: cellsFromText(nutrients), energy: readEnergy(rows, nutrients) });
    if (numbers) readings.push({ cells: numbers, energy: [] });
  }
  const textHeight = median(heights) || 1;

  const columns = findColumns(
    readings.flatMap(({ cells }) => cells),
    textHeight
  );
  const columnOf = (x: number): number => {
    const distances = columns.map((column) => Math.abs(column - x));
    const closest = Math.min(...distances);
    return closest < textHeight * 2 ? distances.indexOf(closest) : -1;
  };
  const main = findMainColumn(
    columns,
    readings,
    columnOf,
    {
      hundreds,
      servings: [...servings.map(({ amount }) => amount), ...amounts],
      onlyPer100: onlyPer100 && !otherColumns,
    },
    textHeight
  );
  if (!main) return undefined;

  const candidates = Object.fromEntries(
    GRAM_NUTRIENTS.map((kind) => [kind, [] as Candidate[][]])
  ) as Record<GramNutrient, Candidate[][]>;
  const confirmed: number[] = [];
  for (const { cells } of readings) {
    const own = cells.filter((cell) => columnOf(cell.x) === main.index && cell.candidates[0]);
    // From 10 g on, labels round to whole grams or not, but consistently: "42 g" in a table with
    // "18,4 g" lost its decimal point
    const large = own.flatMap(({ candidates: [best] }) =>
      best && best.value >= 10 ? [best.value] : []
    );
    const wholeCost = (value: number): number => {
      if (!Number.isInteger(value) || value === 0) return 0;
      if (value < 10) return 0.5;
      if (large.some((other) => !Number.isInteger(other))) return 1;
      return large.length >= 2 ? 0 : 0.5;
    };
    for (const kind of GRAM_NUTRIENTS) {
      const rows = own.filter((cell) => cell.kind === kind);
      // Values on two lines for one nutrient: which one belongs to it is open
      if (new Set(rows.map(({ candidates: [best] }) => best?.value)).size > 1) continue;
      const cell = rows[0];
      if (!cell) continue;
      candidates[kind].push(
        cell.candidates.map(({ value, cost }) => ({
          value,
          cost: Math.max(cost, wholeCost(value)),
        }))
      );
      if (kind !== 'carbs' || main.share === undefined) continue;
      for (const other of cells) {
        if (other.kind !== kind || other.row !== cell.row || other === cell) continue;
        for (const { value, cost } of cell.candidates) {
          for (const { value: portion } of other.candidates) {
            const isWhole = Number.isInteger(portion);
            // Two whole numbers may both have lost their decimal point
            if (portion < 2 || (isWhole && cost + wholeCost(value) > 0)) continue;
            const slack = isWhole ? 0.5 : Math.max(0.06, portion * 0.012);
            if (Math.abs(value * main.share - portion) <= slack) confirmed.push(value);
          }
        }
      }
    }
  }

  const energies = readings.map(({ energy }) => {
    const inOrder = [...energy].sort((a, b) => a.x - b.x);
    const entry =
      columns.length > 1 && inOrder.length > 1
        ? inOrder[main.index]
        : inOrder.find(({ x }) => {
            const distances = columns.map((column) => Math.abs(column - x));
            return distances.indexOf(Math.min(...distances)) === main.index;
          });
    return entry ? [{ value: entry.value, cost: 0 }] : [];
  });
  const kcals = pool(energies, 1.5);
  const pooled = Object.fromEntries(
    GRAM_NUTRIENTS.map((kind) => [kind, pool(candidates[kind], 0.11)])
  ) as Record<GramNutrient, Pooled[]>;

  const winner = pickCarbs(pooled, kcals, confirmed);
  if (!winner) return undefined;
  const sugars = pooled.sugar.filter(({ value }) => value <= winner.value + 0.1);
  if (pooled.sugar.length > 0 && sugars.length === 0) return undefined;

  const isLiquid = units.includes('ml');
  if (isLiquid && units.includes('g')) return undefined;
  const serving = servings.find(
    ({ amount, unit }) =>
      unit === (isLiquid ? 'ml' : 'g') &&
      (main.share === undefined || Math.abs(amount / 100 - main.share) < 0.001)
  );
  return {
    khPer100g: winner.value,
    ...(sugars[0] ? { sugarPer100g: sugars[0].value } : {}),
    ...(pooled.fiber[0] ? { fiberPer100g: pooled.fiber[0].value } : {}),
    ...(kcals[0] ? { kcalPer100g: kcals[0].value } : {}),
    ...(serving ? { servingGrams: serving.amount, servingUnit: serving.unit } : {}),
    isLiquid,
  };
}

function pickCarbs(
  { carbs, fat, protein, fiber }: Record<GramNutrient, Pooled[]>,
  kcals: Pooled[],
  confirmed: number[]
): Pooled | undefined {
  // An assumed misreading may not make up an energy balance against what was read plainly
  const plausible = (list: Pooled[]): (Pooled | undefined)[] => {
    const plain = Math.max(0, ...list.filter(({ cost }) => cost < 1).map(({ votes }) => votes));
    const usable = list.filter(({ cost, votes }) => cost < 1 || votes >= plain);
    return usable.length > 0 ? usable : [undefined];
  };

  const scored = carbs.map((carb) => {
    let closes = false;
    let verdict: ReturnType<typeof checkEnergy>;
    const rank = ['contradicts', 'unexplained', 'possible', 'balanced'];
    for (const kcal of kcals) {
      for (const f of plausible(fat)) {
        for (const p of plausible(protein)) {
          for (const b of plausible(fiber)) {
            const check = checkEnergy({
              khPer100g: carb.value,
              kcalPer100g: kcal.value,
              fatPer100g: f?.value,
              proteinPer100g: p?.value,
              fiberPer100g: b?.value,
            });
            if (check && (!verdict || rank.indexOf(check) > rank.indexOf(verdict))) verdict = check;
            if (!f || !p) continue;
            const total = 4 * carb.value + 9 * f.value + 4 * p.value + 2 * (b?.value ?? 0);
            const guesses = carb.cost + f.cost + p.cost + (b?.cost ?? 0);
            // Every guess adds freedom, so the sum must fit more closely
            const slack = Math.max(4, kcal.value * 0.02) / (1 + guesses);
            closes ||= Math.abs(total - kcal.value) <= slack;
          }
        }
      }
    }
    const isConfirmed = confirmed.some((value) => Math.abs(value - carb.value) <= 0.11);
    const witnesses =
      Math.min(2, carb.votes - 1) + (isConfirmed ? 1 : 0) + (closes ? 1 : 0) - carb.cost;
    // Acids, alcohol or unstated fiber may explain a rest once fat and protein are known
    const isOpen =
      verdict === 'unexplained' && !(fat.length > 0 && protein.length > 0 && carb.votes >= 3);
    // All passes may repeat the same misreading ("1,0 g" as "10 g"): votes alone prove nothing
    const isChecked = verdict !== undefined || isConfirmed;
    const possible =
      isChecked && verdict !== 'contradicts' && (!isOpen || isConfirmed) && witnesses > 0;
    return { ...carb, isConfirmed, witnesses: possible ? witnesses : 0 };
  });
  scored.sort((a, b) => b.witnesses - a.witnesses || a.cost - b.cost || b.votes - a.votes);
  const [winner, rival] = scored;
  if (!winner || winner.witnesses < 1) return undefined;
  if (rival && rival.witnesses >= winner.witnesses) return undefined;
  // An assumed misreading must not outweigh what two passes read plainly
  const others = scored.filter((other) => other !== winner && other.cost === 0);
  if (winner.cost > 0 && others.some(({ votes }) => votes > 1)) return undefined;
  // 7 and 1 look alike in some typefaces: a frequent second reading makes both doubtful
  if (!winner.isConfirmed && others.some(({ votes }) => votes * 2 >= winner.votes))
    return undefined;
  return winner;
}
