import type { WebVitalsSnapshot } from '../../types/index.ts';

interface LayoutShiftEntry extends PerformanceEntry {
  value?: number;
  hadRecentInput?: boolean;
}

let initialized = false;
let supported = false;
let fcpMs: number | undefined;
let lcpMs: number | undefined;
let clsValue = 0;
let clsSeen = false;
let longTaskCount = 0;
let longTaskTotalMs = 0;
let maxLongTaskMs = 0;
let updatedAt = new Date().toISOString();
const observers: PerformanceObserver[] = [];

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function touch(): void {
  updatedAt = new Date().toISOString();
}

function observeType(type: string, callback: (entries: PerformanceEntry[]) => void): boolean {
  if (typeof PerformanceObserver === 'undefined') return false;
  const supportedTypes = PerformanceObserver.supportedEntryTypes;
  if (Array.isArray(supportedTypes) && !supportedTypes.includes(type)) {
    return false;
  }

  try {
    const observer = new PerformanceObserver((list) => {
      callback(list.getEntries());
      touch();
    });
    observer.observe({ type, buffered: true });
    observers.push(observer);
    return true;
  } catch {
    return false;
  }
}

/**
 * Initialisiert leichtgewichtige Web-Vitals-Observer (FCP, LCP, CLS, Long Tasks > 50 ms).
 * SSR-sicher und mit Feature-Guards für iOS Safari.
 */
export function initVitalsObserver(): void {
  if (initialized) return;
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;
  initialized = true;

  const hasPaint = observeType('paint', (entries) => {
    for (const entry of entries) {
      if (entry.name === 'first-contentful-paint') {
        fcpMs = round1(entry.startTime);
      }
    }
  });

  const hasLcp = observeType('largest-contentful-paint', (entries) => {
    const last = entries[entries.length - 1];
    if (last) {
      lcpMs = round1(last.startTime);
    }
  });

  const hasCls = observeType('layout-shift', (entries) => {
    for (const raw of entries) {
      const entry = raw as LayoutShiftEntry;
      if (entry.hadRecentInput) continue;
      if (typeof entry.value === 'number' && Number.isFinite(entry.value)) {
        clsSeen = true;
        clsValue += entry.value;
      }
    }
  });

  const hasLongTask = observeType('longtask', (entries) => {
    for (const entry of entries) {
      if (entry.duration > 50) {
        longTaskCount += 1;
        longTaskTotalMs += entry.duration;
        if (entry.duration > maxLongTaskMs) {
          maxLongTaskMs = entry.duration;
        }
      }
    }
  });

  supported = hasPaint || hasLcp || hasCls || hasLongTask;
  touch();
}

/**
 * Liefert den aktuellen Snapshot der erfassten Web Vitals.
 */
export function getVitalsSnapshot(): WebVitalsSnapshot {
  return {
    ...(fcpMs !== undefined ? { fcpMs } : {}),
    ...(lcpMs !== undefined ? { lcpMs } : {}),
    ...(clsSeen ? { cls: round3(clsValue) } : {}),
    longTaskCount,
    longTaskTotalMs: round1(longTaskTotalMs),
    maxLongTaskMs: round1(maxLongTaskMs),
    supported,
    updatedAt,
  };
}

/**
 * Beendet alle registrierten Observer (z. B. für Tests oder Teardown).
 */
export function disposeVitalsObserver(): void {
  while (observers.length > 0) {
    const observer = observers.pop();
    observer?.disconnect();
  }
  initialized = false;
}
