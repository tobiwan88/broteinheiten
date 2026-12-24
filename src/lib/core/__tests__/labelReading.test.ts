import { describe, expect, it, vi } from 'vitest';
import { isConfirmedBy, readNutritionLabel, rejectCarbs, type PageOptions } from '../ml/labelReading.ts';
import type { TablePass } from '../ml/labelTable.ts';
import type { OcrWord } from '../ml/tableLayout.ts';

interface Passes {
  block?: string;
  full?: string;
  cleaned?: string;
  /** Text of the enlarged table */
  crop?: string;
  largeCrop?: string;
}

/** Lays the text out as a table: every line a row, every "|" the start of a new column. */
function toWords(text: string): OcrWord[] {
  return text.split('\n').flatMap((line, row) =>
    line.split('|').flatMap((cell, column) => {
      let x = column * 400;
      return cell
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => {
          const x0 = x;
          x += word.length * 10 + 8;
          return { text: word, x0, x1: x - 8, y0: row * 40, y1: row * 40 + 20, line: row };
        });
    })
  );
}

/** Reads a label whose positions hold in every pass, as if each crop covered the whole photo. */
async function read({ block = '', full = '', cleaned = '', crop = '', largeCrop = crop }: Passes) {
  const passes: string[] = [];
  const result = await readNutritionLabel({
    width: 1000,
    height: 1000,
    readPage: vi.fn(async ({ layout }: PageOptions) => {
      const name = { text: 'block', page: 'full', sparse: 'cleaned' }[layout];
      const rawText = { text: block, page: full, sparse: cleaned }[layout];
      passes.push(name);
      return { rawText: rawText.replace(/\|/g, ' '), words: toWords(rawText) };
    }),
    readTable: vi.fn(async (region, _words, textHeight): Promise<TablePass> => {
      passes.push(`table${textHeight}`);
      const left = region.centerX - region.width / 2;
      const top = region.centerY - region.height / 2;
      return {
        words: toWords(textHeight < 40 ? crop : largeCrop).map((word) => ({
          ...word,
          x0: word.x0 - left,
          x1: word.x1 - left,
          y0: word.y0 - top,
          y1: word.y1 - top,
        })),
      };
    }),
  });
  return { ...result, passes };
}

const table = (carbs: string, energy = '1046 kJ / 250 kcal') =>
  [
    'Nährwerte | 100 g',
    `Energie | ${energy}`,
    'Fett | 2,0 g',
    `Kohlenhydrate | ${carbs}`,
    'davon Zucker | 3,1 g',
    'Eiweiß | 8,0 g',
  ].join('\n');
const label = (carbs: string, more = '') => `pro 100 g\n${more}\nKohlenhydrate ${carbs}`;
const energy = 'Energie 250 kcal';

describe('readNutritionLabel', () => {
  it('stops as soon as the enlarged table confirms the page', async () => {
    const { parsed, passes } = await read({ block: table('50,0 g'), crop: table('50,0 g') });
    expect(parsed).toMatchObject({ khPer100g: 50, sugarPer100g: 3.1, kcalPer100g: 250 });
    expect(passes).toEqual(['block', 'table32']);
  });

  it('keeps reading while the passes contradict each other', async () => {
    const { parsed, passes } = await read({
      block: table('60,0 g', ''),
      full: table('50,0 g', ''),
      crop: table('50,0 g', ''),
      largeCrop: table('50,0 g'),
    });
    expect(parsed.khPer100g).toBe(50);
    expect(passes).toEqual(['block', 'table32', 'full', 'table56']);
  });

  it('looks for the table on the cleaned photo when both other pages show none', async () => {
    const { parsed, passes } = await read({ cleaned: table('50,0 g'), crop: table('50,0 g') });
    expect(parsed.khPer100g).toBe(50);
    expect(passes).toEqual(['block', 'full', 'cleaned', 'table32']);
  });

  it('knows the unit of a label per 100 ml', async () => {
    const drink = table('11,0 g', '201 kJ / 48 kcal')
      .replace('100 g', '100 ml')
      .replace('2,0 g', '0,1 g')
      .replace('8,0 g', '0,5 g');
    const { parsed } = await read({ block: drink, crop: drink });
    expect(parsed).toMatchObject({ khPer100g: 11, isLiquid: true });
  });

  describe('without a readable table', () => {
    it('accepts what two pages read alike', async () => {
      const { parsed } = await read({ full: label('52,0 g'), block: label('52,0 g') });
      expect(parsed.khPer100g).toBe(52);
    });

    it('keeps the unit when only one page read "100 ml"', async () => {
      const { parsed } = await read({
        full: 'Kohlenhydrate 5,5 g',
        block: 'pro 100 ml\nKohlenhydrate 5,5 g',
      });
      expect(parsed).toMatchObject({ khPer100g: 5.5, isLiquid: true });
    });

    it.each(['full', 'block'])('accepts a value of the %s page the energy allows', async (page) => {
      const { parsed } = await read({ [page]: label('52,0 g', energy) });
      expect(parsed.khPer100g).toBe(52);
    });

    it('takes a page that confirms itself over one without support', async () => {
      const { parsed } = await read({
        full: label('37 g'),
        block: 'pro 100 g | pro Portion (6 g)\nKohlenhydrate 61,5 g 3,7 g',
      });
      expect(parsed.khPer100g).toBe(61.5);
    });

    it.each<[string, Passes]>([
      ['a value nothing supports (5.3 read as 53)', { full: label('53', 'davon Zucker 45') }],
      [
        'pages that differ (17 read as 7)',
        { full: label('7 g', energy), block: label('17 g', energy) },
      ],
      [
        'a value the energy of the other page rules out',
        { full: label('37 g', energy), block: 'pro 100 g\nEnergie 88 kcal' },
      ],
      [
        'values whose reference was not read, even if they agree with the energy',
        { full: `${energy}\nKohlenhydrate 52,0 g`, block: `${energy}\nKohlenhydrate 52,0 g` },
      ],
    ])('reports no value for %s', async (_name, passes) => {
      const { parsed } = await read(passes);
      expect(parsed).toMatchObject({
        khPer100g: undefined,
        khPerServing: undefined,
        sugarPer100g: undefined,
      });
      expect(parsed.warnings).toContain(
        'Kohlenhydrate pro 100 g konnten nicht sicher erkannt werden.'
      );
    });
  });
});

describe('second frame', () => {
  const pass = (carbs: string): TablePass => ({ words: toWords(table(carbs)) });

  it('has to show the same value', async () => {
    const reading = await read({ block: table('50,0 g'), crop: table('50,0 g') });
    expect(isConfirmedBy(reading, pass('50,0 g'))).toBe(true);
    expect(isConfirmedBy(reading, pass('30,0 g'))).toBe(false);
  });

  it('that shows no carbs is enough for a value the table confirmed itself, and only for that', async () => {
    const reading = await read({ block: table('50,0 g'), crop: table('50,0 g') });
    const nothing = { words: [] };
    expect(isConfirmedBy(reading, nothing)).toBe(true);
    const { parsed } = reading;
    expect(isConfirmedBy({ ...reading, parsed: { ...parsed, khSupport: 'energy' } }, nothing)).toBe(false);
  });

  it('that contradicts leaves no carbs, but the sugar to compare with', async () => {
    const rejected = rejectCarbs(await read({ block: table('50,0 g'), crop: table('50,0 g') }));
    expect(rejected.parsed.khPer100g).toBeUndefined();
    expect(rejected.parsed.sugarPer100g).toBeUndefined();
    expect(rejected.unconfirmedSugar).toBe(3.1);
    expect(rejected.table).toBeDefined();
  });
});
