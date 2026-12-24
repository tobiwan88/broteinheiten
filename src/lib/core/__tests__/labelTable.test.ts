import { describe, expect, it } from 'vitest';
import { candidatesOf, readLabelTable } from '../ml/labelTable.ts';
import { layoutRows, locateTable, rowText, toRegion, type OcrWord } from '../ml/tableLayout.ts';
import { findNutrientRows } from '../ml/tableNutrients.ts';

/** Lays text out as a table: every line a row, every "|" the start of a new column. */
function toWords(text: string, slope = 0): OcrWord[] {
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
          const y0 = row * 40 + ((x0 + x - 8) / 2) * slope;
          return { text: word, x0, x1: x - 8, y0, y1: y0 + 20, line: row };
        });
    })
  );
}
const readAll = (...passes: string[]) =>
  readLabelTable(passes.map((text) => ({ words: toWords(text) })));

describe('readLabelTable', () => {
  const table = (carbs: string, energy: string, heading = '100 g') =>
    `| ${heading}\nEnergie | ${energy}\nFett | 4,3 g\nKohlenhydrate | ${carbs}\nEiweiß | 6,4 g`;

  it('takes the value that closes the energy balance', () => {
    expect(readAll(table('78,9 g', '391 kcal'), table('78,9 g', '391 kcal'))).toMatchObject({
      khPer100g: 78.9,
      kcalPer100g: 391,
      isLiquid: false,
    });
  });

  it.each<[string, string[]]>([
    ['a misreading every pass repeats (78.9 as 18.9)', Array(3).fill(table('18,9 g', '391 kcal'))],
    ['a lost decimal point without an energy value (1.0 as 10)', Array(4).fill(table('10 g', ''))],
    ['a unit read as a digit ("g 6,0" as 96)', Array(4).fill(table('96,0', '75 kcal'))],
    ['a column whose reference is unreadable', Array(3).fill(table('78,9 g', '391 kcal', ''))],
    ['a column per serving', Array(3).fill(table('78,9 g', '391 kcal', 'pro Riegel'))],
  ])('rejects %s', (_name, passes) => {
    expect(readAll(...passes)).toBeUndefined();
  });

  const columns = (heading: string, carbs: string) =>
    `| ${heading}\nEnergie | 484 kcal | 145 kcal\nFett | 23,1 g | 6,9 g\n` +
    `Kohlenhydrate | ${carbs}\nEiweiß | 7,7 g | 2,3 g`;

  it.each(['100 g | pro 30 g', '109 | 309'])('knows the columns by their ratio: %s', (heading) => {
    const result = readAll(
      columns(heading, '60,2 g | 18,1 g'),
      columns(heading, '60,2 g | 18,1 g')
    );
    expect(result?.khPer100g).toBe(60.2);
  });

  it('finds the 100 g column on the right', () => {
    const swapped =
      '| pro 30 g | 100 g\nFett | 6,9 g | 23,1 g\nKohlenhydrate | 18,1 g | 60,2 g\nEiweiß | 2,3 g | 7,7 g';
    expect(readAll(swapped, swapped)?.khPer100g).toBe(60.2);
  });

  it('does not let a rounded serving value confirm a guess (54 g as 549)', () => {
    const text =
      '| 100 g | pro 30 g\nFett | 30,1 g | 9,0 g\nKohlenhydrate | 549 | 16 g\nEiweiß | 6,6 g | 2,0 g';
    expect(readAll(text, text)?.khPer100g).not.toBe(54.9);
  });

  it('uses numbers read character by character', () => {
    const words = toWords(table('?', '391 kcal'));
    const numbers = [
      { kind: 'carbs' as const, row: 2, x: 430, candidates: [{ value: 78.9, cost: 0 }] },
    ];
    expect(
      readLabelTable([
        { words, numbers },
        { words, numbers },
      ])?.khPer100g
    ).toBe(78.9);
  });

  it.each([
    ['184kJ | 44kcal', 44],
    ['kcal 44', 44],
    ['1BOKJ / 43 kcal', 43],
    ['184/44', 44],
  ])('reads the energy in "%s"', (energy, kcal) => {
    const text = `| 100 ml\nEnergie | ${energy.replace('|', '/')}\nFett | 0 g\nKohlenhydrate | 10,8 g\nEiweiß | 0 g`;
    expect(readAll(text, text)).toMatchObject({
      khPer100g: 10.8,
      kcalPer100g: kcal,
      isLiquid: true,
    });
  });
});

describe('candidatesOf', () => {
  it.each<[string, number[]]>([
    ['46,9 g', [46.9]],
    ['3,09', [3]],
    ['469 g', [46.9]],
    ['229', [22, 2.2]],
    ['12 g', [12, 1.2]],
    ['058', []],
    ['abc', []],
  ])('%s', (text, values) => {
    expect(candidatesOf(text).map(({ value }) => value)).toEqual(values);
  });
});

describe('findNutrientRows', () => {
  const kinds = (text: string) =>
    findNutrientRows(layoutRows(toWords(text))).map(({ kind, row }) => [kind, rowText(row)]);

  it('tolerates misread letters and tells sugar and saturates apart', () => {
    expect(
      kinds('Kohlenhyorate 5 g\ndavon Zucker 1 g\nFett, davon gesättigte Fettsäuren 2 g')
    ).toEqual([
      ['carbs', 'Kohlenhyorate 5 g'],
      ['sugar', 'davon Zucker 1 g'],
      ['other', 'Fett, davon gesättigte Fettsäuren 2 g'],
    ]);
  });

  it('assigns values centered between the two lines of a name', () => {
    expect(kinds('Glucides Kohlenhydrate\n| 60g 18g\nKolhydrat Kulhydrat')).toHaveLength(3);
    // The next line is a different nutrient: the number may belong to either
    expect(kinds('Kohlenhydrate\n| 60g 18g\nEiweiß')).toHaveLength(2);
  });
});

describe('locateTable', () => {
  const text =
    'Nährwerte | 100 g\nEnergie | 250 kcal\nFett | 2 g\nKohlenhydrate | 50 g\nEiweiß | 8 g';

  it('finds a tilted table and levels it', () => {
    const words = toWords(text, 0.1);
    const region = locateTable(words);
    expect(region?.angle).toBeCloseTo(Math.atan(0.1), 1);
    if (!region) return;
    const [name, value] = toRegion(words, region).filter(({ line }) => line === 3);
    expect(Math.abs((name?.y0 ?? 0) - (value?.y0 ?? 99))).toBeLessThan(5);
  });

  it('needs more than one nutrient name', () => {
    expect(locateTable(toWords('Zutaten: Zucker, Wasser, Salzstangen'))).toBeUndefined();
  });
});
