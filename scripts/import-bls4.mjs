import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const DEFAULT_OUTPUT = path.join(rootDir, 'static', 'data', 'bls4-catalog.json');

/**
 * Konvertiert eine lokal von blsdb.de (DOI 10.25826/Data20251217-134202-0, CC BY 4.0)
 * heruntergeladene BLS-4.0-CSV/TSV-Datei in das kompakte `static/data/bls4-catalog.json`-Format.
 *
 * Lizenzhinweis (CC BY 4.0):
 * Quelle: Max Rubner-Institut (MRI), Bundeslebensmittelschlüssel (BLS) Version 4.0,
 * Release 17.12.2025, DOI: 10.25826/Data20251217-134202-0
 */

function printHelp() {
  console.log(`
Verwendung:
  node scripts/import-bls4.mjs <pfad-zur-bls4.csv|tsv> [--output static/data/bls4-catalog.json]
  npm run import:bls4 -- <pfad-zur-bls4.csv|tsv>

Erwartete Quelle:
  BLS 4.0 (CC BY 4.0, 7.140 Lebensmittel) von https://blsdb.de/
  DOI: 10.25826/Data20251217-134202-0

Hinweis:
  Verwendet verfügbare Kohlenhydrate (CHO, EU/BLS-Konvention — Ballaststoffe NICHT abziehen!).
`);
}

function parseArgs(argv) {
  let inputPath = null;
  let outputPath = DEFAULT_OUTPUT;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      return { help: true };
    }
    if ((arg === '--input' || arg === '-i') && argv[i + 1]) {
      inputPath = argv[++i];
      continue;
    }
    if ((arg === '--output' || arg === '-o') && argv[i + 1]) {
      outputPath = path.resolve(argv[++i]);
      continue;
    }
    if (!arg.startsWith('-') && !inputPath) {
      inputPath = arg;
    }
  }
  return { help: false, inputPath, outputPath };
}

function detectDelimiter(headerLine) {
  const candidates = [';', '\t', ','];
  let best = ';';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = headerLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function parseCsvLine(line, delimiter) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  result.push(current.trim());
  return result;
}

function normalizeHeader(value) {
  return value
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/["'`]/g, '')
    .replace(/[ä]/g, 'ae')
    .replace(/[ö]/g, 'oe')
    .replace(/[ü]/g, 'ue')
    .replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findColumnIndex(headers, patterns) {
  const normalized = headers.map(normalizeHeader);
  for (const pattern of patterns) {
    const idx = normalized.findIndex((h) => pattern.test(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseGermanNumber(raw) {
  if (raw === undefined || raw === null) return undefined;
  const cleaned = String(raw).trim().replace(/\s+/g, '');
  if (
    !cleaned ||
    cleaned === '-' ||
    cleaned === 'n.a.' ||
    cleaned === 'n/a' ||
    cleaned === 'NA' ||
    cleaned === '<0,1' ||
    cleaned === '<0.1'
  ) {
    return cleaned.startsWith('<0') ? 0 : undefined;
  }
  // Remove leading '<' / '>' signs used for trace values
  const stripped = cleaned.replace(/^[<>~]+/, '').replace(',', '.');
  const num = Number.parseFloat(stripped);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.round(num * 10) / 10;
}

function mapBlsCategory(code, nameDe) {
  const prefix = (code || '').charAt(0).toUpperCase();
  const lower = (nameDe || '').toLowerCase();

  switch (prefix) {
    case 'B': // Brot und Kleingebäck
    case 'C': // Getreide, Cerealien
      return 'backwaren';
    case 'D': // Kuchen, Torten, Dauerbackwaren
      return 'kuchen';
    case 'E': // Teigwaren, Grieß, Reis, Stärke
      return 'herzhaft';
    case 'F': // Obst und Obsterzeugnisse
      return /saft|nektar|smoothie|schorle/.test(lower) ? 'getraenke' : 'obst';
    case 'G': // Gemüse, Pilze, Salate
      return 'gemuese';
    case 'H': // Hülsenfrüchte, Nüsse, Samen
      return 'gemuese';
    case 'K': // Kartoffeln und Kartoffelerzeugnisse
      return /chips|stangen/.test(lower) ? 'suessigkeiten' : 'herzhaft';
    case 'M': // Milch, Milchprodukte, Käse
      return /vollmilch|fettarme milch|buttermilch|kefir|molke|haferdrink|sojadrink|mandeldrink|kakao|milchshake/.test(
        lower
      )
        ? 'getraenke'
        : 'herzhaft';
    case 'N': // Getränke
      return 'getraenke';
    case 'P': // Alkoholische Getränke (falls separat kodiert)
      return 'getraenke';
    case 'R': // Gewürze, Soßen, Würzmittel
      return 'herzhaft';
    case 'S': // Süßwaren, Zucker, Konfitüre, Eis
      return /eis(?!tee|kaffee)|speiseeis/.test(lower) ? 'kuchen' : 'suessigkeiten';
    case 'T': // Fisch, Krusten-/Schalentiere
    case 'U': // Fleisch
    case 'V': // Wild, Geflügel
    case 'W': // Wurstwaren
      return 'herzhaft';
    case 'X': // Zusammengesetzte Gerichte (vegetarisch/gemischt)
    case 'Y': // Zusammengesetzte Gerichte (Fleisch/Fisch)
      if (/kuchen|torte|waffel|pfannkuchen|crepe|strudel|muffin|kaiserschmarrn/.test(lower)) {
        return 'kuchen';
      }
      return 'auswaerts';
    default:
      if (/saft|schorle|cola|limonade|bier|wein|sekt|tee|kaffee|smoothie|drink/.test(lower)) {
        return 'getraenke';
      }
      if (/kuchen|torte|muffin|waffel/.test(lower)) return 'kuchen';
      if (/brot|broetchen|brötchen|brezel|croissant|muesli|müsli/.test(lower)) return 'backwaren';
      return 'herzhaft';
  }
}

function detectIsLiquid(code, category, nameDe) {
  if (category === 'getraenke') return true;
  const prefix = (code || '').charAt(0).toUpperCase();
  if (prefix === 'N' || prefix === 'P') return true;
  const lower = (nameDe || '').toLowerCase();
  return /\b(saft|nektar|schorle|limonade|cola|bier|wein|sekt|prosecco|drink|milch|buttermilch|kefir|ayran|smoothie|eistee|eiskaffee|kakao|trinkschokolade)\b/.test(
    lower
  );
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.inputPath) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const resolvedInput = path.resolve(args.inputPath);
  if (!fs.existsSync(resolvedInput)) {
    console.error(`[import-bls4] Datei nicht gefunden: ${resolvedInput}`);
    process.exit(1);
  }

  const rawText = fs.readFileSync(resolvedInput, 'utf8').replace(/^\uFEFF/, '');
  const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    console.error('[import-bls4] Eingabedatei enthält keine Datenzeilen.');
    process.exit(1);
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter);

  const codeIdx = findColumnIndex(headers, [
    /^bls code$/,
    /^sbls$/,
    /^code$/,
    /^bls$/,
    /bls.*code/,
    /schluessel/,
  ]);
  const nameIdx = findColumnIndex(headers, [
    /^lebensmittelbezeichnung$/,
    /^name de$/,
    /^st$/,
    /^bezeichnung/,
    /^lebensmittel/,
    /^german name/,
    /^name$/,
  ]);
  const khIdx = findColumnIndex(headers, [
    /^cho\b.*verfuegbar/,
    /^cho\b/,
    /kohlenhydrate.*verfuegbar/,
    /^kh\b/,
    /^carb/,
    /kohlenhydrate/,
  ]);
  const sugarIdx = findColumnIndex(headers, [
    /^sugar\b/,
    /^sugars\b/,
    /^zk\b/,
    /zucker/,
    /^total sugars/,
  ]);
  const kcalIdx = findColumnIndex(headers, [
    /^enercc\b/,
    /^kcal\b/,
    /energie.*kcal/,
    /^gcalkcal/,
    /^energy.*kcal/,
  ]);

  if (codeIdx === -1 || nameIdx === -1 || khIdx === -1) {
    console.error('[import-bls4] Erforderliche Spalten nicht erkannt!');
    console.error('  Gefundene Spalten:', headers.slice(0, 20).join(' | '));
    console.error(`  Erkannt: codeIdx=${codeIdx}, nameIdx=${nameIdx}, khIdx=${khIdx}`);
    process.exit(1);
  }

  console.log(
    `[import-bls4] Delimiter="${delimiter === '\t' ? '\\t' : delimiter}" | Zeilen=${lines.length - 1} | Spalten: code="${headers[codeIdx]}", name="${headers[nameIdx]}", kh="${headers[khIdx]}"${sugarIdx !== -1 ? `, sugar="${headers[sugarIdx]}"` : ''}${kcalIdx !== -1 ? `, kcal="${headers[kcalIdx]}"` : ''}`
  );

  const entries = [];
  const seenCodes = new Set();
  const categoryCounts = {};
  let skipped = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i], delimiter);
    const code = (cols[codeIdx] ?? '').trim();
    const nameDe = (cols[nameIdx] ?? '').trim();
    const khPer100g = parseGermanNumber(cols[khIdx]);

    if (!code || !nameDe || khPer100g === undefined || seenCodes.has(code)) {
      skipped += 1;
      continue;
    }

    seenCodes.add(code);
    const category = mapBlsCategory(code, nameDe);
    const sugarPer100g = sugarIdx !== -1 ? parseGermanNumber(cols[sugarIdx]) : undefined;
    const kcalPer100g = kcalIdx !== -1 ? parseGermanNumber(cols[kcalIdx]) : undefined;
    const isLiquid = detectIsLiquid(code, category, nameDe);

    const entry = {
      code,
      nameDe,
      category,
      khPer100g,
    };
    if (sugarPer100g !== undefined) entry.sugarPer100g = sugarPer100g;
    if (kcalPer100g !== undefined) entry.kcalPer100g = Math.round(kcalPer100g);
    if (isLiquid) entry.isLiquid = true;

    entries.push(entry);
    categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
  }

  entries.sort((a, b) => a.nameDe.localeCompare(b.nameDe, 'de'));

  fs.mkdirSync(path.dirname(args.outputPath), { recursive: true });
  const json = JSON.stringify(entries);
  fs.writeFileSync(args.outputPath, json, 'utf8');

  const sizeKb = (Buffer.byteLength(json, 'utf8') / 1024).toFixed(1);
  console.log(
    `[import-bls4] Gespeichert: ${path.relative(rootDir, args.outputPath)} (${entries.length} Einträge, ${skipped} übersprungen, ${sizeKb} KB)`
  );
  console.log('[import-bls4] Kategorien:', categoryCounts);
  console.log(
    '[import-bls4] Lizenzhinweis (CC BY 4.0): Max Rubner-Institut (MRI), BLS 4.0 (DOI 10.25826/Data20251217-134202-0)'
  );
}

main();
