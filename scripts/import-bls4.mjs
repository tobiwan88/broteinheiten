import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

/**
 * Konvertiert die offizielle BLS-4.0-Excel-Datei in `static/data/bls4-catalog.json`.
 *
 * Quelle (CC BY 4.0): Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 —
 * Deutsche Nährstoffdatenbank. Karlsruhe. DOI: 10.25826/Data20251217-134202-0
 * Download ohne Anmeldung: https://blsdb.de/download → BLS_4_0_2025_DE.zip → BLS_4_0_Daten_2025_DE.xlsx
 */

const EXPECTED_ENTRIES = 7140;
const OUTPUT = fileURLToPath(new URL('../static/data/bls4-catalog.json', import.meta.url));

/** Spalten der Quelldatei. CHO sind verfügbare Kohlenhydrate: Ballaststoffe NICHT abziehen. */
const COLUMNS = {
  code: 'BLS Code',
  nameDe: 'Lebensmittelbezeichnung',
  nameEn: 'Food name',
  carbs: 'CHO Kohlenhydrate, verfügbar [g/100g]',
  sugar: 'SUGAR Zucker (Mono- und Disaccharide), gesamt [g/100g]',
};

const LIQUID_PORTIONS = new Set(['drink', 'cup', 'wine', 'shot']);

/**
 * [BLS-Codegruppe, Namensmuster oder null, Kategorie, Portionsklasse] — die erste passende Regel gilt.
 * Die Codegruppe entscheidet zuerst; Namensmuster trennen nur innerhalb einer Gruppe.
 * Die Gramm-/ml-Werte der Portionsklassen stehen in `src/lib/core/catalog/bls.ts`.
 */
const RULES = [
  // Getränke
  [/^N/, /^(cappuccino )?\S*pulver\b/, 'getraenke', 'spoon'],
  [/^N/, /^espresso/, 'getraenke', 'shot'],
  [/^N[4-7]/, null, 'getraenke', 'cup'],
  [/^N/, null, 'getraenke', 'drink'],
  [/^P1|^P8A?1/, null, 'getraenke', 'drink'],
  [/^P[23]/, null, 'getraenke', 'wine'],
  [/^P[4-7]/, null, 'getraenke', 'shot'],
  [/^P/, null, 'getraenke', 'cup'],
  // Brot, Getreide, Backwaren
  [/^B/, /knäcke|knusperbrot/, 'backwaren', 'snack'],
  [/^B/, null, 'backwaren', 'slice'],
  [/^C6/, null, 'getraenke', 'drink'],
  [/^C/, /schokolade mit puffreis|tortillachips|popcorn/, 'suessigkeiten', 'snack'],
  [/^C/, /waffeln|gepufft/, 'backwaren', 'snack'],
  [/^C/, /malzextrakt/, 'suessigkeiten', 'spoon'],
  [/^C5[57]/, /^fleischersatz/, 'herzhaft', 'serving'],
  [/^C/, /gekocht|gedünstet|gedämpft|gegart/, 'herzhaft', 'serving'],
  [/^C/, null, 'backwaren', 'slice'],
  [/^D/, /zwieback/, 'backwaren', 'snack'],
  [/^D0[1456]/, null, 'suessigkeiten', 'snack'],
  [/^D09/, null, 'auswaerts', 'cake'],
  [/^D/, /plunder(?!teig roh)|croissant|windbeutel|eclair|pie\b|nussecke/, 'kuchen', 'small'],
  [/^D[67]/, /boden|torte|schnitte|muffin|baumkuchen|strudel|roh\b/, 'kuchen', 'cake'],
  [/^D7|^D40[01]/, /hefe|plunder|blätterteig|frittiert|quark|brötchen|toasties|honigkuchen/, 'kuchen', 'small'],
  [/^D62/, /^(?!eiswaffeln).*waffeln \(/, 'kuchen', 'small'],
  [/^D[67]|^D9B/, null, 'kuchen', 'snack'],
  [/^D/, null, 'kuchen', 'cake'],
  // Eier, Teigwaren
  [/^E1/, /getrocknet|pulver/, 'herzhaft', 'spoon'],
  [/^E1/, null, 'herzhaft', 'small'],
  [/^E/, /in tomatensoße/, 'auswaerts', 'meal'],
  [/^E/, /^(?!.*gekocht).*getrocknet|^\S*teigwaren(?!.*(ravioli|tortell|gekocht)).*roh/, 'herzhaft', 'slice'],
  [/^E/, null, 'herzhaft', 'serving'],
  // Obst
  [/^F/, /^(zitrone|limette)\S*saft/, 'getraenke', 'spoon'],
  [/^F/, /^\S*(saft|nektar|smoothie)\b/, 'getraenke', 'drink'],
  [/^F96/, null, 'suessigkeiten', 'spoon'],
  [/^F97/, null, 'obst', 'small'],
  [/^F8/, null, 'obst', 'snack'],
  [/^F/, /getrocknet(?!, gekocht)|^dattel/, 'obst', 'snack'],
  [/^F/, null, 'obst', 'fruit'],
  // Gemüse, Pilze
  [/^[GK]/, /suppe instantpulver/, 'auswaerts', 'spoon'],
  [/^[GK]/, /suppe aus instantpulver/, 'auswaerts', 'meal'],
  [/^G78/, /^(?!.*gekocht).*reif/, 'gemuese', 'slice'],
  [/^G/, /getrocknet|geröstet|röstzwiebeln|pulver/, 'gemuese', 'spoon'],
  [/^G/, /^(basilikum|petersilienblatt|petersilie |schnittlauch|dill|kresse|gartenkresse|kapern|knoblauch|meerrettich|gemüse-meerrettich|bärlauch)/, 'gemuese', 'spoon'],
  [/^G/, /saft\b/, 'getraenke', 'drink'],
  [/^G/, null, 'gemuese', 'vegetable'],
  [/^K7/, /getrocknet|flocken/, 'gemuese', 'spoon'],
  [/^K7/, null, 'gemuese', 'vegetable'],
  // Hülsenfrüchte, Nüsse, Samen, Sojaprodukte
  [/^H03/, /roh/, 'herzhaft', 'slice'],
  [/^H03/, null, 'herzhaft', 'serving'],
  [/^H8/, /drink/, 'getraenke', 'drink'],
  [/^H/, /mus$|aufstrich|erdnussbutter|miso|lecithin|isolat|kochcreme/, 'herzhaft', 'spoon'],
  [/^H/, /^kokoswasser/, 'getraenke', 'drink'],
  [/^H/, /^kokosmilch/, 'herzhaft', 'small'],
  [/^H2/, /mehl/, 'backwaren', 'slice'],
  [/^H([1-4]|81)/, null, 'suessigkeiten', 'snack'],
  [/^H5/, null, 'gemuese', 'snack'],
  [/^H6/, null, 'gemuese', 'vegetable'],
  [/^H7/, /geröstet/, 'suessigkeiten', 'snack'],
  [/^H7/, /schnetzel.*eingeweicht/, 'herzhaft', 'serving'],
  [/^H7/, /^(?!.*(gekocht|eingeweicht|gegart|konserve|unreif|grün)).*(reif|mehl|schnetzel|granulat|flocken)/, 'gemuese', 'slice'],
  [/^H7|^H900/, null, 'gemuese', 'vegetable'],
  [/^H84[34]/, null, 'kuchen', 'dairy'],
  [/^H88|^H93/, null, 'herzhaft', 'small'],
  [/^H96/, null, 'herzhaft', 'small'],
  [/^H/, null, 'herzhaft', 'serving'],
  // Kartoffeln
  [/^K/, /chips|sticks/, 'suessigkeiten', 'snack'],
  [/^K/, /brotaufstrich/, 'herzhaft', 'spoon'],
  [/^K/, /pulver|trockenprodukt|stärke|mehl/, 'herzhaft', 'slice'],
  [/^K/, null, 'herzhaft', 'serving'],
  // Milch und Milchprodukte
  [/^M/, /^\S*pulver|sahneersatz|^brotaufstrich/, 'herzhaft', 'spoon'],
  [/^M1[78]/, null, 'herzhaft', 'spoon'],
  [/^M85|^M861/, null, 'kuchen', 'dairy'],
  [/^M25/, /dessert/, 'kuchen', 'dairy'],
  [/^M(11|1A|13|15|16|20|23|25|26|2A|2H|2I|2L|2Q|2S)|^M0[12]/, /^(?!joghurt).*(milch|kefir|molke|joghurt|ayran|getränk|shake)/, 'getraenke', 'drink'],
  [/^M/, /käse(?!kuchen)|^roquefort/, 'herzhaft', 'small'],
  [/^M/, /joghurt|dickmilch|quark/, 'herzhaft', 'dairy'],
  [/^M/, null, 'herzhaft', 'small'],
  // Fette, Würzmittel, Backzutaten
  [/^Q59/, null, 'herzhaft', 'small'],
  [/^Q/, null, 'herzhaft', 'spoon'],
  [/^R48/, /puddingpulver|^\S*pulver/, 'kuchen', 'slice'],
  [/^R48/, null, 'kuchen', 'dairy'],
  [/^R162|^R/, /passiert/, 'herzhaft', 'small'],
  [/^R1[1267]/, /salz|glutamat/, 'herzhaft', 'pinch'],
  [/^R[2458]/, null, 'herzhaft', 'pinch'],
  [/^R3/, null, 'suessigkeiten', 'spoon'],
  [/^R91/, /zubereitet/, 'herzhaft', 'small'],
  [/^R(1|91|96)/, null, 'herzhaft', 'spoon'],
  [/^R/, null, 'kuchen', 'small'],
  // Zucker, Süßwaren, Eis
  [/^S17/, null, 'suessigkeiten', 'pinch'],
  [/^S[17]/, null, 'suessigkeiten', 'spoon'],
  [/^S2/, null, 'kuchen', 'ice'],
  [/^S/, null, 'suessigkeiten', 'snack'],
  // Fisch, Fleisch, Wurst
  [/^[TV]8/, /^\S*(creme|paste)\b/, 'herzhaft', 'spoon'],
  [/^U9/, /brühe/, 'auswaerts', 'meal'],
  [/^[TUV]/, null, 'herzhaft', 'serving'],
  [/^W/, /würstchen|bratwurst|bockwurst|weißwurst|fleischkäse|kasseler|eisbein|rippchen|knacker/, 'herzhaft', 'serving'],
  [/^W/, null, 'herzhaft', 'small'],
  // Belegte Brote, Müsli mit Milch, Salate, Saucen, Suppen, Beilagen
  [/^X0/, /müsli.*gebacken$/, 'backwaren', 'slice'],
  [/^X0/, /flocken|flakes|müsli|frischkornbrei/, 'backwaren', 'meal'],
  [/^X0/, null, 'auswaerts', 'serving'],
  [/^X[12]/, /^\S*milch\b/, 'getraenke', 'drink'],
  [/^X[12]/, null, 'auswaerts', 'serving'],
  [/^X36/, null, 'kuchen', 'small'],
  [/^X3/, null, 'herzhaft', 'small'],
  [/^X43/, null, 'herzhaft', 'small'],
  [/^X4/, null, 'auswaerts', 'meal'],
  [/^X5/, null, 'gemuese', 'vegetable'],
  [/^X6/, null, 'herzhaft', 'serving'],
  [/^X7/, /roh$/, 'herzhaft', 'slice'],
  [/^X7/, null, 'auswaerts', 'meal'],
  [/^X8/, /milchreis|reisbrei|flockenbrei/, 'kuchen', 'serving'],
  [/^X82/, null, 'herzhaft', 'serving'],
  [/^X8/, null, 'auswaerts', 'meal'],
  [/^X9/, /^grissini/, 'backwaren', 'snack'],
  [/^X9/, /porridge|brei\b/, 'backwaren', 'meal'],
  [/^X9/, /^((vollkorn)?pizza|flammkuchen|burrito|pfannkuchen-auflauf)(?!teig)/, 'auswaerts', 'meal'],
  [/^X9[1235]/, null, 'auswaerts', 'serving'],
  [/^X9/, null, 'herzhaft', 'serving'],
  // Fleisch-, Fisch- und Eierspeisen
  [/^Y[0-6]/, /^(?!.*ohne sauce).*(sauce|ragout|gulasch|frikassee|curry|auflauf|klopse|geschnetzeltes|pudding|irish stew|topf|suppe|brühe \()/, 'auswaerts', 'meal'],
  [/^Y[0-6]/, null, 'auswaerts', 'serving'],
  [/^Y7/, /^\S*butter\b/, 'herzhaft', 'spoon'],
  [/^Y7/, /quark \(|dip$|creme \(/, 'herzhaft', 'small'],
  [/^Y7/, null, 'herzhaft', 'serving'],
  // Süßspeisen, Eis, Imbiss
  [/^Y8/, /^mandelkrokant/, 'suessigkeiten', 'snack'],
  [/^Y8/, /sauce$/, 'kuchen', 'dairy'],
  [/^Y8[129]/, null, 'kuchen', 'serving'],
  [/^Y8/, /auflauf|pfannkuchen|schnitten|teig|plotzer/, 'kuchen', 'serving'],
  [/^Y8/, null, 'kuchen', 'dairy'],
  [/^Y997/, null, 'getraenke', 'cup'],
  [/^Y99|^Y9A2/, null, 'kuchen', 'ice'],
  [/^Y9/, /burger|^falafel|^pommes/, 'auswaerts', 'serving'],
  [/^Y9/, null, 'auswaerts', 'meal'],
];

/** Alltagswörter, die in den amtlichen Bezeichnungen fehlen. */
const ALIASES = [
  [/^(h-)?vollmilch\b/i, ['Milch']],
  [/teigwaren/i, ['Nudeln', 'Pasta']],
  [/speiseeis/i, ['Eis']],
];

function readZipEntry(zip, wanted) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error('Eingabe ist keine XLSX-Datei.');
  let offset = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const nameLength = zip.readUInt16LE(offset + 28);
    if (zip.toString('utf8', offset + 46, offset + 46 + nameLength) === wanted) {
      const local = zip.readUInt32LE(offset + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(offset + 20));
      return (zip.readUInt16LE(offset + 10) === 0 ? data : inflateRawSync(data)).toString('utf8');
    }
    offset += 46 + nameLength + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
  }
  throw new Error(`"${wanted}" fehlt in der XLSX-Datei.`);
}

const XML_ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decodeXml = (text) =>
  text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => XML_ENTITIES[name]);

/** Liefert jede Zeile als `{ Spaltenbuchstabe: Text }`. */
function* readRows(file) {
  const zip = fs.readFileSync(file);
  const strings = Array.from(
    readZipEntry(zip, 'xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g),
    ([, item]) => decodeXml(Array.from(item.matchAll(/<t[^>]*>([^<]*)/g), ([, text]) => text).join(''))
  );
  for (const [row] of readZipEntry(zip, 'xl/worksheets/sheet1.xml').matchAll(/<row [\s\S]*?<\/row>/g)) {
    const cells = {};
    for (const [, column, attributes, body] of row.matchAll(
      /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    )) {
      const value = /<v>([^<]*)/.exec(body ?? '')?.[1];
      if (value !== undefined) cells[column] = attributes.includes('t="s"') ? strings[Number(value)] : value;
    }
    yield cells;
  }
}

/** Fehlende Werte ("-", "TR", "<LOQ") sind laut BLS-Dokumentation nicht 0. */
function parseGrams(raw) {
  const value = raw === undefined || raw === '' ? NaN : Number(raw);
  return value >= 0 && value <= 100 ? Math.round(value * 10) / 10 : undefined;
}

function toEntry(row, columns) {
  const code = row[columns.code];
  const nameDe = row[columns.nameDe]?.trim();
  const khPer100g = parseGrams(row[columns.carbs]);
  if (!/^[A-Z][0-9A-Z]{6}$/.test(code ?? '') || !nameDe || khPer100g === undefined) {
    throw new Error(`Unvollständiger Eintrag: ${code} ${nameDe} ${row[columns.carbs]}`);
  }

  const lower = nameDe.toLowerCase();
  const rule = RULES.find(([group, name]) => group.test(code) && (!name || name.test(lower)));
  if (!rule) throw new Error(`Keine Klassifikation für ${code} ${nameDe}`);
  const [, , category, portion] = rule;
  const aliases = ALIASES.find(([name]) => name.test(nameDe))?.[1];

  return {
    code,
    nameDe,
    nameEn: row[columns.nameEn]?.trim(),
    category,
    khPer100g,
    sugarPer100g: parseGrams(row[columns.sugar]),
    portion,
    isLiquid: LIQUID_PORTIONS.has(portion) || undefined,
    aliases,
  };
}

function main() {
  const input = process.argv[2];
  if (!input) {
    console.error('Verwendung: npm run import:bls4 -- <BLS_4_0_Daten_2025_DE.xlsx>  (https://blsdb.de/download)');
    process.exit(1);
  }

  const rows = readRows(path.resolve(input));
  const header = Object.entries(rows.next().value ?? {});
  const columns = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, title]) => {
      const column = header.find(([, text]) => text === title)?.[0];
      if (!column) throw new Error(`Spalte "${title}" fehlt.`);
      return [key, column];
    })
  );

  const entries = Array.from(rows, (row) => toEntry(row, columns));
  if (entries.length !== EXPECTED_ENTRIES || new Set(entries.map(({ code }) => code)).size !== EXPECTED_ENTRIES) {
    throw new Error(`Erwartet ${EXPECTED_ENTRIES} eindeutige Einträge, gefunden ${entries.length}.`);
  }
  entries.sort((a, b) => a.nameDe.localeCompare(b.nameDe, 'de') || a.code.localeCompare(b.code));

  const json = `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`;
  fs.writeFileSync(OUTPUT, json);
  console.log(`[import-bls4] ${entries.length} Einträge, ${Math.round(Buffer.byteLength(json) / 1024)} KB`);
}

main();
