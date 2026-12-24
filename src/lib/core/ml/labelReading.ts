import { checkEnergy } from './energyCheck.ts';
import { readCarbCells, readLabelTable, type TablePass, type TableResult } from './labelTable.ts';
import { mentionsPer100 } from './nutritionColumns.ts';
import { parseNutritionText, type ParsedNutrition } from './nutritionParser.ts';
import type { OcrImageOptions } from './ocrImage.ts';
import { locateTable, toRegion, type OcrWord, type TableRegion } from './tableLayout.ts';
import type { RunningTextValue } from './runningText.ts';

export interface PageOptions extends OcrImageOptions {
  /**
   * `page`: looks for columns and paragraphs; `text`: one block, which keeps table rows together;
   * `sparse`: scattered text on a busy background
   */
  layout: 'page' | 'text' | 'sparse';
}

export interface PageReading {
  rawText: string;
  confidence?: number;
  /** In pixels of the photo */
  words: OcrWord[];
}

/** The photo of a label and the ways to read it. */
export interface LabelSource {
  width: number;
  height: number;
  readPage: (options: PageOptions) => Promise<PageReading>;
  readTable: (region: TableRegion, words: OcrWord[], textHeight: number) => Promise<TablePass>;
}

export interface LabelReading {
  rawText: string;
  confidence?: number;
  width: number;
  height: number;
  parsed: ParsedNutrition;
  /** Where the nutrition table is, with the words found there */
  table?: { region: TableRegion; words: OcrWord[] };
  /** Read, but not confirmed: only good for doubting a value the user enters */
  unconfirmedSugar?: number;
}

type ParsedPage = PageReading & { parsed: ParsedNutrition };

const BLOCK: PageOptions = { maxDimension: 1700, enlarge: true, layout: 'text' };
const FULL: PageOptions = { layout: 'page' };
const CLEANED: PageOptions = { maxDimension: 1700, enlarge: true, clean: true, layout: 'sparse' };
/** Different character sizes make Tesseract stumble over different places. */
const TABLE_TEXT_HEIGHTS = [32, 56] as const;
const MAX_DIFFERENCE = 0.2;
const LIQUID_BASIS = 'Werte scheinen sich auf 100 ml zu beziehen (Getränk/Flüssigkeit).';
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

function pickParsed(reading: ParsedPage, other: ParsedPage): ParsedPage | undefined {
  if (reading.parsed.khSupport === 'table') return reading;
  if (other.parsed.khSupport === 'table') return other;
  if (agrees(reading.parsed, other.parsed)) {
    // Only one pass may have read the "100 ml" of the header
    return other.parsed.isLiquid ? other : reading;
  }
  if (isUnopposed(reading.parsed, other.parsed)) return reading;
  return isUnopposed(other.parsed, reading.parsed) ? other : undefined;
}

/** Keeps the text, but none of the numbers that would end up in a calculation. */
function withoutCarbs(parsed: ParsedNutrition): ParsedNutrition {
  const { warnings } = parsed;
  return {
    ...parsed,
    khPer100g: undefined,
    khSupport: undefined,
    khPerServing: undefined,
    sugarPer100g: undefined,
    warnings: warnings.includes(NOT_RECOGNIZED) ? warnings : [...warnings, NOT_RECOGNIZED],
  };
}

function fromTable(
  table: TableResult,
  { ingredients, detectedLines }: ParsedNutrition
): ParsedNutrition {
  const { isLiquid, servingGrams, khPer100g } = table;
  return {
    ...table,
    khSupport: 'table',
    khPerServing:
      servingGrams === undefined ? undefined : Math.round(servingGrams * khPer100g) / 100,
    isLiquid: isLiquid || undefined,
    detectedLines,
    warnings: isLiquid ? [LIQUID_BASIS] : [],
    ...(ingredients ? { ingredients } : {}),
  };
}

/**
 * Reads a nutrition label. The whole photo shows where the table is; the table is then read enlarged
 * until its cells confirm each other (`readLabelTable`). Without a table the plain text has to do: a
 * value counts only if the text itself confirms it (serving column or energy balance), a second pass
 * reads the same, or the stated energy allows it and the second pass does not object. Everything
 * else is reported as "not recognized" rather than guessed.
 */
export async function readNutritionLabel(source: LabelSource): Promise<LabelReading> {
  const { width, height } = source;
  const pages: ParsedPage[] = [];
  const read = async (options: PageOptions): Promise<ParsedPage> => {
    const page = await source.readPage(options);
    const reading = { ...page, parsed: parseNutritionText(page.rawText) };
    pages.push(reading);
    return reading;
  };
  let region: TableRegion | undefined;
  let regionWords: OcrWord[] = [];
  const best = (): ParsedPage =>
    pages.reduce((a, b) => (b.parsed.detectedLines.length > a.parsed.detectedLines.length ? b : a));
  const finish = (parsed: ParsedNutrition): LabelReading => {
    const { rawText, confidence } = best();
    const table = region && { region, words: regionWords };
    return { rawText, confidence, width, height, parsed, table };
  };

  const locate = ({ words }: ParsedPage): void => {
    if (region) return;
    region = locateTable(words);
    if (region) regionWords = words;
  };
  const crops = new Map<number, TablePass>();
  const readCrop = async (textHeight: number): Promise<void> => {
    if (!region || crops.has(textHeight)) return;
    crops.set(textHeight, await source.readTable(region, regionWords, textHeight));
  };
  const solve = (): LabelReading | undefined => {
    const table = region;
    if (!table) return undefined;
    const passes = pages.map(({ words }) => ({ words: toRegion(words, table) }));
    const result = readLabelTable([...passes, ...crops.values()]);
    return result && finish(fromTable(result, best().parsed));
  };

  const [small, large] = TABLE_TEXT_HEIGHTS;
  const block = await read(BLOCK);
  locate(block);
  await readCrop(small);
  let solved = solve();
  if (solved) return solved;

  const full = await read(FULL);
  locate(full);
  if (!region) locate(await read(CLEANED));
  await readCrop(small);
  solved = solve();
  if (solved) return solved;
  await readCrop(large);
  solved = solve();
  if (solved) return solved;

  // Plain text cannot tell which column a number belongs to, so the reference must have been read
  const picked = pickParsed(full, block);
  const hasBasis = pages.some(({ rawText }) => mentionsPer100(rawText.split('\n')));
  return picked && hasBasis
    ? { ...finish(picked.parsed), rawText: picked.rawText }
    : rejectCarbs(finish(best().parsed));
}

/** Drops the values of a reading that turned out to be unreliable. */
export function rejectCarbs(reading: LabelReading): LabelReading {
  const { parsed } = reading;
  return { ...reading, parsed: withoutCarbs(parsed), unconfirmedSugar: parsed.sugarPer100g };
}

/** Takes over a value that running text proves by its energy balance, where the table proved none. */
export function useRunningText(reading: LabelReading, value: RunningTextValue): LabelReading {
  const { khPer100g, kcalPer100g, isLiquid } = value;
  const { detectedLines, ingredients } = reading.parsed;
  const parsed: ParsedNutrition = {
    khPer100g,
    kcalPer100g,
    khSupport: 'energy',
    isLiquid: isLiquid || undefined,
    detectedLines,
    warnings: isLiquid ? [LIQUID_BASIS] : [],
    ...(ingredients ? { ingredients } : {}),
  };
  return { ...reading, parsed };
}

/**
 * Whether another photo of the same label, read once, supports the value. A pass without any carbs
 * row says nothing, which is enough only for a value the table has already confirmed by itself.
 */
export function isConfirmedBy({ parsed }: LabelReading, pass: TablePass): boolean {
  const { khPer100g, khPerServing, khSupport } = parsed;
  const read = readCarbCells(pass);
  if (read.length === 0) return khSupport === 'table';
  return [khPer100g, khPerServing].some(
    (expected) => expected !== undefined && read.some((value) => Math.abs(value - expected) < 0.06)
  );
}
