import type { BenchmarkRun, DeviceDiagnostics, OcrEngine, TelemetrySnapshot } from '../../types/index.ts';
import { getSpanSummary, getSpans } from './spans.ts';
import { getVitalsSnapshot } from './vitals.ts';

export const CRASH_MARKER_KEY = 'broteinheiten_crash_marker';
const BENCHMARK_HISTORY_KEY = 'broteinheiten_benchmark_history';
const MAX_BENCHMARK_RUNS = 50;

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Safari private mode / quota exceeded
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function detectIos(ua: string, platform: string): boolean {
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (platform === 'MacIntel' && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1) {
    return true;
  }
  return false;
}

function extractIosVersion(ua: string, isIos: boolean): string | undefined {
  if (!isIos) return undefined;
  const osMatch = ua.match(/OS (\d+)[._](\d+)(?:[._](\d+))?/i);
  if (osMatch?.[1] && osMatch[2]) {
    return osMatch[3] ? `${osMatch[1]}.${osMatch[2]}.${osMatch[3]}` : `${osMatch[1]}.${osMatch[2]}`;
  }
  const versionMatch = ua.match(/Version\/(\d+)\.(\d+)(?:\.(\d+))?/i);
  if (versionMatch?.[1] && versionMatch[2]) {
    return versionMatch[3]
      ? `${versionMatch[1]}.${versionMatch[2]}.${versionMatch[3]}`
      : `${versionMatch[1]}.${versionMatch[2]}`;
  }
  return undefined;
}

export async function getDeviceDiagnostics(): Promise<DeviceDiagnostics> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = nav?.userAgent ?? '';
  const platform = nav?.platform ?? '';
  const isIos = detectIos(ua, platform);
  const iosVersion = extractIosVersion(ua, isIos);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|Chrome|Chromium|Android/i.test(ua);

  const isStandalonePwa =
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((nav as (Navigator & { standalone?: boolean }) | undefined)?.standalone);

  const hasWebGpu = Boolean(nav && 'gpu' in nav && (nav as Navigator & { gpu?: unknown }).gpu);
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const crossOriginIsolated =
    typeof globalThis.crossOriginIsolated === 'boolean' ? globalThis.crossOriginIsolated : false;

  const hardwareConcurrency = nav?.hardwareConcurrency;
  const deviceMemoryGb = (nav as (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory;

  let storageUsageBytes: number | undefined;
  let storageQuotaBytes: number | undefined;
  let storagePersisted: boolean | undefined;

  if (nav?.storage?.estimate) {
    try {
      const estimate = await nav.storage.estimate();
      storageUsageBytes = estimate.usage;
      storageQuotaBytes = estimate.quota;
    } catch {
      // Storage estimate unavailable
    }
  }

  if (nav?.storage?.persisted) {
    try {
      storagePersisted = await nav.storage.persisted();
    } catch {
      // Persisted check unavailable
    }
  }

  return {
    userAgent: ua,
    platform,
    isIos,
    iosVersion,
    isSafari,
    isStandalonePwa,
    hasWebGpu,
    hasSharedArrayBuffer,
    crossOriginIsolated,
    hardwareConcurrency,
    deviceMemoryGb,
    storageUsageBytes,
    storageQuotaBytes,
    storagePersisted,
    lastCrashMarker: readStorage(CRASH_MARKER_KEY),
    checkedAt: new Date().toISOString(),
  };
}

const activeCrashMarkers = new Map<number, { label: string; startedAt: string }>();
let nextCrashToken = 1;

/**
 * Setzt vor ML-Inferenz einen persistenten Marker in localStorage.
 * Bleibt dieser nach einem Neustart stehen, hat iOS Jetsam den Tab wahrscheinlich beendet.
 * Gibt ein Token zurück, damit überlappende Läufe sich nicht gegenseitig den Marker löschen.
 */
export function markInferenceStart(label: string): number {
  const token = nextCrashToken++;
  const entry = {
    label,
    startedAt: new Date().toISOString(),
  };
  activeCrashMarkers.set(token, entry);
  writeStorage(CRASH_MARKER_KEY, JSON.stringify(entry));
  return token;
}

export function markInferenceEnd(token?: number): void {
  if (token !== undefined) {
    activeCrashMarkers.delete(token);
  } else {
    const lastKey = Array.from(activeCrashMarkers.keys()).pop();
    if (lastKey !== undefined) {
      activeCrashMarkers.delete(lastKey);
    }
  }

  if (activeCrashMarkers.size === 0) {
    removeStorage(CRASH_MARKER_KEY);
    return;
  }

  let latest: { label: string; startedAt: string } | undefined;
  for (const entry of activeCrashMarkers.values()) {
    latest = entry;
  }
  if (latest) {
    writeStorage(CRASH_MARKER_KEY, JSON.stringify(latest));
  }
}

const VALID_BENCHMARK_ROUTES = new Set(['barcode', 'label', 'food', 'anchor']);
const VALID_BENCHMARK_MODES = new Set(['auto', 'label', 'food']);
const VALID_BENCHMARK_BACKENDS = new Set(['wasm', 'webgpu']);

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isOptionalFiniteNum(v: unknown): boolean {
  return v === undefined || isFiniteNum(v);
}

function isOptionalString(v: unknown): boolean {
  return v === undefined || typeof v === 'string';
}

function isOptionalReading(v: unknown): boolean {
  if (v === undefined) return true;
  if (!v || typeof v !== 'object') return false;
  const { engine, elapsedMs, hasValue } = v as Record<string, unknown>;
  return (
    (engine === 'tesseract' || engine === 'paddle') &&
    isFiniteNum(elapsedMs) &&
    typeof hasValue === 'boolean'
  );
}

function isValidBenchmarkRun(value: unknown): value is BenchmarkRun {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.timestamp === 'string' &&
    typeof obj.route === 'string' &&
    VALID_BENCHMARK_ROUTES.has(obj.route) &&
    typeof obj.requestedMode === 'string' &&
    VALID_BENCHMARK_MODES.has(obj.requestedMode) &&
    typeof obj.backend === 'string' &&
    VALID_BENCHMARK_BACKENDS.has(obj.backend) &&
    isOptionalFiniteNum(obj.modelDownloadMs) &&
    isOptionalFiniteNum(obj.coldStartMs) &&
    isOptionalFiniteNum(obj.warmStartMs) &&
    isFiniteNum(obj.preprocessMs) &&
    isFiniteNum(obj.inferenceMs) &&
    isFiniteNum(obj.totalMs) &&
    isFiniteNum(obj.imageWidth) &&
    isFiniteNum(obj.imageHeight) &&
    isOptionalReading(obj.ocr) &&
    isOptionalString(obj.notes) &&
    isOptionalString(obj.error)
  );
}

export function getBenchmarkHistory(): BenchmarkRun[] {
  const raw = readStorage(BENCHMARK_HISTORY_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidBenchmarkRun);
  } catch {
    return [];
  }
}

export function recordBenchmark(run: BenchmarkRun): void {
  const existing = getBenchmarkHistory();
  const next = [run, ...existing].slice(0, MAX_BENCHMARK_RUNS);
  writeStorage(BENCHMARK_HISTORY_KEY, JSON.stringify(next));
}

export function clearBenchmarkHistory(): void {
  removeStorage(BENCHMARK_HISTORY_KEY);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx] ?? 0;
}

export interface ReaderSummary {
  engine: OcrEngine;
  count: number;
  /** Readings with a carb value */
  withValue: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

/** How long each label reader took, so that both can be compared on the same device. */
export function summarizeReaders(runs: BenchmarkRun[]): ReaderSummary[] {
  return (['tesseract', 'paddle'] as const).flatMap((engine) => {
    const readings = runs.flatMap(({ ocr }) => (ocr?.engine === engine ? [ocr] : []));
    if (readings.length === 0) return [];
    const sorted = readings.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
    return {
      engine,
      count: readings.length,
      withValue: readings.filter(({ hasValue }) => hasValue).length,
      p50Ms: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      maxMs: sorted.at(-1) ?? 0,
    };
  });
}

function buildSummaryByRoute(runs: BenchmarkRun[]): TelemetrySnapshot['summaryByRoute'] {
  const byRoute: TelemetrySnapshot['summaryByRoute'] = {};
  const groups = new Map<string, BenchmarkRun[]>();
  for (const run of runs) {
    const list = groups.get(run.route) ?? [];
    list.push(run);
    groups.set(run.route, list);
  }

  for (const [route, list] of groups.entries()) {
    const totals = list.map((r) => r.totalMs).sort((a, b) => a - b);
    const inferences = list.map((r) => r.inferenceMs).sort((a, b) => a - b);
    byRoute[route] = {
      count: list.length,
      minTotalMs: totals[0] ?? 0,
      medianTotalMs: percentile(totals, 0.5),
      p95TotalMs: percentile(totals, 0.95),
      medianInferenceMs: percentile(inferences, 0.5),
    };
  }

  return byRoute;
}

export function exportObservabilityJson(diag: DeviceDiagnostics, runs: BenchmarkRun[]): string {
  const payload: TelemetrySnapshot = {
    app: 'broteinheiten',
    version: '0.2.0',
    exportedAt: new Date().toISOString(),
    diagnostics: diag,
    vitals: getVitalsSnapshot(),
    spanSummary: getSpanSummary(),
    spans: getSpans(),
    summaryByRoute: buildSummaryByRoute(runs),
    runs,
  };

  return JSON.stringify(payload, null, 2);
}
