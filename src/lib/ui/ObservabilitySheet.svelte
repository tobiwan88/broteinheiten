<script lang="ts">
	import Copy from 'lucide-svelte/icons/copy';
	import Download from 'lucide-svelte/icons/download';
	import X from 'lucide-svelte/icons/x';
	import { FOOD_PACKS } from '#lib/core/catalog/foods.ts';
	import { formatBytes } from '#lib/core/catalog/meta.ts';
	import {
		clearModelCache,
		getModelCacheStatus,
		type CacheStatus,
	} from '#lib/core/ml/cache.ts';
	import { releaseMlResources } from '#lib/core/ml/pipeline.ts';
	import {
		clearBenchmarkHistory,
		exportObservabilityJson,
		getBenchmarkHistory,
		getDeviceDiagnostics,
	} from '#lib/core/observability/diagnostics.ts';
	import { clearSpans, getSpanSummary } from '#lib/core/observability/spans.ts';
	import { getVitalsSnapshot } from '#lib/core/observability/vitals.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type {
		BenchmarkRun,
		DeviceDiagnostics,
		SpanSummaryEntry,
		WebVitalsSnapshot,
	} from '#lib/types/index.ts';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();

	let diag = $state<DeviceDiagnostics | null>(null);
	let cache = $state<CacheStatus | null>(null);
	let vitals = $state<WebVitalsSnapshot | null>(null);
	let spanSummary = $state<SpanSummaryEntry[]>([]);
	let runs = $state<BenchmarkRun[]>([]);
	let feedback = $state<string | null>(null);
	let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

	function showFeedback(text: string) {
		feedback = text;
		if (feedbackTimer) clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(() => {
			feedback = null;
		}, 2400);
	}

	async function refreshAll() {
		vitals = getVitalsSnapshot();
		spanSummary = getSpanSummary();
		runs = getBenchmarkHistory();
		const [nextDiag, nextCache] = await Promise.all([
			getDeviceDiagnostics(),
			getModelCacheStatus(),
		]);
		diag = nextDiag;
		cache = nextCache;
	}

	$effect(() => {
		if (!open) return;
		void refreshAll();
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				onClose();
			}
		}
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			if (feedbackTimer) {
				clearTimeout(feedbackTimer);
				feedbackTimer = null;
			}
		};
	});

	function formatCacheLabel(status: CacheStatus | null): string {
		if (!status) return 'Lade…';
		const backend =
			status.backend === 'opfs'
				? 'OPFS'
				: status.backend === 'cache-api'
					? 'Cache API'
					: 'Keiner';
		return `${backend} · ${status.cachedModels.length} Datei(en) · ${formatBytes(status.totalBytes)}`;
	}

	function formatMs(value: number | undefined): string {
		if (value === undefined || !Number.isFinite(value)) return '–';
		return `${Math.round(value)} ms`;
	}

	function formatTimestamp(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return date.toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		});
	}

	async function handleClearSpans() {
		clearSpans();
		spanSummary = getSpanSummary();
		showFeedback('Spans geleert.');
	}

	async function handleClearCache() {
		await clearModelCache();
		cache = await getModelCacheStatus();
		showFeedback('Modell-Cache geleert.');
	}

	async function handleReleaseMemory() {
		await releaseMlResources();
		showFeedback('ML-Worker beendet & RAM freigegeben.');
	}

	function handleClearBenchmarks() {
		clearBenchmarkHistory();
		runs = [];
		showFeedback('Benchmark-Historie geleert.');
	}

	async function buildExportJson(): Promise<string> {
		const activeDiag = diag ?? (await getDeviceDiagnostics());
		return exportObservabilityJson(activeDiag, getBenchmarkHistory());
	}

	async function handleCopyJson() {
		try {
			const json = await buildExportJson();
			await navigator.clipboard.writeText(json);
			showFeedback('Telemetrie-JSON kopiert.');
		} catch {
			showFeedback('Kopieren nicht möglich.');
		}
	}

	async function handleExportJson() {
		try {
			const json = await buildExportJson();
			const blob = new Blob([json], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = `broteinheiten-telemetrie-${new Date().toISOString().slice(0, 10)}.json`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			// Verzögertes revokeObjectURL für iOS Safari Downloads
			setTimeout(() => URL.revokeObjectURL(url), 1500);
			showFeedback('Export gestartet.');
		} catch {
			showFeedback('Export fehlgeschlagen.');
		}
	}
</script>

{#if open}
	<div
		class="sheet-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div class="sheet lab-sheet" role="dialog" aria-modal="true" aria-label="Labor & Diagnose">
			<div class="sheet-handle lab-handle" aria-hidden="true"></div>
			<header class="sheet-header lab-header">
				<h2 class="sheet-title lab-title">Labor &amp; Diagnose</h2>
				<button type="button" class="sheet-close lab-close" aria-label="Labor schließen" onclick={onClose}>
					<X size={18} />
				</button>
			</header>

			<div class="sheet-body lab-body">
				{#if feedback}
					<div class="lab-feedback" role="status">{feedback}</div>
				{/if}

				<!-- Web Vitals -->
				<section class="lab-section">
					<h3 class="section-heading">Web Vitals</h3>
					<div class="vitals-grid">
						<div class="vital-tile">
							<span class="vital-label">FCP</span>
							<span class="vital-value tabular">{formatMs(vitals?.fcpMs)}</span>
						</div>
						<div class="vital-tile">
							<span class="vital-label">LCP</span>
							<span class="vital-value tabular">{formatMs(vitals?.lcpMs)}</span>
						</div>
						<div class="vital-tile">
							<span class="vital-label">CLS</span>
							<span class="vital-value tabular">
								{vitals?.cls !== undefined ? vitals.cls.toFixed(3).replace('.', ',') : '–'}
							</span>
						</div>
						<div class="vital-tile">
							<span class="vital-label">Long Tasks</span>
							<span class="vital-value tabular">
								{vitals ? `${vitals.longTaskCount} (${Math.round(vitals.maxLongTaskMs)} ms)` : '–'}
							</span>
						</div>
					</div>
				</section>

				<!-- Performance Spans -->
				<section class="lab-section">
					<div class="section-row">
						<h3 class="section-heading">Performance Spans</h3>
						{#if spanSummary.length > 0}
							<button type="button" class="btn-link" onclick={handleClearSpans}>Spans leeren</button>
						{/if}
					</div>
					{#if spanSummary.length === 0}
						<p class="lab-empty">Noch keine Spans aufgezeichnet.</p>
					{:else}
						<div class="spans-table-wrap">
							<table class="spans-table tabular">
								<thead>
									<tr>
										<th>Span</th>
										<th>P50</th>
										<th>P95</th>
										<th>Max</th>
										<th>n</th>
									</tr>
								</thead>
								<tbody>
									{#each spanSummary as entry (entry.name)}
										<tr>
											<td class="span-name">{entry.name}</td>
											<td>{Math.round(entry.p50Ms)} ms</td>
											<td>{Math.round(entry.p95Ms)} ms</td>
											<td>{Math.round(entry.maxMs)} ms</td>
											<td>{entry.count}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</section>

				<!-- A/B-Einstellungen -->
				<section class="lab-section">
					<h3 class="section-heading">A/B-Einstellungen</h3>
					<div class="setting-row">
						<span>Vision-Modell</span>
						<span class="setting-info tabular">MobileCLIP2-S0 FP32 · 43,4 MB · ~130 ms Warm-Inferenz</span>
					</div>
					<div class="setting-row">
						<span>Backend</span>
						<div class="lab-segmented" role="radiogroup" aria-label="Execution-Backend">
							<button
								type="button"
								class="lab-seg-item"
								role="radio"
								aria-checked={settingsStore.backend === 'wasm'}
								onclick={() => settingsStore.setBackend('wasm')}
							>
								WASM
							</button>
							<button
								type="button"
								class="lab-seg-item"
								role="radio"
								aria-checked={settingsStore.backend === 'webgpu'}
								onclick={() => settingsStore.setBackend('webgpu')}
							>
								WebGPU
							</button>
						</div>
					</div>
					<label class="toggle-row">
						<span>Kyrillische Etiketten (RU)</span>
						<input
							type="checkbox"
							checked={settingsStore.ocrRussian}
							onchange={(e) => settingsStore.setOcrRussian((e.currentTarget as HTMLInputElement).checked)}
						/>
					</label>

					<div class="packs-list">
						{#each FOOD_PACKS as pack (pack.id)}
							<label class="toggle-row">
								<div class="pack-copy">
									<span class="pack-name">{pack.nameDe}</span>
									<span class="pack-desc">{pack.descriptionDe}</span>
								</div>
								<input
									type="checkbox"
									disabled={pack.required}
									checked={settingsStore.enabledPacks.includes(pack.id)}
									onchange={() => settingsStore.togglePack(pack.id)}
								/>
							</label>
						{/each}
					</div>
				</section>

				<!-- Gerät, Cache & Speicher -->
				<section class="lab-section">
					<h3 class="section-heading">Gerät, Cache &amp; Speicher</h3>
					<div class="diag-list">
						<div class="diag-kv">
							<span class="diag-kv-key">Modell-Cache</span>
							<span class="diag-kv-val tabular">{formatCacheLabel(cache)}</span>
						</div>
						<div class="diag-kv">
							<span class="diag-kv-key">Plattform</span>
							<span class="diag-kv-val">
								{diag ? `${diag.isIos ? `iOS ${diag.iosVersion ?? ''}`.trim() : diag.platform || 'Web'} · ${diag.isSafari ? 'Safari' : 'Browser'}` : 'Lade…'}
							</span>
						</div>
						<div class="diag-kv">
							<span class="diag-kv-key">WebGPU / SAB</span>
							<span class="diag-kv-val">
								{diag ? `${diag.hasWebGpu ? 'Ja' : 'Nein'} / ${diag.hasSharedArrayBuffer ? 'Ja' : 'Nein'}` : 'Lade…'}
							</span>
						</div>
						<div class="diag-kv">
							<span class="diag-kv-key">Speicher-Quote</span>
							<span class="diag-kv-val tabular">
								{diag ? `${formatBytes(diag.storageUsageBytes)} / ${formatBytes(diag.storageQuotaBytes)}` : 'Lade…'}
							</span>
						</div>
					</div>
					<div class="lab-actions">
						<button type="button" class="lab-btn-secondary btn-compact" onclick={handleClearCache}>
							Cache leeren
						</button>
						<button type="button" class="lab-btn-secondary btn-compact" onclick={handleReleaseMemory}>
							RAM freigeben
						</button>
					</div>
				</section>

				<!-- Benchmark-Historie -->
				<section class="lab-section">
					<div class="section-row">
						<h3 class="section-heading">Benchmark-Historie ({runs.length})</h3>
						{#if runs.length > 0}
							<button type="button" class="btn-link" onclick={handleClearBenchmarks}>
								Verlauf leeren
							</button>
						{/if}
					</div>
					{#if runs.length === 0}
						<p class="lab-empty">Noch keine Benchmarks gespeichert.</p>
					{:else}
						<div class="bench-list">
							{#each runs.slice(0, 10) as run (run.id)}
								<article class="bench-card">
									<div class="bench-top">
										<span class="bench-route">{run.route.toUpperCase()} · {run.backend}{run.modelVariant ? ` (${run.modelVariant})` : ''}</span>
										<span class="bench-time tabular">{formatTimestamp(run.timestamp)}</span>
									</div>
									<div class="bench-metrics tabular">
										<span>Gesamt: {Math.round(run.totalMs)} ms</span>
										<span>Inferenz: {Math.round(run.inferenceMs)} ms</span>
										<span>Prep: {Math.round(run.preprocessMs)} ms</span>
									</div>
									{#if run.error}
										<div class="bench-error">Fehler: {run.error}</div>
									{/if}
								</article>
							{/each}
						</div>
					{/if}
				</section>

				<!-- Export -->
				<section class="lab-section lab-export">
					<button type="button" class="lab-btn-secondary btn-compact" onclick={handleCopyJson}>
						<Copy size={15} />
						<span>Telemetrie-JSON kopieren</span>
					</button>
					<button type="button" class="lab-btn-primary btn-compact" onclick={handleExportJson}>
						<Download size={15} />
						<span>Exportieren</span>
					</button>
				</section>
			</div>
		</div>
	</div>
{/if}

<style>
	.lab-sheet {
		height: min(88dvh, 780px);
		background: var(--sheet-bg, #f6f5f1);
		color: var(--sheet-text, #1b2326);
		border-radius: var(--radius-sheet, 28px) var(--radius-sheet, 28px) 0 0;
	}

	@media (min-width: 640px) {
		.lab-sheet {
			border-radius: var(--radius-sheet, 28px);
		}
	}

	.lab-handle {
		background: rgba(27, 35, 38, 0.16);
	}

	.lab-header {
		border-bottom-color: var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.lab-title {
		color: var(--sheet-text, #1b2326);
	}

	.lab-close {
		background: var(--sheet-surface, #eceae4);
		color: var(--sheet-text, #1b2326);
	}

	.lab-body {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.lab-feedback {
		padding: 10px 12px;
		border-radius: 12px;
		background: #ffffff;
		border: 1px solid rgba(63, 122, 92, 0.28);
		color: var(--accent, #3f7a5c);
		font-size: 0.85rem;
		font-weight: 600;
	}

	.lab-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.section-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.section-heading {
		font-size: 0.76rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--sheet-text-muted, #5c6669);
	}

	.btn-link {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--accent, #3f7a5c);
	}

	.lab-empty {
		font-size: 0.88rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.vitals-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	.vital-tile {
		padding: 11px 13px;
		border-radius: 14px;
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.vital-label {
		font-size: 0.74rem;
		font-weight: 600;
		color: var(--sheet-text-muted, #5c6669);
	}

	.vital-value {
		font-size: 0.98rem;
		font-weight: 700;
		color: var(--sheet-text, #1b2326);
	}

	.spans-table-wrap {
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		border-radius: 14px;
		background: #ffffff;
		overflow-x: auto;
	}

	.spans-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.8rem;
	}

	.spans-table th,
	.spans-table td {
		padding: 8px 10px;
		text-align: right;
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		white-space: nowrap;
	}

	.spans-table th:first-child,
	.spans-table td:first-child {
		text-align: left;
	}

	.spans-table tr:last-child td {
		border-bottom: 0;
	}

	.spans-table th {
		background: var(--sheet-surface, #eceae4);
		font-weight: 600;
		color: var(--sheet-text-muted, #5c6669);
	}

	.span-name {
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
	}

	.setting-row,
	.toggle-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 9px 0;
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		font-size: 0.9rem;
		color: var(--sheet-text, #1b2326);
	}

	.setting-info {
		font-size: 0.78rem;
		font-weight: 500;
		color: var(--sheet-text-muted, #5c6669);
		text-align: right;
	}

	.lab-segmented {
		display: inline-flex;
		align-items: center;
		padding: 3px;
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		gap: 2px;
	}

	.lab-seg-item {
		min-height: 30px;
		padding: 0 11px;
		border-radius: var(--radius-pill, 999px);
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--sheet-text-muted, #5c6669);
	}

	.lab-seg-item[aria-checked='true'] {
		background: #ffffff;
		color: var(--sheet-text, #1b2326);
		box-shadow: 0 1px 2px rgba(27, 35, 38, 0.08);
	}

	.packs-list {
		display: flex;
		flex-direction: column;
	}

	.pack-copy {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.pack-name {
		font-size: 0.89rem;
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
	}

	.pack-desc {
		font-size: 0.77rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.toggle-row input[type='checkbox'] {
		width: 18px;
		height: 18px;
		accent-color: var(--accent, #3f7a5c);
		flex-shrink: 0;
	}

	.diag-list {
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.diag-kv {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 9px 0;
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		font-size: 0.86rem;
	}

	.diag-kv-key {
		color: var(--sheet-text-muted, #5c6669);
	}

	.diag-kv-val {
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
		text-align: right;
	}

	.lab-actions,
	.lab-export {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.lab-export {
		flex-direction: row;
		padding-top: 8px;
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.lab-btn-secondary,
	.lab-btn-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		border-radius: 14px;
		font-weight: 600;
	}

	.lab-btn-secondary {
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		color: var(--sheet-text, #1b2326);
	}

	.lab-btn-primary {
		background: var(--accent, #3f7a5c);
		color: var(--accent-text, #ffffff);
	}

	.btn-compact {
		flex: 1;
		min-height: 44px;
		font-size: 0.85rem;
		padding: 0 12px;
		white-space: nowrap;
	}

	.bench-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.bench-card {
		padding: 11px 13px;
		border-radius: 14px;
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.bench-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		font-size: 0.82rem;
	}

	.bench-route {
		font-weight: 700;
		color: var(--sheet-text, #1b2326);
	}

	.bench-time {
		font-size: 0.76rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.bench-metrics {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		font-size: 0.8rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.bench-error {
		font-size: 0.78rem;
		color: var(--danger, #b42318);
		font-weight: 500;
	}
</style>
