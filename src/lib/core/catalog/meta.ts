import type { FoodCategory } from '../../types/index.ts';

export const FOOD_EMOJIS: Record<string, string> = {
  apfel: '🍎',
  mandarine: '🍊',
  banane: '🍌',
  birne: '🍐',
  weintrauben: '🍇',
  orange: '🍊',
  erdbeeren: '🍓',
  kirschen: '🍒',
  kiwi: '🥝',
  wassermelone: '🍉',
  broetchen: '🥖',
  laugenbrezel: '🥨',
  croissant: '🥐',
  'scheibe-brot': '🍞',
  franzbroetchen: '🥐',
  berliner: '🍩',
  'stueck-kuchen': '🍰',
  apfeltasche: '🥧',
  praline: '🍫',
  schokolade: '🍫',
  gummibaerchen: '🍬',
  keks: '🍪',
  muesliriegel: '🥣',
  'kugel-eis': '🍨',
  bonbon: '🍭',
  kartoffel: '🥔',
  pommes: '🍟',
  nudeln: '🍝',
  reis: '🍚',
  pizza: '🍕',
  'bratwurst-broetchen': '🌭',
  fischstaebchen: '🐟',
  zitrone: '🍋',
  kaki: '🟠',
  tomate: '🍅',
  gurke: '🥒',
  karotte: '🥕',
  paprika: '🫑',
  avocado: '🥑',
  ei: '🥚',
  kaese: '🧀',
  joghurt: '🥛',
  nuesse: '🥜',
  // Osteuropa / Russisch
  gretschka: '🥣',
  pelmeni: '🥟',
  wareniki: '🥟',
  bliny: '🥞',
  syrniki: '🥞',
  piroschki: '🥐',
  plov: '🍛',
  borschtsch: '🍲',
  'olivier-salat': '🥗',
  kasha: '🥣',
  'borodinski-brot': '🍞',
  sefir: '🍥',
  prjaniki: '🍪',
  suschki: '🥨',
  halva: '🟫',
  konfety: '🍬',
  // Zu Gast & Auswärts
  kaesekuchen: '🍰',
  apfelkuchen: '🥧',
  sahnetorte: '🎂',
  streuselkuchen: '🧁',
  waffel: '🧇',
  pfannkuchen: '🥞',
  muffin: '🧁',
  'spaghetti-eis': '🍨',
  schnitzel: '🥩',
  kartoffelsalat: '🥗',
  bratkartoffeln: '🍳',
  kartoffelpueree: '🥔',
  'kloesse-knoedel': '🥟',
  spaetzle: '🍝',
  maultaschen: '🥟',
  lasagne: '🍝',
  flammkuchen: '🫓',
  'gulasch-braten': '🍖',
  'cremesuppe-eintopf': '🍲',
  'doener-kebab': '🥙',
  'dueruem-lahmacun': '🌯',
  burger: '🍔',
  sushi: '🍣',
  'gebratene-nudeln': '🥡',
  'belegtes-broetchen': '🥪',
  kartoffelchips: '🥔',
  salzstangen: '🥨',
  popcorn: '🍿',
  muesli: '🥣',
  // Getränke
  'cola-limonade': '🥤',
  apfelschorle: '🧃',
  orangensaft: '🍊',
  'latte-macchiato': '☕',
  kakao: '🍫',
  'bier-pils': '🍺',
  weizenbier: '🍺',
  radler: '🍺',
  gluehwein: '🍷',
  eiskaffee: '🧋',
  'wein-weinschorle': '🍷',
  smoothie: '🥤',
};

export const CATEGORY_EMOJIS: Record<FoodCategory, string> = {
  obst: '🍎',
  gemuese: '🥦',
  backwaren: '🥖',
  kuchen: '🍰',
  suessigkeiten: '🍫',
  herzhaft: '🍽️',
  auswaerts: '🥙',
  getraenke: '🥤',
};

export function getFoodEmoji(foodId: string, category?: FoodCategory): string {
  const byId = FOOD_EMOJIS[foodId];
  if (byId) return byId;
  if (category) return CATEGORY_EMOJIS[category];
  return '🍽️';
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return 'unbekannt';
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
}
