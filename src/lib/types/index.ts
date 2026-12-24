export type FoodCategory =
  | 'obst'
  | 'gemuese'
  | 'backwaren'
  | 'kuchen'
  | 'suessigkeiten'
  | 'herzhaft'
  | 'auswaerts'
  | 'getraenke';

export type AnalysisMode = 'auto' | 'label' | 'food';

export type ExecutionBackend = 'wasm' | 'webgpu';

export type RouteTarget = 'barcode' | 'label' | 'food';

export type UnitMode = 'BE' | 'KE';

export type AmountUnit = 'g' | 'ml';

export type FoodPackId = 'de-core' | 'de-auswaerts' | 'east-europe';

export interface FoodPackMeta {
  id: FoodPackId;
  nameDe: string;
  descriptionDe: string;
  badge: string;
  defaultEnabled: boolean;
  required?: boolean;
}

export interface FoodPortion {
  label: 'Klein' | 'Mittel' | 'Groß' | (string & {});
  grams: number;
  description?: string;
}

export interface FoodVariant {
  id: string;
  label: string;
  khPer100g: number;
  sugarPer100g?: number;
  note?: string;
}

export interface FoodItem {
  id: string;
  nameDe: string;
  /** Official English name of a BLS entry, shown where no translation of `nameDe` exists */
  nameEn?: string;
  aliasesDe?: string[];
  pack: FoodPackId;
  category: FoodCategory;
  khPer100g: number;
  sugarPer100g?: number;
  promptsEn: string[];
  portions: FoodPortion[];
  variants?: FoodVariant[];
  variantPromptDe?: string;
  /** Default true; set false for drinks/glasses so they do not pollute camera ranking */
  visionEnabled?: boolean;
  /** True for beverages / liquids (enables ml labels and glass portion hints) */
  isLiquid?: boolean;
}

export interface BlsEntry {
  code: string;
  nameDe: string;
  category: FoodCategory;
  khPer100g: number;
  sugarPer100g?: number;
  kcalPer100g?: number;
  isLiquid?: boolean;
  aliases?: string[];
}

export interface BarcodeResult {
  barcode: string;
  format?: string;
  /** 'offline': no connection or no answer in time. 'error': the service answered, but unusably. */
  source: 'openfoodfacts' | 'not-found' | 'offline' | 'error';
  productName?: string;
  brands?: string;
  imageUrl?: string;
  servingSizeText?: string;
  /** Serving size in `unit` */
  servingGrams?: number;
  /** What `khPer100g` refers to: 100 g or, for drinks, 100 ml */
  unit?: AmountUnit;
  /** Product page of the source, for naming it next to its values */
  sourceUrl?: string;
  /** The source has a carb value, but it contradicts its own sugar or energy value */
  implausible?: true;
  khPer100g?: number;
  sugarPer100g?: number;
  khPerServing?: number;
  lookupMs: number;
}

export interface ParsedIngredients {
  items: string[];
  carbDrivers: string[];
  lowCarbHints: string[];
}

/** Part of a photo in its pixels */
export interface PhotoRegion {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  /** Clockwise tilt in radians */
  angle: number;
}

/** Reads nutrition labels; `paddle` is an experiment that has to be switched on in the lab. */
export type OcrEngine = 'tesseract' | 'paddle';

export interface OcrNutritionResult {
  rawText: string;
  khPer100g?: number;
  sugarPer100g?: number;
  fiberPer100g?: number;
  kcalPer100g?: number;
  /** Serving size in `servingUnit` */
  servingGrams?: number;
  /** Set exactly when `servingGrams` is set */
  servingUnit?: AmountUnit;
  khPerServing?: number;
  isLiquid?: boolean;
  confidence?: number;
  detectedLines: string[];
  warnings: string[];
  ingredients?: ParsedIngredients;
  matchedFoods?: FoodItem[];
  /** Where the nutrition table is in the photo, if it was found */
  table?: PhotoRegion;
  /** Read without confirmation: only good for doubting a value the user enters */
  unconfirmedSugar?: number;
  imageWidth: number;
  imageHeight: number;
  /** Without downloads */
  elapsedMs: number;
  /** Only set by PP-OCR, which finds out the script by itself */
  script?: 'latin' | 'cyrillic';
  modelDownloadMs?: number;
}

export interface VisionCandidate {
  foodId: string;
  nameDe: string;
  category: FoodCategory;
  similarity: number;
  /** Softmax probability over all food items (0..1) */
  confidence: number;
  khPer100g: number;
}

export interface PrecheckSignals {
  edgeDensity: number;
  meanSaturation: number;
  projectionPeriodicity: number;
  blobUniformity: number;
}

export interface PrecheckResult {
  recommendedRoute: 'label' | 'food';
  /** Score from 0 (loose food item) to 1 (nutrition label/text) */
  labelScore: number;
  /** True when the heuristic is uncertain (e.g. 0.30..0.70) and needs anchor verification */
  isGrayZone: boolean;
  signals: PrecheckSignals;
  elapsedMs: number;
}

export interface BenchmarkRun {
  id: string;
  timestamp: string;
  route: RouteTarget | 'anchor';
  requestedMode: AnalysisMode;
  backend: ExecutionBackend;
  modelDownloadMs?: number;
  coldStartMs?: number;
  warmStartMs?: number;
  preprocessMs: number;
  inferenceMs: number;
  totalMs: number;
  imageWidth: number;
  imageHeight: number;
  /** Set when a label was read */
  ocr?: { engine: OcrEngine; elapsedMs: number; hasValue: boolean };
  notes?: string;
  error?: string;
}

export interface DeviceDiagnostics {
  userAgent: string;
  platform: string;
  isIos: boolean;
  iosVersion?: string;
  isSafari: boolean;
  isStandalonePwa: boolean;
  hasWebGpu: boolean;
  hasSharedArrayBuffer: boolean;
  crossOriginIsolated: boolean;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  storageUsageBytes?: number;
  storageQuotaBytes?: number;
  storagePersisted?: boolean;
  lastCrashMarker?: string | null;
  checkedAt: string;
}

export interface MealEntry {
  id: string;
  timestamp: string;
  name: string;
  /** See `FoodItem.nameEn`; dropped when the user renames the entry */
  nameEn?: string;
  /** 'carbs' is a direct "x g carbs" entry without a food: grams = carbs, khPer100g = 100 */
  source: 'barcode' | 'ocr' | 'vision' | 'manual' | 'carbs';
  /** Amount in `unit` */
  grams: number;
  /** Optional on input; stores fill it in */
  unit?: AmountUnit;
  khPer100g: number;
  sugarPer100g?: number;
  carbsGrams: number;
  be: number;
  ke: number;
  foodId?: string;
  variantId?: string;
  variantLabel?: string;
  portionLabel?: string;
  barcode?: string;
  confidence?: number;
}

export type StoredMealEntry = MealEntry & { unit: AmountUnit };

export interface MealTotals {
  carbsGrams: number;
  be: number;
  ke: number;
}

export interface FinishedMeal extends MealTotals {
  id: string;
  /** When the last item was added (ISO) */
  date: string;
  entries: StoredMealEntry[];
}

export interface FoodEmbeddingsFile {
  model: string;
  textModelFile: string;
  dimension: number;
  normalized: true;
  imageSize: number;
  imageMean: [number, number, number];
  imageStd: [number, number, number];
  generatedAt: string;
  anchorPrompts: {
    labelAnchor: string[];
    foodAnchor: string[];
  };
  labelAnchor: number[];
  foodAnchor: number[];
  items: Record<string, number[]>;
}

export interface PerfSpan {
  id: string;
  name: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  meta?: Record<string, string | number | boolean | undefined>;
}

export interface SpanSummaryEntry {
  name: string;
  count: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface WebVitalsSnapshot {
  fcpMs?: number;
  lcpMs?: number;
  cls?: number;
  longTaskCount: number;
  longTaskTotalMs: number;
  maxLongTaskMs: number;
  supported: boolean;
  updatedAt: string;
}

export interface TelemetrySnapshot {
  app: 'broteinheiten';
  version: string;
  exportedAt: string;
  diagnostics: DeviceDiagnostics;
  vitals: WebVitalsSnapshot;
  spanSummary: SpanSummaryEntry[];
  spans: PerfSpan[];
  summaryByRoute: Record<
    string,
    {
      count: number;
      minTotalMs: number;
      medianTotalMs: number;
      p95TotalMs: number;
      medianInferenceMs: number;
    }
  >;
  runs: BenchmarkRun[];
}

export type ConfirmationSubject =
  | {
      kind: 'food';
      food: FoodItem;
      source: 'vision' | 'manual';
      confidence?: number;
    }
  | {
      kind: 'nutrition';
      name: string;
      source: 'barcode' | 'ocr';
      khPer100g: number;
      sugarPer100g?: number;
      /** Serving size in `servingUnit` */
      servingGrams?: number;
      servingUnit?: AmountUnit;
      isLiquid?: boolean;
      barcode?: string;
      imageUrl?: string;
      /** Page of the database the values come from; missing for values read off a label */
      sourceUrl?: string;
      /** The database has a carb value that contradicts itself and is therefore not shown */
      implausible?: true;
    };
