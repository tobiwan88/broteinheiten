<script lang="ts">
	import {
		getBenchmarkHistory,
		summarizeReaders,
	} from '#lib/core/observability/diagnostics.ts';
	import { clearSpans, getSpanSummary } from '#lib/core/observability/spans.ts';
	import { getVitalsSnapshot } from '#lib/core/observability/vitals.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import { offlineStore } from '#lib/state/offline.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import ToggleRow from '../ToggleRow.svelte';
	import LabSection from './LabSection.svelte';

	let { onFeedback }: { onFeedback: (text: string) => void } = $props();

	const READERS = { tesseract: 'Tesseract', paddle: 'PP-OCR' } as const;

	const runs = getBenchmarkHistory();
	const readers = summarizeReaders(runs);
	const latest = runs.find(({ ocr }) => ocr)?.ocr;
	const vitals = getVitalsSnapshot();
	const vitalTiles = [
		['FCP', formatMs(vitals.fcpMs)],
		['LCP', formatMs(vitals.lcpMs)],
		['CLS', vitals.cls === undefined ? '–' : decimal(vitals.cls, 3)],
		['Long Tasks', `${vitals.longTaskCount} (${formatMs(vitals.maxLongTaskMs)})`],
	] as const;

	let spans = $state.raw(getSpanSummary());

	function formatMs(value: number | undefined): string {
		return value === undefined || !Number.isFinite(value) ? '–' : `${Math.round(value)} ms`;
	}

	function handleReader(usePaddle: boolean) {
		settingsStore.setOcrEngine(usePaddle ? 'paddle' : 'tesseract');
		void offlineStore.refresh();
	}

	function handleClear() {
		clearSpans();
		spans = getSpanSummary();
		onFeedback(t('Spans geleert.'));
	}
</script>

<LabSection title={t('Etiketten lesen')}>
	<ToggleRow
		label={t('PP-OCR statt Tesseract (experimentell)')}
		description={t('Erkennt die Schrift selbst. Lädt beim ersten Lesen bis zu 17 MB.')}
		checked={settingsStore.ocrEngine === 'paddle'}
		onChange={handleReader}
	/>
	{#if latest}
		<div class="spans-table-wrap">
			<table class="spans-table tabular">
				<thead>
					<tr>
						<th>{t('Leser')}</th><th>P50</th><th>P95</th><th>Max</th><th>{t('Wert')}</th><th>n</th>
					</tr>
				</thead>
				<tbody>
					{#each readers as entry (entry.engine)}
						<tr>
							<td>{READERS[entry.engine]}</td>
							<td>{formatMs(entry.p50Ms)}</td>
							<td>{formatMs(entry.p95Ms)}</td>
							<td>{formatMs(entry.maxMs)}</td>
							<td>{entry.withValue}</td>
							<td>{entry.count}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="tabular">
			{t('Zuletzt')}: {READERS[latest.engine]} · {formatMs(latest.elapsedMs)}.
			{t('Dauer ohne Downloads. „Wert“: Lesungen mit Kohlenhydratwert.')}
		</p>
	{:else}
		<p>{t('Noch kein Etikett gelesen.')}</p>
	{/if}
</LabSection>

<LabSection title="Web Vitals">
	<dl class="vitals-grid">
		{#each vitalTiles as [label, value] (label)}
			<div class="vital-tile">
				<dt>{label}</dt>
				<dd class="tabular">{value}</dd>
			</div>
		{/each}
	</dl>
</LabSection>

<LabSection
	title="Performance Spans"
	actionLabel={spans.length > 0 ? t('Spans leeren') : undefined}
	onAction={handleClear}
>
	{#if spans.length === 0}
		<p>{t('Noch keine Spans aufgezeichnet.')}</p>
	{:else}
		<div class="spans-table-wrap">
			<table class="spans-table tabular">
				<thead>
					<tr><th>Span</th><th>P50</th><th>P95</th><th>Max</th><th>n</th></tr>
				</thead>
				<tbody>
					{#each spans as entry (entry.name)}
						<tr>
							<td>{entry.name}</td>
							<td>{formatMs(entry.p50Ms)}</td>
							<td>{formatMs(entry.p95Ms)}</td>
							<td>{formatMs(entry.maxMs)}</td>
							<td>{entry.count}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</LabSection>

<style>
	p {
		font-size: 0.88rem;
		color: var(--sheet-text-muted);
	}

	.vitals-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
		gap: 8px;
		margin: 0;
	}

	.vital-tile {
		padding: 11px 13px;
		border-radius: 14px;
		background: var(--sheet-surface);
	}

	dt {
		font-size: 0.74rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	dd {
		margin: 0;
		font-size: 0.98rem;
		font-weight: 700;
	}

	.spans-table-wrap {
		border: 1px solid var(--sheet-hairline);
		border-radius: 14px;
		overflow-x: auto;
	}

	.spans-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.8rem;
	}

	th,
	td {
		padding: 8px 10px;
		text-align: right;
		white-space: nowrap;
	}

	th:first-child,
	td:first-child {
		text-align: left;
		font-weight: 600;
	}

	th {
		background: var(--sheet-surface);
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	tbody tr + tr td {
		border-top: 1px solid var(--sheet-hairline);
	}
</style>
