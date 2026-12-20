import type { PerfSpan, SpanSummaryEntry } from '../../types/index.ts';

const MAX_SPANS = 100;
const spanBuffer: PerfSpan[] = [];
let nextSpanSeq = 1;

export type SpanMeta = Record<string, string | number | boolean | undefined>;

export interface ActiveSpan {
  id: string;
  name: string;
  end: (extraMeta?: SpanMeta) => PerfSpan;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function safeMark(name: string): void {
  try {
    if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
      performance.mark(name);
    }
  } catch {
    // Ignore mark errors on constrained environments
  }
}

function safeMeasure(measureName: string, startMark: string, endMark: string): void {
  try {
    if (typeof performance !== 'undefined' && typeof performance.measure === 'function') {
      performance.measure(measureName, startMark, endMark);
    }
  } catch {
    // Ignore measure errors if marks were cleared
  }
}

function safeClearMarks(...names: string[]): void {
  try {
    if (typeof performance !== 'undefined' && typeof performance.clearMarks === 'function') {
      for (const n of names) {
        performance.clearMarks(n);
      }
    }
  } catch {
    // Ignore
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx] ?? 0;
}

/**
 * Startet einen leichtgewichtigen Performance-Span (Ring-Buffer mit den letzten 100 Spans).
 * Nutzt `performance.mark`/`measure`, sofern verfügbar.
 */
export function startSpan(name: string, meta?: SpanMeta): ActiveSpan {
  const id = `sp-${nextSpanSeq++}`;
  const startMs = nowMs();
  const startMark = `be:${id}:start`;
  const endMark = `be:${id}:end`;
  let endedSpan: PerfSpan | null = null;

  safeMark(startMark);

  return {
    id,
    name,
    end(extraMeta?: SpanMeta): PerfSpan {
      if (endedSpan) return endedSpan;

      const endMs = nowMs();
      const durationMs = Math.max(0, round1(endMs - startMs));
      safeMark(endMark);
      safeMeasure(`be:${name}`, startMark, endMark);
      safeClearMarks(startMark, endMark);

      const mergedMeta: SpanMeta | undefined =
        meta || extraMeta ? { ...meta, ...extraMeta } : undefined;

      const span: PerfSpan = {
        id,
        name,
        startMs: round1(startMs),
        endMs: round1(endMs),
        durationMs,
        ...(mergedMeta ? { meta: mergedMeta } : {}),
      };

      spanBuffer.push(span);
      if (spanBuffer.length > MAX_SPANS) {
        spanBuffer.splice(0, spanBuffer.length - MAX_SPANS);
      }

      endedSpan = span;
      return span;
    },
  };
}

/**
 * Gibt eine Kopie der gespeicherten Spans (chronologisch) zurück.
 */
export function getSpans(): PerfSpan[] {
  return [...spanBuffer];
}

/**
 * Leert den Span-Ring-Buffer.
 */
export function clearSpans(): void {
  spanBuffer.length = 0;
}

/**
 * Aggregiert alle gespeicherten Spans pro Name (Count, Min, P50, P95, Max in ms).
 */
export function getSpanSummary(): SpanSummaryEntry[] {
  const groups = new Map<string, number[]>();
  for (const span of spanBuffer) {
    const list = groups.get(span.name) ?? [];
    list.push(span.durationMs);
    groups.set(span.name, list);
  }

  const summary: SpanSummaryEntry[] = [];
  for (const [name, durations] of groups.entries()) {
    const sorted = [...durations].sort((a, b) => a - b);
    summary.push({
      name,
      count: sorted.length,
      minMs: sorted[0] ?? 0,
      p50Ms: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      maxMs: sorted[sorted.length - 1] ?? 0,
    });
  }

  return summary.sort((a, b) => a.name.localeCompare(b.name));
}
