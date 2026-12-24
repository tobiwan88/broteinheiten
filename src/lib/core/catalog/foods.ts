import type { FoodCategory, FoodItem, FoodPackId, FoodPackMeta } from '../../types/index.ts';
import { DRINKS } from './drinks.ts';
import { AUSWAERTS_FOODS } from './packs/auswaerts.ts';
import { EAST_EUROPE_FOODS } from './packs/eastEurope.ts';

export { AUSWAERTS_FOODS, DRINKS, EAST_EUROPE_FOODS };

export const FOOD_PACKS: FoodPackMeta[] = [
  {
    id: 'de-core',
    nameDe: 'Deutschland Basis',
    descriptionDe: '43 Alltags-Lebensmittel + 12 Getränke (Obst, Gemüse, Backwaren, Snacks & Beilagen)',
    badge: 'DE',
    defaultEnabled: true,
    required: true,
  },
  {
    id: 'de-auswaerts',
    nameDe: 'Zu Gast & Auswärts',
    descriptionDe: '29 Klassiker für Café, Restaurant, Imbiss & Gäste-Snacks (Döner, Schnitzel, Kuchen, Spätzle …)',
    badge: 'GAST',
    defaultEnabled: true,
  },
  {
    id: 'east-europe',
    nameDe: 'Osteuropa / Russisch',
    descriptionDe: '16 typische Gerichte & Süßwaren (Pelmeni, Gretschka, Bliny, Sefir …)',
    badge: 'RU/EE',
    defaultEnabled: true,
  },
];

export const DEFAULT_ENABLED_PACKS: FoodPackId[] = FOOD_PACKS.filter(
  (pack) => pack.defaultEnabled || pack.required
).map((pack) => pack.id);

export function normalizeEnabledPacks(enabledPacks: readonly FoodPackId[]): FoodPackId[] {
  const validIds = new Set<FoodPackId>(FOOD_PACKS.map((p) => p.id));
  const result = new Set<FoodPackId>();
  for (const pack of FOOD_PACKS) {
    if (pack.required) result.add(pack.id);
  }
  for (const id of enabledPacks) {
    if (validIds.has(id)) result.add(id);
  }
  return Array.from(result);
}

/**
 * Kuratierte deutsche Alltags-Lebensmittel (Fokus: lose Einzelobjekte & Snacks).
 * KH- und Zuckerwerte orientieren sich an üblichen Durchschnittswerten (BLS / DGE / Hersteller-Mittel).
 * Alle Werte sind Richtwerte zur schnellen Schätzung von BE (12 g KH) bzw. KE (10 g KH).
 */
export const DE_CORE_FOODS: FoodItem[] = [
  // ─── OBST (10) ───────────────────────────────────────────────────────────────
  {
    id: 'apfel',
    nameDe: 'Apfel',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 11.4,
    sugarPer100g: 10.3,
    promptsEn: [
      'a photo of a whole apple fruit',
      'a close-up photo of a fresh red or green apple',
      'a single apple held in hand or on a plate',
    ],
    portions: [
      { label: 'Klein', grams: 120, description: 'ca. 120 g essbar' },
      { label: 'Mittel', grams: 150, description: 'ca. 150 g essbar' },
      { label: 'Groß', grams: 200, description: 'ca. 200 g essbar' },
    ],
  },
  {
    id: 'mandarine',
    nameDe: 'Mandarine / Clementine',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 10.6,
    sugarPer100g: 9.2,
    promptsEn: [
      'a photo of a tangerine or clementine mandarin citrus fruit',
      'a small peeled mandarin orange with segments',
      'a close-up of a clementine mandarin on a table',
    ],
    portions: [
      { label: 'Klein', grams: 55, description: '1 kleine, geschält' },
      { label: 'Mittel', grams: 75, description: '1 mittlere, geschält' },
      { label: 'Groß', grams: 100, description: '1 große, geschält' },
    ],
  },
  {
    id: 'banane',
    nameDe: 'Banane',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 20.0,
    sugarPer100g: 15.6,
    promptsEn: [
      'a photo of a yellow ripe banana',
      'a single peeled or unpeeled banana fruit',
      'a close-up of a banana snack',
    ],
    portions: [
      { label: 'Klein', grams: 90, description: 'ca. 90 g ohne Schale' },
      { label: 'Mittel', grams: 120, description: 'ca. 120 g ohne Schale' },
      { label: 'Groß', grams: 150, description: 'ca. 150 g ohne Schale' },
    ],
  },
  {
    id: 'birne',
    nameDe: 'Birne',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 12.4,
    sugarPer100g: 9.8,
    promptsEn: [
      'a photo of a fresh pear fruit',
      'a close-up of a green or yellow pear on a plate',
      'a single whole pear',
    ],
    portions: [
      { label: 'Klein', grams: 120, description: 'ca. 120 g essbar' },
      { label: 'Mittel', grams: 160, description: 'ca. 160 g essbar' },
      { label: 'Groß', grams: 220, description: 'ca. 220 g essbar' },
    ],
  },
  {
    id: 'weintrauben',
    nameDe: 'Weintrauben',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 15.6,
    sugarPer100g: 15.2,
    promptsEn: [
      'a photo of fresh green or red grapes',
      'a small bunch or handful of grapes in a bowl',
      'a close-up of table grapes',
    ],
    portions: [
      { label: 'Klein', grams: 60, description: '1 kleine Handvoll' },
      { label: 'Mittel', grams: 100, description: '1 große Handvoll' },
      { label: 'Groß', grams: 160, description: '1 kleine Schale' },
    ],
  },
  {
    id: 'orange',
    nameDe: 'Orange',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 8.3,
    sugarPer100g: 8.2,
    promptsEn: [
      'a photo of a large whole orange citrus fruit',
      'a peeled orange or orange slices on a plate',
      'a close-up of a bright navel orange',
    ],
    portions: [
      { label: 'Klein', grams: 120, description: 'ca. 120 g geschält' },
      { label: 'Mittel', grams: 160, description: 'ca. 160 g geschält' },
      { label: 'Groß', grams: 210, description: 'ca. 210 g geschält' },
    ],
  },
  {
    id: 'erdbeeren',
    nameDe: 'Erdbeeren',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 5.5,
    sugarPer100g: 4.9,
    promptsEn: [
      'a photo of fresh red strawberries',
      'a bowl or handful of strawberries',
      'a close-up of ripe strawberries with green leaves',
    ],
    portions: [
      { label: 'Klein', grams: 100, description: '1 kleine Handvoll' },
      { label: 'Mittel', grams: 180, description: '1 kleine Schale' },
      { label: 'Groß', grams: 250, description: '1 halbes Schälchen' },
    ],
  },
  {
    id: 'kirschen',
    nameDe: 'Kirschen',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 13.3,
    sugarPer100g: 12.8,
    promptsEn: [
      'a photo of fresh red sweet cherries with stems',
      'a handful or bowl of cherries',
      'a close-up of dark red cherries',
    ],
    portions: [
      { label: 'Klein', grams: 75, description: 'ca. 10 Stück (ohne Kern)' },
      { label: 'Mittel', grams: 125, description: 'ca. 17 Stück (ohne Kern)' },
      { label: 'Groß', grams: 200, description: '1 große Schale' },
    ],
  },
  {
    id: 'kiwi',
    nameDe: 'Kiwi',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 10.8,
    sugarPer100g: 9.0,
    promptsEn: [
      'a photo of a kiwi fruit whole or cut in half',
      'a close-up of green kiwi flesh with black seeds',
      'a brown fuzzy kiwifruit',
    ],
    portions: [
      { label: 'Klein', grams: 65, description: '1 kleine, ohne Schale' },
      { label: 'Mittel', grams: 85, description: '1 mittlere, ohne Schale' },
      { label: 'Groß', grams: 110, description: '1 große, ohne Schale' },
    ],
  },
  {
    id: 'wassermelone',
    nameDe: 'Wassermelone',
    category: 'obst',
    pack: 'de-core',
    khPer100g: 8.3,
    sugarPer100g: 6.2,
    promptsEn: [
      'a photo of a slice of red watermelon with green rind',
      'fresh watermelon cubes or wedge on a plate',
      'a close-up of juicy watermelon',
    ],
    portions: [
      { label: 'Klein', grams: 150, description: '1 kleine Spalte (Fruchtfleisch)' },
      { label: 'Mittel', grams: 250, description: '1 große Spalte (Fruchtfleisch)' },
      { label: 'Groß', grams: 350, description: '1 Schale Würfel' },
    ],
  },

  // ─── BACKWAREN (8) ───────────────────────────────────────────────────────────
  {
    id: 'broetchen',
    nameDe: 'Brötchen',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 51.0,
    sugarPer100g: 2.5,
    variantPromptDe: 'Welche Brötchenart?',
    promptsEn: [
      'a photo of a German bread roll broetchen',
      'a single crispy wheat roll or kaiser roll on a plate',
      'a crusty bakery roll or whole grain bread roll',
    ],
    portions: [
      { label: 'Klein', grams: 50, description: 'Aufback- / Partybrötchen' },
      { label: 'Mittel', grams: 65, description: 'normales Bäckerbrötchen' },
      { label: 'Groß', grams: 85, description: 'großes / belegtes Brötchen' },
    ],
    variants: [
      { id: 'weizen', label: 'Weizen', khPer100g: 51.0, note: 'helles Kaiser-/Schnittbrötchen' },
      { id: 'vollkorn', label: 'Vollkorn / Körner', khPer100g: 44.0, note: 'etwas weniger KH durch Ballaststoffe' },
      { id: 'laugen', label: 'Laugenbrötchen', khPer100g: 49.0, note: 'Laugenstange/Laugenweckle' },
    ],
  },
  {
    id: 'laugenbrezel',
    nameDe: 'Laugenbrezel',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 50.0,
    sugarPer100g: 2.0,
    promptsEn: [
      'a photo of a German Bavarian lye pretzel laugenbrezel',
      'a soft brown salted pretzel from a bakery',
      'a single pretzel with coarse salt',
    ],
    portions: [
      { label: 'Klein', grams: 65, description: 'kleine TK-/Snack-Brezel' },
      { label: 'Mittel', grams: 85, description: 'normale Bäckerbrezel' },
      { label: 'Groß', grams: 115, description: 'große / Butterbrezel (ohne Butter)' },
    ],
  },
  {
    id: 'croissant',
    nameDe: 'Croissant',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 45.0,
    sugarPer100g: 8.5,
    variantPromptDe: 'Natur oder gefüllt?',
    promptsEn: [
      'a photo of a flaky golden butter croissant',
      'a single crescent pastry croissant on a plate',
      'a bakery croissant close-up',
    ],
    portions: [
      { label: 'Klein', grams: 45, description: 'Mini-/Aufback-Croissant' },
      { label: 'Mittel', grams: 65, description: 'normales Buttercroissant' },
      { label: 'Groß', grams: 85, description: 'großes Bäckerei-Croissant' },
    ],
    variants: [
      { id: 'butter', label: 'Buttercroissant', khPer100g: 45.0 },
      { id: 'schoko', label: 'Schokocroissant', khPer100g: 47.0, note: 'mit Schokofüllung' },
      { id: 'lauge', label: 'Laugencroissant', khPer100g: 46.0, note: 'weniger Zucker' },
    ],
  },
  {
    id: 'scheibe-brot',
    nameDe: 'Scheibe Brot',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 46.0,
    sugarPer100g: 2.5,
    variantPromptDe: 'Welche Brotsorte?',
    promptsEn: [
      'a photo of a slice of bread',
      'a single slice of dark rye or whole grain German bread',
      'a slice of white toast bread on a plate',
    ],
    portions: [
      { label: 'Klein', grams: 30, description: 'dünne Scheibe / 1 Toast' },
      { label: 'Mittel', grams: 45, description: 'normale Brotscheibe' },
      { label: 'Groß', grams: 60, description: 'dicke Landbrot-Scheibe' },
    ],
    variants: [
      { id: 'misch', label: 'Mischbrot', khPer100g: 46.0, note: 'Roggen-Weizen' },
      { id: 'vollkorn', label: 'Vollkornbrot', khPer100g: 40.0, note: 'dichter, weniger KH' },
      { id: 'toast', label: 'Weizentoast', khPer100g: 50.0, note: '1 Scheibe ca. 25–30 g' },
    ],
  },
  {
    id: 'franzbroetchen',
    nameDe: 'Franzbrötchen / Teilchen',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 48.0,
    sugarPer100g: 21.0,
    promptsEn: [
      'a photo of a cinnamon roll pastry or German franzbroetchen',
      'a sweet glazed bakery pastry danish bun',
      'a flat caramelized cinnamon pastry on a napkin',
    ],
    portions: [
      { label: 'Klein', grams: 75, description: 'kleines Teilchen' },
      { label: 'Mittel', grams: 100, description: 'normales Franzbrötchen' },
      { label: 'Groß', grams: 130, description: 'großes Bäcker-Teilchen' },
    ],
  },
  {
    id: 'berliner',
    nameDe: 'Berliner / Krapfen',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 47.0,
    sugarPer100g: 20.0,
    promptsEn: [
      'a photo of a German berliner jelly doughnut with powdered sugar',
      'a round jam-filled krapfen donut dusted with sugar',
      'a single filled doughnut without a hole',
    ],
    portions: [
      { label: 'Klein', grams: 60, description: 'kleiner Berliner' },
      { label: 'Mittel', grams: 75, description: 'normaler Berliner' },
      { label: 'Groß', grams: 95, description: 'großer / Glasur-Berliner' },
    ],
  },
  {
    id: 'stueck-kuchen',
    nameDe: 'Stück Kuchen',
    category: 'kuchen',
    pack: 'de-core',
    khPer100g: 44.0,
    sugarPer100g: 26.0,
    variantPromptDe: 'Welche Kuchenart?',
    promptsEn: [
      'a photo of a slice of cake on a plate',
      'a piece of fruit cake, sponge cake, or cheesecake',
      'a bakery slice of cake with crumble or frosting',
    ],
    portions: [
      { label: 'Klein', grams: 70, description: 'kleines / schmales Stück' },
      { label: 'Mittel', grams: 110, description: 'normales Kaffeestück' },
      { label: 'Groß', grams: 150, description: 'großes Bäckerstück' },
    ],
    variants: [
      { id: 'ruehrkuchen', label: 'Rühr-/Marmorkuchen', khPer100g: 50.0, note: 'trockener Teig' },
      { id: 'obst', label: 'Obst-/Apfelkuchen', khPer100g: 36.0, note: 'mit Obstbelag' },
      { id: 'kaese', label: 'Käsekuchen', khPer100g: 26.0, note: 'Quarkbasis, weniger KH' },
      { id: 'sahne', label: 'Sahnetorte', khPer100g: 32.0, note: 'cremig, fettreicher' },
    ],
  },
  {
    id: 'apfeltasche',
    nameDe: 'Blätterteigtasche / Apfeltasche',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 43.0,
    sugarPer100g: 16.0,
    promptsEn: [
      'a photo of a puff pastry apple turnover',
      'a flaky triangular bakery pastry pocket',
      'a glazed apple strudel pastry on a plate',
    ],
    portions: [
      { label: 'Klein', grams: 80, description: 'kleine Tasche' },
      { label: 'Mittel', grams: 105, description: 'normale Bäckertasche' },
      { label: 'Groß', grams: 130, description: 'große Tasche' },
    ],
  },

  // ─── SÜSSIGKEITEN (7) ────────────────────────────────────────────────────────
  {
    id: 'praline',
    nameDe: 'Praline',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 48.0,
    sugarPer100g: 43.0,
    variantPromptDe: 'Welche Füllung hat die Praline?',
    promptsEn: [
      'a photo of a single chocolate praline truffle',
      'a gourmet bonbon chocolate candy close-up',
      'one small filled chocolate praline in hand or box',
    ],
    portions: [
      { label: 'Klein', grams: 9, description: '1 kleine (ca. 9 g)' },
      { label: 'Mittel', grams: 13, description: '1 normale (ca. 13 g)' },
      { label: 'Groß', grams: 18, description: '1 große Kugel/Trüffel' },
    ],
    variants: [
      { id: 'marzipan', label: 'Marzipan', khPer100g: 50.0, note: 'zuckerreicher Mandelkern' },
      { id: 'nougat', label: 'Nougat', khPer100g: 49.0, note: 'Haselnuss-Nougat' },
      { id: 'trueffel', label: 'Trüffel / Ganache', khPer100g: 38.0, note: 'höherer Sahne-/Fettanteil' },
      { id: 'krokant', label: 'Krokant', khPer100g: 54.0, note: 'karamellisierter Zucker' },
    ],
  },
  {
    id: 'schokolade',
    nameDe: 'Stück Schokolade',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 53.0,
    sugarPer100g: 50.0,
    variantPromptDe: 'Welche Schokoladensorte?',
    promptsEn: [
      'a photo of a broken piece or square of chocolate bar',
      'a close-up of milk chocolate or dark chocolate squares',
      'a single piece of chocolate candy',
    ],
    portions: [
      { label: 'Klein', grams: 5, description: '1 kleines Rippen-Stück' },
      { label: 'Mittel', grams: 10, description: '2 Stück / 1 Riegelchen' },
      { label: 'Groß', grams: 20, description: '1 Rippe (ca. 20 g)' },
    ],
    variants: [
      { id: 'vollmilch', label: 'Vollmilch', khPer100g: 53.0, note: 'klassische Milchschokolade' },
      { id: 'zartbitter', label: 'Zartbitter 70%+', khPer100g: 33.0, note: 'deutlich weniger Zucker' },
      { id: 'weiss', label: 'Weiß', khPer100g: 56.0, note: 'sehr zuckerreich' },
    ],
  },
  {
    id: 'gummibaerchen',
    nameDe: 'Gummibärchen / Fruchtgummi',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 77.0,
    sugarPer100g: 46.0,
    promptsEn: [
      'a photo of colorful gummy bears fruit jelly candy',
      'a handful of chewy gummy sweets',
      'a close-up of translucent gummy candy',
    ],
    portions: [
      { label: 'Klein', grams: 12, description: '1 Mini-Tütchen (ca. 5 Stk.)' },
      { label: 'Mittel', grams: 25, description: '1 kleine Handvoll (ca. 11 Stk.)' },
      { label: 'Groß', grams: 50, description: '2 Handvoll' },
    ],
  },
  {
    id: 'keks',
    nameDe: 'Butterkeks / Schokokeks',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 70.0,
    sugarPer100g: 24.0,
    variantPromptDe: 'Mit oder ohne Schokolade?',
    promptsEn: [
      'a photo of a biscuit cookie',
      'a single rectangular butter cookie or chocolate chip cookie',
      'a close-up of a crisp cookie on a plate',
    ],
    portions: [
      { label: 'Klein', grams: 6, description: '1 Butterkeks' },
      { label: 'Mittel', grams: 14, description: '1 Schoko-/Doppelkeks' },
      { label: 'Groß', grams: 28, description: '2 Schokokekse / 1 großer Cookie' },
    ],
    variants: [
      { id: 'butterkeks', label: 'Butterkeks', khPer100g: 72.0, note: 'ca. 5–6 g pro Stück' },
      { id: 'schokokeks', label: 'Schokokeks', khPer100g: 66.0, note: 'mit Schokoüberzug' },
      { id: 'doppelkeks', label: 'Doppelkeks', khPer100g: 68.0, note: 'mit Kakaocreme' },
    ],
  },
  {
    id: 'muesliriegel',
    nameDe: 'Müsliriegel',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 63.0,
    sugarPer100g: 28.0,
    promptsEn: [
      'a photo of a granola bar or oat cereal bar',
      'an unwrapped muesli energy bar with nuts or chocolate',
      'a close-up of a crunchy cereal snack bar',
    ],
    portions: [
      { label: 'Klein', grams: 20, description: '1 dünner Riegel' },
      { label: 'Mittel', grams: 25, description: '1 Standard-Riegel' },
      { label: 'Groß', grams: 40, description: '1 großer Nuss-/Haferriegel' },
    ],
  },
  {
    id: 'kugel-eis',
    nameDe: 'Kugel Eis',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 24.0,
    sugarPer100g: 21.0,
    variantPromptDe: 'Eissorte & Waffel?',
    promptsEn: [
      'a photo of a scoop of ice cream or gelato',
      'an ice cream cone or cup with one scoop of gelato',
      'a close-up of melting ice cream scoop',
    ],
    portions: [
      { label: 'Klein', grams: 50, description: '1 kleine Kugel (im Becher)' },
      { label: 'Mittel', grams: 75, description: '1 Eisdielen-Kugel' },
      { label: 'Groß', grams: 110, description: '1 große Kugel / + Waffel (+8 g KH)' },
    ],
    variants: [
      { id: 'milcheis', label: 'Milch-/Sahneeis', khPer100g: 24.0, note: 'Vanille, Schoko, Stracciatella' },
      { id: 'sorbet', label: 'Fruchteis / Sorbet', khPer100g: 28.0, note: 'meist etwas zuckerreicher' },
      { id: 'waffel', label: 'Kugel + Eiswaffel', khPer100g: 30.0, note: 'inkl. Hörnchen-Anteil grob eingerechnet' },
    ],
  },
  {
    id: 'bonbon',
    nameDe: 'Bonbon / Lutscher',
    category: 'suessigkeiten',
    pack: 'de-core',
    khPer100g: 94.0,
    sugarPer100g: 76.0,
    promptsEn: [
      'a photo of a hard candy drop or lollipop',
      'a single wrapped or unwrapped fruit bonbon sweet',
      'a close-up of glossy sugar candy',
    ],
    portions: [
      { label: 'Klein', grams: 4, description: '1 kleines Bonbon' },
      { label: 'Mittel', grams: 6, description: '1 normales Bonbon' },
      { label: 'Groß', grams: 12, description: '1 Lutscher / 2 Bonbons' },
    ],
  },

  // ─── HERZHAFTES & BEILAGEN (7) ───────────────────────────────────────────────
  {
    id: 'kartoffel',
    nameDe: 'Kartoffel (gekocht)',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 15.0,
    sugarPer100g: 0.7,
    promptsEn: [
      'a photo of boiled potatoes on a plate',
      'peeled yellow cooked potatoes as a side dish',
      'a close-up of steamed potatoes',
    ],
    portions: [
      { label: 'Klein', grams: 60, description: '1 kleine Kartoffel' },
      { label: 'Mittel', grams: 120, description: '2 kleine / 1 große Kartoffel' },
      { label: 'Groß', grams: 200, description: 'normale Beilagen-Portion' },
    ],
  },
  {
    id: 'pommes',
    nameDe: 'Pommes Frites',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 31.0,
    sugarPer100g: 0.4,
    promptsEn: [
      'a photo of golden french fries',
      'a serving of crispy fried potato chips fries on a plate',
      'a paper tray of pommes frites',
    ],
    portions: [
      { label: 'Klein', grams: 100, description: 'kleine Imbiss-Portion' },
      { label: 'Mittel', grams: 150, description: 'mittlere Portion' },
      { label: 'Groß', grams: 220, description: 'große Portion' },
    ],
  },
  {
    id: 'nudeln',
    nameDe: 'Nudeln (gekocht)',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 28.0,
    sugarPer100g: 0.8,
    promptsEn: [
      'a photo of cooked pasta noodles on a plate',
      'a bowl of boiled spaghetti or penne pasta',
      'a close-up of cooked Italian pasta',
    ],
    portions: [
      { label: 'Klein', grams: 100, description: 'kleine Beilage' },
      { label: 'Mittel', grams: 180, description: 'normaler Teller (gekocht)' },
      { label: 'Groß', grams: 260, description: 'großer Teller (gekocht)' },
    ],
  },
  {
    id: 'reis',
    nameDe: 'Reis (gekocht)',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 28.0,
    sugarPer100g: 0.1,
    promptsEn: [
      'a photo of cooked white rice on a plate or bowl',
      'a serving of steamed fluffy rice as a side dish',
      'a close-up of boiled rice grains',
    ],
    portions: [
      { label: 'Klein', grams: 90, description: 'kleine Beilage' },
      { label: 'Mittel', grams: 150, description: 'normale Beilage (gekocht)' },
      { label: 'Groß', grams: 220, description: 'große Portion (gekocht)' },
    ],
  },
  {
    id: 'pizza',
    nameDe: 'Stück Pizza',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 29.0,
    sugarPer100g: 2.8,
    promptsEn: [
      'a photo of a slice of pizza with cheese and tomato sauce',
      'a triangular piece of Italian pizza on a plate',
      'a close-up of a pepperoni or margherita pizza slice',
    ],
    portions: [
      { label: 'Klein', grams: 90, description: 'dünnes / kleines Stück' },
      { label: 'Mittel', grams: 130, description: 'normales Stück (1/4–1/6)' },
      { label: 'Groß', grams: 180, description: 'großes Stück / Straßenstück' },
    ],
  },
  {
    id: 'bratwurst-broetchen',
    nameDe: 'Bratwurst / Currywurst im Brötchen',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 21.0,
    sugarPer100g: 5.5,
    variantPromptDe: 'Wie serviert?',
    promptsEn: [
      'a photo of a German bratwurst sausage in a bread roll',
      'a street food sausage sandwich or currywurst with sauce',
      'a grilled sausage served inside a white bun',
    ],
    portions: [
      { label: 'Klein', grams: 140, description: 'Wurst im kleinen Brötchen' },
      { label: 'Mittel', grams: 180, description: 'normale Bratwurst im Brötchen' },
      { label: 'Groß', grams: 230, description: 'große Portion inkl. Ketchup' },
    ],
    variants: [
      { id: 'bratwurst', label: 'Bratwurst im Brötchen', khPer100g: 19.0, note: 'KH stammen fast nur vom Brötchen' },
      { id: 'currywurst-sauce', label: 'Currywurst + Brötchen', khPer100g: 23.0, note: 'Currysauce enthält meist Zucker' },
      { id: 'nur-currywurst', label: 'Nur Currywurst (ohne Brötchen)', khPer100g: 8.5, note: 'fast nur aus der Currysauce' },
    ],
  },
  {
    id: 'fischstaebchen',
    nameDe: 'Fischstäbchen',
    category: 'herzhaft',
    pack: 'de-core',
    khPer100g: 16.5,
    sugarPer100g: 0.7,
    promptsEn: [
      'a photo of crispy breaded fish sticks fish fingers',
      'golden fried fish fingers on a plate',
      'a close-up of breaded fish sticks snack',
    ],
    portions: [
      { label: 'Klein', grams: 90, description: '3 Stück (ca. 30 g/Stk.)' },
      { label: 'Mittel', grams: 150, description: '5 Stück' },
      { label: 'Groß', grams: 210, description: '7 Stück' },
    ],
  },
  // ─── ZITRUS, GEMÜSE & LOW-CARB ALLTAG (10) ───────────────────────────────────
  {
    id: 'zitrone',
    nameDe: 'Zitrone',
    category: 'obst',
    pack: 'de-core',
    aliasesDe: ['Limette', 'Lemon', 'Zitrusfrucht'],
    khPer100g: 3.2,
    sugarPer100g: 2.5,
    promptsEn: [
      'a photo of a bright yellow lemon citrus fruit',
      'a person holding a fresh yellow lemon in hand',
      'a whole or sliced yellow lemon close-up',
    ],
    portions: [
      { label: 'Klein', grams: 60, description: '1 kleine Zitrone (Fruchtfleisch)' },
      { label: 'Mittel', grams: 85, description: '1 mittlere Zitrone (ca. 0,2 BE)' },
      { label: 'Groß', grams: 110, description: '1 große Zitrone' },
    ],
  },
  {
    id: 'kaki',
    nameDe: 'Kaki / Sharon',
    category: 'obst',
    pack: 'de-core',
    aliasesDe: ['Sharon', 'Persimone', 'Churma', 'Хурма', 'Kaki-Frucht'],
    khPer100g: 16.0,
    sugarPer100g: 12.5,
    promptsEn: [
      'a photo of a persimmon',
      'a photo of a ripe orange persimmon fruit',
      'a whole fuyu persimmon fruit held in hand',
      'a close-up of a smooth orange persimmon fruit on a table',
    ],
    portions: [
      { label: 'Klein', grams: 130, description: '1 kleine Kaki (ca. 1,7 BE)' },
      { label: 'Mittel', grams: 180, description: '1 mittlere Kaki / Sharon (ca. 2,4 BE)' },
      { label: 'Groß', grams: 240, description: '1 große Kaki' },
    ],
  },
  {
    id: 'tomate',
    nameDe: 'Tomate',
    category: 'gemuese',
    pack: 'de-core',
    aliasesDe: ['Cocktailtomate', 'Strauchtomate'],
    khPer100g: 2.6,
    sugarPer100g: 2.6,
    promptsEn: [
      'a photo of a fresh red tomato vegetable',
      'a person holding a ripe red tomato in hand',
      'whole red tomatoes or cherry tomatoes close-up',
    ],
    portions: [
      { label: 'Klein', grams: 70, description: '1 kleine Tomate / 4 Cherrytomaten' },
      { label: 'Mittel', grams: 110, description: '1 mittlere Tomate (ca. 0,2 BE)' },
      { label: 'Groß', grams: 160, description: '1 große Fleischtomate' },
    ],
  },
  {
    id: 'gurke',
    nameDe: 'Gurke / Salatgurke',
    category: 'gemuese',
    pack: 'de-core',
    aliasesDe: ['Salatgurke', 'Schlangengurke'],
    khPer100g: 1.8,
    sugarPer100g: 1.7,
    promptsEn: [
      'a photo of a fresh green cucumber vegetable',
      'a person holding a green cucumber or sliced cucumber',
      'a close-up of a green salad cucumber',
    ],
    portions: [
      { label: 'Klein', grams: 80, description: 'ca. 1/4 Gurke (anrechnungsfrei)' },
      { label: 'Mittel', grams: 150, description: 'ca. 1/2 Gurke' },
      { label: 'Groß', grams: 300, description: '1 ganze Gurke' },
    ],
  },
  {
    id: 'karotte',
    nameDe: 'Karotte / Möhre',
    category: 'gemuese',
    pack: 'de-core',
    aliasesDe: ['Möhre', 'Mohrrübe', 'Wurzel'],
    khPer100g: 4.8,
    sugarPer100g: 4.7,
    promptsEn: [
      'a photo of a fresh orange carrot vegetable',
      'a person holding an orange carrot in hand',
      'a close-up of raw orange carrots',
    ],
    portions: [
      { label: 'Klein', grams: 50, description: '1 kleine Möhre' },
      { label: 'Mittel', grams: 80, description: '1 mittlere Möhre' },
      { label: 'Groß', grams: 120, description: '1 große Möhre' },
    ],
  },
  {
    id: 'paprika',
    nameDe: 'Paprika',
    category: 'gemuese',
    pack: 'de-core',
    aliasesDe: ['Gemüsepaprika', 'Spitzpaprika'],
    khPer100g: 4.5,
    sugarPer100g: 4.2,
    promptsEn: [
      'a photo of a fresh red yellow or green bell pepper',
      'a person holding a bell pepper in hand',
      'a close-up of a whole sweet bell pepper',
    ],
    portions: [
      { label: 'Klein', grams: 100, description: '1/2 große oder 1 kleine Paprika' },
      { label: 'Mittel', grams: 150, description: '1 mittlere Paprika' },
      { label: 'Groß', grams: 200, description: '1 große Paprika' },
    ],
  },
  {
    id: 'avocado',
    nameDe: 'Avocado',
    category: 'gemuese',
    pack: 'de-core',
    khPer100g: 0.4,
    sugarPer100g: 0.4,
    promptsEn: [
      'a photo of a whole or halved green avocado fruit',
      'a person holding a dark green avocado in hand',
      'a close-up of a fresh ripe avocado with pit',
    ],
    portions: [
      { label: 'Klein', grams: 75, description: '1/2 Avocado (0,0 BE)' },
      { label: 'Mittel', grams: 150, description: '1 ganze Avocado ohne Kern' },
      { label: 'Groß', grams: 200, description: '1 große Avocado' },
    ],
  },
  {
    id: 'ei',
    nameDe: 'Ei (gekocht / Spiegelei)',
    category: 'herzhaft',
    pack: 'de-core',
    aliasesDe: ['Hühnerei', 'Spiegelei', 'Rührei'],
    khPer100g: 0.7,
    sugarPer100g: 0.7,
    promptsEn: [
      'a photo of a boiled chicken egg or fried egg',
      'a person holding a brown or white egg in hand',
      'a close-up of a hard-boiled egg on a plate',
    ],
    portions: [
      { label: 'Klein', grams: 55, description: '1 Ei Gr. M (0,0 BE)' },
      { label: 'Mittel', grams: 110, description: '2 Eier' },
      { label: 'Groß', grams: 165, description: '3 Eier' },
    ],
  },
  {
    id: 'kaese',
    nameDe: 'Käse (Scheibe / Stück)',
    category: 'herzhaft',
    pack: 'de-core',
    aliasesDe: ['Gouda', 'Emmentaler', 'Cheddar'],
    khPer100g: 0.1,
    sugarPer100g: 0.1,
    promptsEn: [
      'a photo of sliced yellow cheese or a block of cheese',
      'a close-up of gouda or cheddar cheese slices',
      'a piece of hard cheese held in hand or on a board',
    ],
    portions: [
      { label: 'Klein', grams: 30, description: '1 Scheibe Käse (0,0 BE)' },
      { label: 'Mittel', grams: 60, description: '2 Scheiben / Stück' },
      { label: 'Groß', grams: 100, description: 'großes Stück Käse' },
    ],
  },
  {
    id: 'joghurt',
    nameDe: 'Joghurt / Quark',
    category: 'herzhaft',
    pack: 'de-core',
    aliasesDe: ['Naturjoghurt', 'Fruchtjoghurt', 'Quark'],
    khPer100g: 4.5,
    sugarPer100g: 4.5,
    promptsEn: [
      'a photo of a cup or bowl of white yogurt or quark',
      'a spoonful of creamy plain or fruit yogurt',
      'a plastic yogurt cup held in hand',
    ],
    portions: [
      { label: 'Klein', grams: 125, description: '1 kleiner Becher (125 g)' },
      { label: 'Mittel', grams: 150, description: '1 Standard-Becher (150 g)' },
      { label: 'Groß', grams: 250, description: '1 Schale / halber Becher (250 g)' },
    ],
    variantPromptDe: 'Natur oder mit Frucht / Zucker?',
    variants: [
      { id: 'natur', label: 'Naturjoghurt', khPer100g: 4.5, note: 'ungesüßt' },
      { id: 'frucht', label: 'Fruchtjoghurt (gesüßt)', khPer100g: 13.5, note: 'deutlich mehr Zucker' },
      { id: 'quark', label: 'Magerquark / Speisequark', khPer100g: 4.0 },
    ],
  },
  {
    id: 'nuesse',
    nameDe: 'Nüsse / Mandeln',
    category: 'herzhaft',
    pack: 'de-core',
    aliasesDe: ['Mandeln', 'Walnüsse', 'Erdnüsse', 'Cashews'],
    khPer100g: 10.0,
    sugarPer100g: 4.0,
    promptsEn: [
      'a photo of a handful of mixed nuts almonds or walnuts',
      'a close-up of roasted nuts peanuts or cashews',
      'nuts held in hand or in a small bowl',
    ],
    portions: [
      { label: 'Klein', grams: 20, description: 'kleine Handvoll (20 g)' },
      { label: 'Mittel', grams: 30, description: '1 Handvoll (30 g)' },
      { label: 'Groß', grams: 50, description: 'große Handvoll (50 g)' },
    ],
    variantPromptDe: 'Welche Sorte ungefähr?',
    variants: [
      { id: 'mandeln-walnuss', label: 'Mandeln / Walnüsse / Haselnüsse', khPer100g: 6.5, note: 'sehr wenig KH' },
      { id: 'erdnuss', label: 'Erdnüsse', khPer100g: 11.0 },
      { id: 'cashew', label: 'Cashewkerne', khPer100g: 27.0, note: 'deutlich mehr KH als andere Nüsse!' },
    ],
  },
  // ─── OHNE BLS-EINTRAG ────────────────────────────────────────────────────────
  // USDA FoodData Central (SR Legacy): Kohlenhydrate abzüglich Ballaststoffen, wie im BLS.
  {
    // FDC 174899: 52,4 g − 1,6 g
    id: 'bagel',
    nameDe: 'Bagel',
    category: 'backwaren',
    pack: 'de-core',
    khPer100g: 50.8,
    sugarPer100g: 8.4,
    promptsEn: [],
    visionEnabled: false,
    portions: [
      { label: 'Klein', grams: 70, description: 'kleiner Bagel (70 g)' },
      { label: 'Mittel', grams: 95, description: 'normaler Bagel (95 g)' },
      { label: 'Groß', grams: 120, description: 'großer Bagel (120 g)' },
    ],
  },
  {
    // FDC 170718: 14,9 g − 0,9 g
    id: 'chicken-nuggets',
    nameDe: 'Chicken Nuggets',
    category: 'auswaerts',
    pack: 'de-core',
    khPer100g: 14.0,
    promptsEn: [],
    visionEnabled: false,
    portions: [
      { label: 'Klein', grams: 65, description: '4 Stück (65 g)' },
      { label: 'Mittel', grams: 100, description: '6 Stück (100 g)' },
      { label: 'Groß', grams: 150, description: '9 Stück (150 g)' },
    ],
  },
  {
    // FDC 168445, dicke Pommes aus dem Ofen: 27,0 g − 2,6 g
    id: 'kartoffelecken',
    nameDe: 'Kartoffelecken / Wedges',
    category: 'auswaerts',
    pack: 'de-core',
    khPer100g: 24.4,
    promptsEn: [],
    visionEnabled: false,
    portions: [
      { label: 'Klein', grams: 100, description: 'kleine Beilage (100 g)' },
      { label: 'Mittel', grams: 150, description: 'normale Beilage (150 g)' },
      { label: 'Groß', grams: 250, description: 'große Portion (250 g)' },
    ],
  },
];

export const FOODS: FoodItem[] = [
  ...DE_CORE_FOODS,
  ...AUSWAERTS_FOODS,
  ...EAST_EUROPE_FOODS,
  ...DRINKS,
];

export const VISION_FOODS: FoodItem[] = FOODS.filter((item) => item.visionEnabled !== false);

export function getFoodsByPacks(enabledPacks: FoodPackId[]): FoodItem[] {
  const active = new Set<FoodPackId>(normalizeEnabledPacks(enabledPacks));
  return FOODS.filter((item) => active.has(item.pack));
}

export function getVisionFoodsByPacks(enabledPacks: FoodPackId[]): FoodItem[] {
  const active = new Set<FoodPackId>(normalizeEnabledPacks(enabledPacks));
  return VISION_FOODS.filter((item) => active.has(item.pack));
}

export const FOOD_MAP: Record<string, FoodItem> = Object.fromEntries(
  FOODS.map((item) => [item.id, item])
);

export const FOOD_CATEGORY_LABELS: Record<FoodCategory, string> = {
  obst: 'Obst',
  gemuese: 'Gemüse',
  backwaren: 'Backwaren',
  kuchen: 'Kuchen & Eis',
  suessigkeiten: 'Süßes & Snacks',
  herzhaft: 'Herzhaftes & Beilagen',
  auswaerts: 'Restaurant & Imbiss',
  getraenke: 'Getränke',
};
