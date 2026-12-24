import { describe, expect, it } from 'vitest';
import { detectScript, hasCyrillic, translateTableText, translateTableWords } from '../ml/labelScript.ts';
import { readLabelTable } from '../ml/labelTable.ts';
import { hasPaddleModels, PADDLE_FILES } from '../ml/paddleModels.ts';
import { decodeLine, findTextBoxes, parseCharacters, toWords } from '../ml/paddleText.ts';
import { turnRegion, type OcrWord } from '../ml/tableLayout.ts';

describe('detectScript', () => {
  it.each([
    [['Пищевая ценность', 'Белки 5,4 г'], 'cyrillic'],
    [['Kohlenhydrate', 'davon Zucker 3 g'], 'latin'],
    [['100 g', '12,5'], 'unclear'],
    // Letters both alphabets share prove nothing
    [['МАСТАК ТОТ АРЕ СОК РОСТ'.replace(/[^АЕОРСТХ ]/g, ''), 'PACE OPA'], 'unclear'],
    [[], 'unclear'],
  ])('%j is %s', (lines, script) => {
    expect(detectScript(lines)).toBe(script);
  });

  it('goes by the majority on labels with both', () => {
    expect(detectScript(['Nutrition information', 'Белки'])).toBe('latin');
    expect(detectScript(['Protein', 'Пищевая ценность на порцию'])).toBe('cyrillic');
  });

  it('does not take a few misread letters for a second script', () => {
    expect(hasCyrillic('Zutaten: Wasser, Zucкer, Gлukoseиsirup')).toBe(false);
    expect(hasCyrillic('Kohlenhydrate / углеводы 40 g')).toBe(false);
    expect(hasCyrillic('Kohlenhydrate / Углеводы, davon Zucker / из них сахара')).toBe(true);
  });
});

describe('translateTableText', () => {
  it.each([
    ['Углеводы,', 'kohlenhydrate,'],
    ['углеводов', 'kohlenhydrate'],
    // Misread or replaced by letters that look the same
    ['Углевoды', 'kohlenhydrate'],
    ['Углеволы', 'kohlenhydrate'],
    ['жиры', 'fett'],
    ['*иры', '*fett'],
    ['Білки', 'protein'],
    ['36,6г', '36,6g'],
    ['36,6гр.', '36,6g'],
    ['г', 'g'],
    ['г,', 'g,'],
    ['1ОО', '100'],
    ['1ООг', '100g'],
    ['О,5г', '0,5g'],
    ['100мл', '100ml'],
    ['1700кДж/406ккал', '1700кДж/406kcal'],
    ['Zucker', 'Zucker'],
    ['продукта', 'продукта'],
    ['года', 'года'],
  ])('%s -> %s', (text, expected) => {
    expect(translateTableText(text)).toBe(expected);
  });
});

/** Words of a table, one line per entry with cells at the given x positions. */
const table = (lines: [text: string, x: number][][]): OcrWord[] =>
  lines.flatMap((cells, line) =>
    cells.map(([text, x]) => ({
      text,
      x0: x,
      x1: x + text.length * 10,
      y0: line * 30,
      y1: line * 30 + 20,
      line,
    }))
  );

describe('a Russian table', () => {
  const russian = (carbs: string) =>
    table([
      [['Пищевая', 0], ['ценность', 100], ['100г', 400]],
      [['Энергетическая', 0], ['1670кДж/398ккал', 400]],
      [['Жиры', 0], ['25,5г', 400]],
      [['Углеводы', 0], [carbs, 400]],
      [['Белки', 0], ['5,4г', 400]],
    ]);

  it('is read once names and units are translated', () => {
    expect(readLabelTable([{ words: russian('36,6г') }])).toBeUndefined();
    expect(readLabelTable([{ words: translateTableWords(russian('36,6г')) }])).toMatchObject({
      khPer100g: 36.6,
      isLiquid: false,
    });
  });

  it('leaves out sentences, whose numbers belong to several names', () => {
    const sentence = table([
      [['Углеводы:', 0], ['15.8', 100], ['г;', 150], ['Калорийность:', 180], ['63,2', 330], ['ккал', 380]],
      [['Соль', 0], ['1,2г', 400]],
    ]);
    expect(translateTableWords(sentence).map(({ text }) => text)).toEqual(['salt', '1,2g']);
  });

  it('gives no value that the energy contradicts', () => {
    expect(readLabelTable([{ words: translateTableWords(russian('86,6г')) }])).toBeUndefined();
  });
});

describe('PP-OCR output', () => {
  it('reads the characters of a model', () => {
    const yaml = [
      'PostProcess:',
      '  character_dict:',
      "  - '!'",
      "  - ''''",
      '  - "\\u3000"',
      '  - $',
      '  - я',
      'Other: 1',
    ].join('\n');
    expect(parseCharacters(yaml)).toEqual(['', '!', "'", '\u3000', '$', 'я', ' ']);
    expect(() => parseCharacters('Other: 1')).toThrow();
  });

  it('joins repeated characters and splits words at spaces and wide gaps', () => {
    const characters = ['', 'a', '5', ' '];
    const line = [1, 1, 0, 1, 3, 2, 0, 0, 0, 0, 0, 2];
    const scores = line.flatMap((best) => characters.map((_, i) => (i === best ? 0.9 : 0.03)));
    const decoded = decodeLine(scores, line.length, characters);
    expect(decoded.text).toBe('aa 55');
    expect(decoded.confidence).toBeCloseTo(0.9);
    const words = toWords(decoded, { cx: 100, cy: 50, w: 120, h: 20, angle: 0 }, 7);
    expect(words.map(({ text }) => text)).toEqual(['aa', '5', '5']);
    expect(words[0]).toMatchObject({ x0: 37, x1: 83, line: 7 });
  });

  it('finds level and tilted lines, but no specks', () => {
    const size = 120;
    const map = new Float32Array(size * size);
    for (let x = 10; x < 60; x++) for (let y = 10; y < 18; y++) map[y * size + x] = 0.9;
    for (let x = 10; x < 100; x++) {
      const top = 50 + Math.round(x * 0.2);
      for (let y = top; y < top + 8; y++) map[y * size + x] = 0.9;
    }
    map[100 * size + 5] = 0.9;
    const [level, tilted, ...rest] = findTextBoxes(map, size, size);
    expect(rest).toEqual([]);
    expect(level).toMatchObject({ cx: 35, cy: 14, angle: 0 });
    expect(level?.w).toBeGreaterThan(50);
    expect(tilted?.angle).toBeCloseTo(Math.atan(0.2), 1);
  });
});

describe('turnRegion', () => {
  it.each([
    [1, { width: 100, height: 200 }, { centerX: 170, centerY: 10 }],
    [2, { width: 200, height: 100 }, { centerX: 190, centerY: 70 }],
    [3, { width: 100, height: 200 }, { centerX: 30, centerY: 90 }],
  ])('puts a region back after %d quarter turns', (quarter, turned, expected) => {
    const region = { centerX: 10, centerY: 30, width: 5, height: 8, angle: 0 };
    expect(turnRegion(region, turned, quarter)).toMatchObject({
      ...expected,
      angle: (quarter * Math.PI) / 2,
    });
  });
});

describe('models', () => {
  it('are pinned to a commit and a checksum', () => {
    for (const { url, sha256 } of PADDLE_FILES) {
      expect(url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('count as cached only when all are complete', () => {
    const cachedModels = PADDLE_FILES.map(({ key, bytes }) => ({ name: key, bytes }));
    const status = { backend: 'opfs' as const, cachedModels, totalBytes: 0 };
    expect(hasPaddleModels(status)).toBe(true);
    cachedModels[0]!.bytes -= 1;
    expect(hasPaddleModels(status)).toBe(false);
  });
});
