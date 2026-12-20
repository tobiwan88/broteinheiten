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

export type VisionModelVariant = 'int8' | 'fp32';

export type ExecutionBackend = 'wasm' | 'webgpu';

export type RouteTarget = 'barcode' | 'label' | 'food';

export type UnitMode = 'BE' | 'KE';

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
  source: 'openfoodfacts' | 'not-found' | 'offline' | 'error';
  productName?: string;
  brands?: string;
  imageUrl?: string;
  servingSizeText?: string;
  servingGrams?: number;
  khPer100g?: number;
  sugarPer100g?: number;
  khPerServing?: number;
  error?: string;
  lookupMs: number;
}

export interface ParsedIngredients {
  items: string[];
  carbDrivers: string[];
  lowCarbHints: string[];
}

export interface OcrNutritionResult {
  rawText: string;
  engine: 'tesseract-fast' | 'paddleocr-v5';
  khPer100g?: number;
  sugarPer100g?: number;
  fiberPer100g?: number;
  kcalPer100g?: number;
  servingGrams?: number;
  khPerServing?: number;
  isLiquid?: boolean;
  confidence?: number;
  detectedLines: string[];
  warnings: string[];
  ingredients?: ParsedIngredients;
  matchedFoods?: FoodItem[];
  elapsedMs: number;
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
  recommendedRoute: RouteTarget;
  /** Score from 0 (loose food item) to 1 (nutrition label/text) */
  labelScore: number;
  /** True when the heuristic is uncertain (e.g. 0.30..0.70) and needs anchor verification */
  isGrayZone: boolean;
  reason: string;
  signals: PrecheckSignals;
  barcodeDetected?: string;
  anchorScores?: {
    labelSimilarity: number;
    foodSimilarity: number;
  };
  elapsedMs: number;
}

export interface BenchmarkRun {
  id: string;
  timestamp: string;
  route: RouteTarget | 'anchor';
  requestedMode: AnalysisMode;
  backend: ExecutionBackend;
  modelVariant?: VisionModelVariant;
  modelDownloadMs?: number;
  coldStartMs?: number;
  warmStartMs?: number;
  preprocessMs: number;
  inferenceMs: number;
  totalMs: number;
  imageWidth: number;
  imageHeight: number;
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
  source: 'barcode' | 'ocr' | 'vision' | 'manual';
  grams: number;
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
      servingGrams?: number;
      isLiquid?: boolean;
      barcode?: string;
      imageUrl?: string;
    };
