/** Zahlen aus OCR-Text. Oberste Regel: lieber `null` (beschädigt) als ein still gekürzter Wert. */
export interface OcrNumber {
  value: number;
  /** Mit Gramm-Einheit oder Nachkommastelle, also sicher kein %-Wert mit verlorenem Prozentzeichen. */
  certain: boolean;
}

/** Eine Tabellenzelle; `null` steht für eine beschädigte Zelle und hält die Spaltenposition. */
export type OcrCell = OcrNumber | null;

const NUMBER = '[0-9OoIl]+(?:[.,][0-9OoIl]+)?';
const GRAM_UNIT = '(?:gr|гр|[gq9г])';
const CELL_REGEX = new RegExp(`^(${NUMBER})(${GRAM_UNIT}(?!\\p{L}))?`, 'iu');
const GRAM_UNIT_REGEX = new RegExp(`^${GRAM_UNIT}$`, 'iu');
const CHUNK_REGEX = /[\p{L}\d.,:;'’·~_°\-–/]+/gu;
const DAMAGE = '\uFFFD';

/**
 * Liest eine Zahl mit typischen OCR-Fehlern (O → 0, l/I → 1). Drei Stellen nach einem Trenner sind
 * eine Tausendergruppe ("1.200" → 1200), außer nach einer führenden Null ("0,125").
 */
export function parseOcrNumber(raw: string): number | undefined {
  if (!/\d/.test(raw)) return undefined;
  const text = raw.trim().replace(/[Oo]/g, '0').replace(/[lI]/g, '1');
  if (/^[1-9]\d{0,2}(?:[ .,'’]\d{3})+$/.test(text)) return Number(text.replace(/\D/g, ''));
  // "099" ist ein verlorenes Komma, keine 99
  if (!/^(?:0|[1-9]\d*)(?:[.,]\d{1,2})?$|^0[.,]\d{3}$/.test(text)) return undefined;
  return Number(text.replace(',', '.'));
}

/**
 * Markiert Zeichen, hinter denen eine verlesene Ziffer steckt: Sonderzeichen an einer Zahl ("1$ g"),
 * ein Komma ohne Nachkommastelle ("12,? g") und "|", sofern es nicht eindeutig Tabellenrand ist.
 */
function markDamage(text: string): string {
  const marked = text
    .replace(/(?<=\d[.,]?)[$§?&@#€£!\\]|[$§?&@#€£!\\](?=[.,]?\d)/g, DAMAGE)
    .replace(/(?<![.,\d]\d*)(\d+)[.,](?!\d)/g, `$1${DAMAGE}`);
  return marked.replace(/\|/g, (_pipe, index: number) => {
    const before = text.slice(0, index);
    const after = text.slice(index + 1);
    const gluedBefore = /\d$/.test(before) && !/\d[.,]\d{1,2}$/.test(before);
    // "|52" kann keine 152 g sein, "|2,5" dagegen sehr wohl 12,5 g
    const gluedAfter = /^(?:\d(?!\d)|[.,]\d)/.test(after) && !/[\p{L}\d]$/u.test(before);
    return gluedBefore || gluedAfter ? DAMAGE : ' ';
  });
}

/**
 * "3,0 g" wird oft als "3,09" oder "3,08" gelesen. Etiketten nennen Gramm mit einer Nachkommastelle,
 * eine zweite 8 oder 9 ohne Einheit dahinter ist daher das "g".
 */
const GRAM_READ_AS_DIGIT_REGEX = /^(\d{1,3}[.,]\d)[89]$/;

function parseChunk(chunk: string): OcrCell[] {
  const match = CELL_REGEX.exec(chunk);
  const value = match?.[1] ? parseOcrNumber(match[1]) : undefined;
  if (!match?.[1] || value === undefined) return [null];

  const certain = match[2] !== undefined || /[.,]/.test(match[1]);
  const rest = chunk.slice(match[0].length);
  if (!rest) return [{ value, certain }];
  // Zusammengeklebte Spalten: "58,4g/17,5g", "10,6g26,5g"
  const next = rest.replace(/^[/;\-–]/, '');
  const separated = match[2] !== undefined || next !== rest;
  return certain && separated && /^\d/.test(next) ? [{ value, certain }, ...parseChunk(next)] : [null];
}

/** Liest die Gramm-Spalten einer Tabellenzeile von links nach rechts; Prozentwerte entfallen. */
export function readGramCells(rowText: string): OcrCell[] {
  const text = markDamage(rowText);
  const chunks = [...text.matchAll(new RegExp(`${CHUNK_REGEX.source}|${DAMAGE}`, 'gu'))]
    .map((match) => ({
      text: match[0].replace(/^(?:[:;'’·~_°\-–/]|[.,]{2,}|[.,](?!\d))+|[.,:;'’·~_°\-–/]+$/g, ''),
      percent: /^\s*%/.test(text.slice(match.index + match[0].length)),
      damaged:
        match[0] === DAMAGE ||
        text[match.index - 1] === DAMAGE ||
        text[match.index + match[0].length] === DAMAGE,
    }))
    .filter((chunk) => chunk.text !== '');

  const cells: OcrCell[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!chunk || chunk.percent) continue;
    const next = chunks[i + 1];
    const nextIsUnit = next !== undefined && !next.percent && GRAM_UNIT_REGEX.test(next.text);
    if (!nextIsUnit) chunk.text = chunk.text.replace(GRAM_READ_AS_DIGIT_REGEX, '$1g');

    if (!/\d/.test(chunk.text) && !chunk.damaged) {
      // "Og" / "l g": verlesene Ziffer mit Einheit; andere Wörter sind keine Zellen
      if (/^[OolI]+(?:[gq])$/.test(chunk.text) || (/^[OolI]+$/.test(chunk.text) && nextIsUnit)) {
        cells.push(null);
      }
      continue;
    }

    const parsed: OcrCell[] = chunk.damaged ? [null] : parseChunk(chunk.text);
    const last = parsed.at(-1);
    if (last && /\d$/.test(chunk.text)) {
      const afterNext = chunks[i + 2];
      const nineIsDigit =
        next?.text === '9' && afterNext !== undefined && GRAM_UNIT_REGEX.test(afterNext.text);
      if (nextIsUnit && !nineIsDigit) {
        last.certain = true;
        i++;
      } else if (last.certain) {
        // Nachkommastelle ohne Einheit ist vollständig
      } else if (
        // "12 5 g", "12 S g": verlorenes Komma
        next !== undefined &&
        !next.percent &&
        (/^(?:\d|\p{L}|[.,]\d.*)$/u.test(next.text) ||
          /^\d{1,2}(?:gr?|q|гр?)$/iu.test(next.text) ||
          (/^\d{2}$/.test(next.text) &&
            afterNext !== undefined &&
            GRAM_UNIT_REGEX.test(afterNext.text)))
      ) {
        parsed[parsed.length - 1] = null;
        i++;
      } else if (last.value < 10) {
        // Einzelne Ziffer ohne Einheit ist fast immer ein abgeschnittener Wert
        parsed[parsed.length - 1] = null;
      }
    }
    cells.push(...parsed);
  }
  return cells;
}

function readEnergyUnit(line: string, unit: RegExp): OcrCell[] {
  return [...line.matchAll(unit)].map((match) => {
    const before = line.slice(0, match.index);
    const number =
      /(?:^|[\s/|(~=:<]|k[Jj]|кДж)([1-9]\d{0,2}(?:[ .,'’]\d{3})+|[0-9OoIl]+(?:[.,][0-9OoIl]+)?)\s*$/u.exec(
        before
      );
    // "3 68 kcal" ist eine geteilte Zahl, "1650/394 kcal" nicht
    if (!number?.[1] || /\d\s$/.test(before.slice(0, number.index + 1))) return null;
    const value = parseOcrNumber(number[1]);
    return value === undefined ? null : { value, certain: true };
  });
}

/** "Energie (kJ/kcal) 2177/521 479/115": Paare, deren Verhältnis zu kJ und kcal passt. */
function readEnergyPairs(line: string): OcrCell[] {
  const pairs = [...line.matchAll(/(?<![\d.,])([1-9]\d{1,3})\s?\/\s?([1-9]\d{0,2})(?![\d.,])/g)];
  return pairs.flatMap(([, kj, kcal]) => {
    const value = Number(kcal);
    return Math.abs(Number(kj) / 4.184 - value) <= Math.max(1, value * 0.03)
      ? [{ value, certain: true }]
      : [];
  });
}

/** Alle Energiewerte einer Zeile in kcal; kJ zählt nur, wenn kein kcal-Wert lesbar ist. */
export function readKcalCells(line: string): OcrCell[] {
  const kcal = readEnergyUnit(line, /(?:kcal|ккал)(?!\p{L})/giu);
  if (kcal.some((cell) => cell !== null)) return kcal;
  const pairs = readEnergyPairs(line);
  if (pairs.length > 0) return pairs;
  // Einheit vor der Zahl: "Energie kcal 369"
  const unitFirst = /(?:kcal|ккал)\s+([1-9]\d{0,2})\s*$/iu.exec(line)?.[1];
  if (unitFirst) return [{ value: Number(unitFirst), certain: true }];
  const kj = readEnergyUnit(line, /(?:k[Jj]|кДж)(?!\p{L})/gu);
  if (kj.length === 0) return kcal;
  return kj.map((cell) => cell && { ...cell, value: Math.round(cell.value / 4.184) });
}
