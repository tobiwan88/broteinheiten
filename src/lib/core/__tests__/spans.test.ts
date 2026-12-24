import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BenchmarkRun, OcrEngine } from '../../types/index.ts';
import { summarizeReaders } from '../observability/diagnostics.ts';
import { clearSpans, getSpanSummary, getSpans, startSpan } from '../observability/spans.ts';

describe('observability spans', () => {
	beforeEach(() => {
		clearSpans();
		vi.restoreAllMocks();
	});

	it('records span start, end, duration, and merged metadata', () => {
		const span = startSpan('pipeline.precheck', { mode: 'auto' });
		const finished = span.end({ route: 'food', labelScore: 0.12 });

		expect(finished.name).toBe('pipeline.precheck');
		expect(finished.durationMs).toBeGreaterThanOrEqual(0);
		expect(finished.endMs).toBeGreaterThanOrEqual(finished.startMs);
		expect(finished.meta).toEqual({ mode: 'auto', route: 'food', labelScore: 0.12 });

		const all = getSpans();
		expect(all).toHaveLength(1);
		expect(all[0]?.id).toBe(finished.id);
	});

	it('makes end() idempotent so double-closing does not duplicate spans', () => {
		const span = startSpan('pipeline.barcode');
		const first = span.end({ hit: false });
		const second = span.end({ hit: true });

		expect(second).toEqual(first);
		expect(getSpans()).toHaveLength(1);
	});

	it('caps the ring buffer at the last 100 spans', () => {
		for (let i = 0; i < 125; i += 1) {
			startSpan('ring.test', { index: i }).end();
		}

		const all = getSpans();
		expect(all).toHaveLength(100);
		expect(all[0]?.meta?.index).toBe(25);
		expect(all[99]?.meta?.index).toBe(124);
	});

	it('computes count, min, p50, p95, and max per span name', () => {
		let now = 0;
		vi.spyOn(performance, 'now').mockImplementation(() => now);

		const durations = [10, 20, 30, 40, 100];
		for (const d of durations) {
			const s = startSpan('pipeline.vision');
			now += d;
			s.end();
		}

		const b = startSpan('pipeline.ocr');
		now += 55;
		b.end();

		const summary = getSpanSummary();
		expect(summary).toHaveLength(2);

		const ocr = summary.find((entry) => entry.name === 'pipeline.ocr');
		expect(ocr).toEqual({
			name: 'pipeline.ocr',
			count: 1,
			minMs: 55,
			p50Ms: 55,
			p95Ms: 55,
			maxMs: 55,
		});

		const vision = summary.find((entry) => entry.name === 'pipeline.vision');
		expect(vision?.count).toBe(5);
		expect(vision?.minMs).toBe(10);
		expect(vision?.p50Ms).toBe(30);
		expect(vision?.maxMs).toBe(100);
		expect(vision?.p95Ms).toBeGreaterThanOrEqual(40);
		expect(vision?.p95Ms).toBeLessThanOrEqual(100);
	});

	it('clears all stored spans', () => {
		startSpan('pipeline.total').end();
		expect(getSpans()).toHaveLength(1);
		clearSpans();
		expect(getSpans()).toHaveLength(0);
		expect(getSpanSummary()).toEqual([]);
	});
});

describe('summarizeReaders', () => {
	it('compares the label readers and ignores other runs', () => {
		const run = (ocr?: BenchmarkRun['ocr']) => ({ ocr }) as BenchmarkRun;
		const read = (engine: OcrEngine, elapsedMs: number, hasValue = true) => run({ engine, elapsedMs, hasValue });
		expect(
			summarizeReaders([run(), read('paddle', 900), read('tesseract', 50), read('paddle', 300, false), read('paddle', 500)])
		).toEqual([
			{ engine: 'tesseract', count: 1, withValue: 1, p50Ms: 50, p95Ms: 50, maxMs: 50 },
			{ engine: 'paddle', count: 3, withValue: 2, p50Ms: 500, p95Ms: 500, maxMs: 900 },
		]);
		expect(summarizeReaders([run()])).toEqual([]);
	});
});
