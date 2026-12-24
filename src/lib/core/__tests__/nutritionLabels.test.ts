import { describe, expect, it } from 'vitest';
import { parseNutritionText, type ParsedNutrition } from '../ml/nutritionParser.ts';
import { parseOcrNumber, readGramCells, readKcalCells } from '../ml/ocrNumbers.ts';

type Expected = Partial<
  Pick<
    ParsedNutrition,
    | 'khPer100g'
    | 'khSupport'
    | 'sugarPer100g'
    | 'fiberPer100g'
    | 'kcalPer100g'
    | 'khPerServing'
    | 'servingGrams'
    | 'servingUnit'
    | 'isLiquid'
  >
>;
type LabelCase = [name: string, label: string, expected: Expected];

function expectLabel(label: string, expected: Expected): void {
  expect(parseNutritionText(label)).toMatchObject(expected);
}

const none = { khPer100g: undefined } as const;

describe('column order', () => {
  it.each<LabelCase>([
    [
      'DE 100 g first',
      'Nährwerte pro 100 g | pro Portion (30 g)\nEnergie 1650 kJ / 394 kcal 495 kJ / 118 kcal\nKohlenhydrate 60 g 18 g\ndavon Zucker 20 g 6 g',
      { khPer100g: 60, khPerServing: 18, sugarPer100g: 20, kcalPer100g: 394, servingGrams: 30, servingUnit: 'g' },
    ],
    [
      'DE serving first',
      'Nährwerte pro Portion (30 g) | pro 100 g\nEnergie 495 kJ / 118 kcal 1650 kJ / 394 kcal\nKohlenhydrate 18 g 60 g\ndavon Zucker 6 g 20 g\nBallaststoffe 1,5 g 5 g',
      { khPer100g: 60, khPerServing: 18, sugarPer100g: 20, fiberPer100g: 5, kcalPer100g: 394, servingGrams: 30 },
    ],
    ['DE serving first, one line', 'pro Portion (30 g) | pro 100 g Kohlenhydrate 18 g 60 g', { khPer100g: 60, khPerServing: 18 }],
    ['DE serving first on separate header lines', 'pro Portion\n(30 g)\npro 100 g\nKohlenhydrate 18 g 60 g', { khPer100g: 60 }],
    ['DE serving first with % column', 'je Portion 30 g | %RI | je 100 g\nKohlenhydrate 18 g 7 % 60 g', { khPer100g: 60, khPerServing: 18 }],
    ['DE serving first without size', 'pro Portion | pro 100 g\nKohlenhydrate 18,5 g 61,7 g', { khPer100g: 61.7, khPerServing: 18.5, servingGrams: undefined }],
    ['DE serving first, large portion', 'je Portion (350 g) je 100 g\nKohlenhydrate 49 g 14 g', { khPer100g: 14, khPerServing: 49, servingGrams: 350 }],
    ['DE piece first', 'pro Riegel (25 g) pro 100 g\nKohlenhydrate 15 g 60 g', { khPer100g: 60, servingGrams: 25 }],
    ['DE size columns, small first', 'Nährwerte 30 g | 100 g\nKohlenhydrate 18 g 60 g', { khPer100g: 60 }],
    ['EN 100 g first', 'Typical values per 100g per 30g serving\nCarbohydrate 60g 18g\nof which sugars 20g 6g', { khPer100g: 60, sugarPer100g: 20, servingGrams: 30 }],
    ['EN serving first', 'Per 30g serving | Per 100g\nEnergy 118 kcal 394 kcal\nCarbohydrate 18g 60g\nof which sugars 6.0g 20g', { khPer100g: 60, sugarPer100g: 20, kcalPer100g: 394 }],
    ['RU 100 г first', 'на 100 г | на порцию (40 г)\nУглеводы 70,0 г 28,0 г', { khPer100g: 70, khPerServing: 28, servingGrams: 40 }],
    ['RU serving first', 'на порцию (40 г) | на 100 г\nУглеводы 28,0 г 70,0 г\nв том числе сахара 8 г 20 г', { khPer100g: 70, khPerServing: 28, sugarPer100g: 20 }],
    ['drink, glass first', 'pro 250 ml | pro 100 ml\nKohlenhydrate 26,5 g 10,6 g', { khPer100g: 10.6, khPerServing: 26.5, servingGrams: 250, servingUnit: 'ml', isLiquid: true }],
    ['drink, 100 ml first', '100 ml | 250 ml\nKohlenhydrate 10,6 g 26,5 g', { khPer100g: 10.6, khPerServing: 26.5, servingGrams: 250, servingUnit: 'ml' }],
    ['serving block before 100 g block', 'Pro Portion (30 g):\nKohlenhydrate 18 g\nPro 100 g:\nKohlenhydrate 60 g', { khPer100g: 60, khPerServing: 18 }],
    ['100 g block before serving block', 'Pro 100 g:\nKohlenhydrate 60 g\nPro Portion (30 g):\nKohlenhydrate 18 g', { khPer100g: 60 }],
    ['damaged 100 g block is not replaced by the serving block', 'Pro 100 g:\nKohlenhydrate 6B,2 g\nPro Portion:\nKohlenhydrate 18 g', none],
    ['declaration line is no column', 'Portionsgröße: 30 g\nNährwerte pro 100 g\nKohlenhydrate 60 g', { khPer100g: 60, khPerServing: 18, servingGrams: 30 }],
    ['number of portions is no column', 'Packung enthält 5 Portionen\nNährwerte pro 100 g\nKohlenhydrate 60 g', { khPer100g: 60, servingGrams: undefined }],
    ['split value lines', 'pro Portion (30 g)\npro 100 g\nKohlenhydrate\n18 g\n60 g\ndavon Zucker\n6 g\n20 g', { khPer100g: 60, sugarPer100g: 20 }],
    ['pure sugar keeps its 100 g value', 'pro 100 g | pro Portion (5 g)\nKohlenhydrate 100 g 5 g', { khPer100g: 100, khPerServing: 5 }],
    ['basis inside the value line', 'Kohlenhydrate pro 100 g 52 g', { khPer100g: 52 }],
    ['OCR-glued header', '| o/100g| /Portion75g %RI\nKohlenhydrate 48,0 g 36 g 14%', { khPer100g: 48, khPerServing: 36, servingGrams: 75 }],
    ['misread size contradicts its column', 'pro 100 g | pro Portion (167 g)\nKohlenhydrate 34,4 g 5,8 g', { khPer100g: 34.4, khPerServing: undefined, servingGrams: undefined }],
    ['ml serving on a powder table', 'je 100 g | je Portion (250 ml) zubereitet\nKohlenhydrate 60 g 15 g', { khPer100g: 60, servingGrams: undefined, servingUnit: undefined }],
    ['lost header, size decides order', 'Kohlenhydrate 18 g 60 g\n1 Portion = 30 g', { khPer100g: 60 }],
  ])('%s', (_name, label, expected) => expectLabel(label, expected));

  it.each<LabelCase>([
    ['serving first, only one value left', 'pro Portion (30 g) | pro 100 g\nKohlenhydrate 18 g', none],
    ['values contradict serving size', 'pro Portion (30 g) | pro 100 g\nKohlenhydrate 18 g 36 g', none],
    ['values contradict header order', 'pro 100 g | pro Portion (30 g)\nKohlenhydrate 18 g 60 g', none],
    ['serving first, bare % instead of second value', 'pro Portion | pro 100 g\nKohlenhydrate 18 g 7', none],
    ['kcal rules out a lost decimal', 'per 100g / je 100g\nEnergia/Energie Bi ae 19/36 kcal\nCarboidrati/Kohlenhydrate 51g', none],
    ['rising columns without order', 'Nährwerte\nKohlenhydrate 18 g 60 g', none],
    ['serving mentioned, basis unknown', 'Nährwerte Portion 30 g\nKohlenhydrate 18 g', none],
    ['column-wise OCR', 'Nährwerte pro 100 g\nFett\nKohlenhydrate\n12,5 g\n60 g', none],
  ])('rejects: %s', (_name, label, expected) => expectLabel(label, expected));
});

describe('dangerous misreads (OCR texts from the label benchmark)', () => {
  it.each<LabelCase>([
    ['4.2 -> 42: fat leaves no energy for it', 'o/100g| 9/Portion 30g %RI\nEnergie 2989 KJ/725 kcal} 897 kI/218\nFett 74g] - ~ 2149 31%\nKohlenhydrate  42g|. es Saeed %', none],
    ['4.2 -> 42 with the fat read correctly', 'je 100 g\nEnergie 725 kcal\nFett 71,4 g\nKohlenhydrate 42 g\ndavon Zucker 4,1 g', none],
    ['5.3 -> 53: decimal point lost everywhere, no energy', 'Durchschnittliche Nährwerte je 100g\nEnergie Sas BAW / 56 ke\nKohlenhydrate = 53\n- davon Zucker — 45', { khSupport: undefined }],
    ['5.3 -> 53 with the energy read', 'je 100g\nEnergie 234 kJ / 56 kcal\nKohlenhydrate 53 g\ndavon Zucker 45 g', none],
    ['64 -> 8.8: columns taken for serving first', 'Nährwerte je je Stück %*\n100g 13,89 je Stick\nKohlenhydrate (g) 64,0 8,8 3\ndavon Zucker () 35,8 4,9 5', { khPer100g: 64 }],
    ['60 -> 30: serving column first, size unknown', ') ns Portionen pro Packung: 1 Portionsgrösse. SOG ?\n> 7; Nährwertinformation /1009 150 9 (%*)\nKohlenhydrate 60 9 30 g (12%)', none],
    ['57.5 -> 86: less than its sugar', 'währwerle je100g 8 tion Wr Den\nKohlenhydrate | (g) os | 86 -\n= davon Zucker | (g) | 96,3 | Yun', none],
    ['17 -> 7: nothing supports the value', 'Energie [921 7214 kcal 138 KJ/8,8 kcal]\n[Kohlenhydrate 7g 0,79\ndavon Zucker 059 <05', { khSupport: undefined }],
    ['17 -> 7: energy balance too low', 'pro 100 g\nEnergie 214 kcal\nFett 8 g\nKohlenhydrate 7 g\nEiweiß 9 g', none],
    ['2.8 -> 1.4: 100 ml column taken for the serving', 'o/i00 ml| a/Portion 200 ml %RI\nEnergie 101 k3/24 kcal 203 KJ/48 kcal 2%\nKohlenhydrate 2,8 g 58g 2%', none],
    ['serving only, but two values', 'pro Portion (30 g)\nKohlenhydrate 18 g 42 g', none],
  ])('%s', (_name, label, expected) => expectLabel(label, expected));

  it.each<[string, ParsedNutrition['khSupport'], string]>([
    ['serving column', 'table', 'pro 100 g | pro Portion (30 g)\nKohlenhydrate 58,4 g 17,5 g'],
    ['energy balance', 'table', 'pro 100 g\nEnergie 394 kcal\nFett 12,5 g\nKohlenhydrate 58,4 g\nBallaststoffe 6,2 g\nEiweiß 9,0 g'],
    ['energy without the rest', 'energy', 'pro 100 g\nEnergie 394 kcal\nKohlenhydrate 58,4 g'],
    ['both commas may be lost', undefined, 'pro 100 g | pro Portion (30 g)\nKohlenhydrate 42 g 13 g'],
    ['nothing', undefined, 'pro 100 g\nKohlenhydrate 58,4 g'],
  ])('support by %s: %s', (_name, khSupport, label) => {
    expect(parseNutritionText(label).khPer100g).toBeDefined();
    expect(parseNutritionText(label).khSupport).toBe(khSupport);
  });
});

describe('any reference unit', () => {
  it.each<LabelCase>([
    ['half a pizza', 'Nährwerte je 1/2 Pizza (175 g)\nKohlenhydrate 47,3 g', { khPer100g: 27, khPerServing: 47.3, servingGrams: 175 }],
    ['bag', 'Nährwerte pro Beutel (40 g)\nKohlenhydrate 26 g', { khPer100g: 65, khPerServing: 26 }],
    ['bag in the value line', 'Kohlenhydrate pro Beutel (40 g) 26 g', { khPer100g: 65 }],
    ['cup', 'je Tasse (200 ml)\nKohlenhydrate 18 g', { khPer100g: 9, isLiquid: true }],
    ['plate', 'pro Teller (ca. 300 g)\nKohlenhydrate 45 g', { khPer100g: 15 }],
    ['two words', 'je zubereitetem Brötchen (60 g)\nKohlenhydrate 30 g', { khPer100g: 50 }],
    ['100 g first', 'je 100 g | je Beutel (40 g)\nKohlenhydrate 65 g 26 g', { khPer100g: 65, khPerServing: 26 }],
    ['100 g second', 'je Beutel (40 g) | je 100 g\nKohlenhydrate 26 g 65 g', { khPer100g: 65, khPerServing: 26 }],
    ['size unknown', 'je Teller\nKohlenhydrate 45 g', { khPer100g: undefined, khPerServing: 45 }],
    ['the energy balance does not prove the basis', 'je Tasse\nEnergie 394 kcal\nFett 12,5 g\nKohlenhydrate 58,4 g\nBallaststoffe 6,2 g\nEiweiß 9,0 g', none],
  ])('%s', (_name, label, expected) => expectLabel(label, expected));
});

describe('columns with different bases', () => {
  const values = '\nEnergie 380 kcal 45 kcal\nKohlenhydrate 80 g 9 g\ndavon Zucker 75 g 8 g';
  it.each<LabelCase>([
    ['powder, then prepared', `je 100 g Pulver je 100 ml zubereitet${values}`, { khPer100g: 80, isLiquid: undefined, sugarPer100g: 75, kcalPer100g: 380 }],
    ['header on two lines', `je 100 g Pulver\nje 100 ml zubereitet${values}`, { khPer100g: 80, isLiquid: undefined }],
    ['prepared, then powder', 'je 100 ml zubereitet | je 100 g Pulver\nEnergie 45 kcal 380 kcal\nKohlenhydrate 9 g 80 g', { khPer100g: 9, isLiquid: true }],
    ['one of the two values lost', 'je 100 g Pulver je 100 ml zubereitet\nKohlenhydrate 9 g', none],
    ['raw and cooked, both per 100 g', '100 g unzubereitet 100 g zubereitet\nKohlenhydrate 72 g 25 g', none],
    ['preparation hint below the table', 'pro 100 g\nKohlenhydrate 80 g\nZubereitung: 20 g mit 100 ml Wasser verrühren', { khPer100g: 80, isLiquid: undefined }],
    ['raw only', 'Unzubereitet pro 100 g\nKohlenhydrate 72 g', { khPer100g: 72 }],
  ])('%s', (_name, label, expected) => expectLabel(label, expected));
});

describe('serving-only labels', () => {
  it.each<LabelCase>([
    ['US grams', 'Nutrition Facts\nServing size 30 g\nTotal Carbohydrate 22 g 8%', { khPer100g: 73.3, khPerServing: 22, servingGrams: 30 }],
    ['US household measure', 'Nutrition Facts\n8 servings per container\nServing size 2/3 cup (55g)\nAmount per serving\nTotal Carbohydrate 37g 13%\nDietary Fiber 4g 14%', { khPer100g: 67.3, khPerServing: 37, servingGrams: 55, servingUnit: 'g', fiberPer100g: 7.3 }],
    ['US drink', 'Serving size 1 cup (240 mL)\nTotal Carbohydrate 26 g', { khPer100g: 10.8, servingGrams: 240, servingUnit: 'ml', isLiquid: true }],
    ['US lost percent sign', 'Serving size 35 g\nTotal Carbohydrate 20 g 7', { khPer100g: 57.1 }],
    ['DE', 'Nährwerte pro Portion (30 g)\nKohlenhydrate 18 g', { khPer100g: 60, khPerServing: 18 }],
    ['RU', 'на порцию (40 г)\nУглеводы 28 г', { khPer100g: 70, khPerServing: 28 }],
    ['unknown size', 'Nutrition Facts\nAmount per serving\nTotal Carbohydrate 22 g', { khPer100g: undefined, khPerServing: 22 }],
    ['damaged size', 'Serving size 3S g\nTotal Carbohydrate 22 g', { khPer100g: undefined, servingGrams: undefined }],
    ['more carbs than serving', 'Serving size 30 g\nTotal Carbohydrate 42 g', none],
    ['net weight is no 100 g column', 'Net Wt 100 g\nServing size 30 g\nTotal Carbohydrate 22 g', { khPer100g: 73.3 }],
  ])('%s', (_name, label, expected) => expectLabel(label, expected));
});

describe('serving size', () => {
  const table = '\nNährwerte pro 100 g\nKohlenhydrate 50 g';
  it.each<[string, number | undefined]>([
    ['Portion: 4O g', 40],
    ['Portion 12,5 g (1 Stück)', 12.5],
    ['1 Riegel = 25 g', 25],
    ['Eine Packung enthält 4 Portionen à 30 g', 30],
    ['1 Portion = 2 Kekse (25 g)', 25],
    ['Portion (1 2,5 g)', undefined],
    ['Portion 30-40 g', undefined],
    ['Portion 1.200 g', undefined],
    ['Portion 1 200 g', undefined],
    ['Portion (B0 g)', undefined],
    ['Portion 200 ml zubereitet', undefined],
    ['Eine Portion enthält 18 g Kohlenhydrate', undefined],
  ])('%s -> %s', (line, amount) => {
    expectLabel(line + table, {
      khPer100g: 50,
      servingGrams: amount,
      servingUnit: amount === undefined ? undefined : 'g',
    });
  });
});

describe('damaged numbers', () => {
  it.each([
    '5B,2 g', '5S g', '5§,2 g', '1$ g', '?2,5 g', '12,? g', '12 .5 g', '12 , 5 g', '58, g', '12_5 g', '12*5 g', '12 5 g', '12 50 g', '12 S g', '12, 5 g', '5 8 g', '58,B g', '5?B g', '58:4 g', '58·4 g', "58'4 g",
    '5,8,2 g', '58,4B g', 'S8,4 g', '|2,5 g', '1|,5 g', '5| g', ',5 g', '099 g', '949', '1.200 g', '58,409 g', '1 200 g',
  ])('rejects "%s"', (value) => {
    expectLabel(`Nährwerte pro 100 g\nKohlenhydrate ${value}`, none);
    // Der nächste Nährstoffwert darf nie nachrücken
    expectLabel(`Nährwerte pro 100 g\nKohlenhydrate ${value}\n24,1 g`, none);
  });

  it.each<[string, number]>([
    ['58,4 g', 58.4], ['58.4g', 58.4], ['3,09', 3], ['56,88', 56.8], ['56,88 g', 56.9], ['5O,5 q', 50.5], ['l2,5 g', 12.5], ['60 9', 60], ['87.0 9 OV', 87], ['<0,5 g', 0.5], ['< 0.5g', 0.5],
    ['| 52,0 g |', 52], ['|52,0 g|', 52], ['........ 7,1 g', 7.1], ['.......7,1g', 7.1], ['0 g', 0], ['0,125 g', 0.1], ['(g) 64,0', 64], ['58,4 g*', 58.4],
  ])('reads "%s" as %s', (value, kh) => {
    expectLabel(`Nährwerte pro 100 g\nKohlenhydrate ${value}`, { khPer100g: kh });
  });

  it('keeps column positions', () => {
    const values = (text: string) => readGramCells(text).map((cell) => cell?.value ?? null);
    expect(values('58,4g/17,5g')).toEqual([58.4, 17.5]);
    expect(values('10,6g26,5g')).toEqual([10.6, 26.5]);
    expect(values('6B,2 g 18 g')).toEqual([null, 18]);
    expect(values('18 g 6B,2 g')).toEqual([18, null]);
    expect(values('60 9 30 g')).toEqual([60, 30]);
  });
});

describe('thousands separators', () => {
  it.each<[string, number | undefined]>([
    ['1.200', 1200], ['1,200', 1200], ['1 200', 1200], ["1'200", 1200], ['12.500', 12500], ['0,125', 0.125], ['1.25', 1.25],
    ['1.2345', undefined], ['12.3.4', undefined], ['099', undefined], ['lO', undefined],
  ])('parseOcrNumber("%s") -> %s', (raw, value) => expect(parseOcrNumber(raw)).toBe(value));

  it.each<[string, number | null | undefined]>([
    ['Energie 1.540 kJ', 368], ['Energie 1 540 kJ', 368], ['Energie 1.540 kJ / 368 kcal', 368], ['Energie 1540kJ/368kcal', 368],
    ['Energie 1650/394 kcal', 394], ['Energie 3 68 kcal', null], ['Energie 5B5 kcal', null], ['Energie', undefined],
    ['Energie (kJ/kcal) 2177/521 479/115', 521], ['ENERGIE kcal 369', 369], ['Energie 1650/12', undefined],
  ])('%s -> %s kcal', (line, kcal) => {
    const [first] = readKcalCells(line);
    expect(first ? first.value : first).toBe(kcal);
  });
});
