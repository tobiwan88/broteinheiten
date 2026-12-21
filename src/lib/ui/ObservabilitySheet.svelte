<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import Copy from 'lucide-svelte/icons/copy';
	import Download from 'lucide-svelte/icons/download';
	import { loadBlsCatalog } from '#lib/core/catalog/bls.ts';
	import { FOOD_PACKS } from '#lib/core/catalog/foods.ts';
	import { formatBytes } from '#lib/core/catalog/meta.ts';
	import {
		clearModelCache,
		fetchModelWithCache,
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
	import BottomSheet from './BottomSheet.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();

	const VISION_MODEL_KEY = 'mobileclip2-s0-vision-fp32.onnx';
	const VISION_MODEL_URL =
		'https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx/resolve/main/vision_model.onnx';

	let diag = $state<DeviceDiagnostics | null>(null);
	let cache = $state<CacheStatus | null>(null);
	let vitals = $state<WebVitalsSnapshot | null>(null);
	let spanSummary = $state<SpanSummaryEntry[]>([]);
	let runs = $state<BenchmarkRun[]>([]);
	let feedback = $state<string | null>(null);
	let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
	let loadSeq = 0;

	let preparingOffline = $state(false);
	let offlineProgressText = $state<string | null>(null);
	let offlineProgressRatio = $state<number>(0);
	let offlineReady = $derived(
		Boolean(cache?.cachedModels.some((entry) => entry.name === VISION_MODEL_KEY && entry.bytes > 0))
	);

	function showFeedback(text: string) {
		feedback = text;
		if (feedbackTimer) clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(() => {
			feedback = null;
			feedbackTimer = null;
		}, 2400);
	}

	async function refreshAll() {
		const seq = ++loadSeq;
		vitals = getVitalsSnapshot();
		spanSummary = getSpanSummary();
		runs = getBenchmarkHistory();
		const [nextDiag, nextCache] = await Promise.all([
			getDeviceDiagnostics(),
			getModelCacheStatus(),
		]);
		if (seq !== loadSeq || !open) return;
		diag = nextDiag;
		cache = nextCache;
	}

	$effect(() => {
		if (!open) return;
		void refreshAll();
		return () => {
			loadSeq += 1;
			preparingOffline = false;
			offlineProgressText = null;
			offlineProgressRatio = 0;
			if (feedbackTimer) {
				clearTimeout(feedbackTimer);
				feedbackTimer = null;
			}
		};
	});

	function formatCacheLabel(status: CacheStatus | null): string {
		if (!status) return t('Lade…');
		const backend =
			status.backend === 'opfs'
				? 'OPFS'
				: status.backend === 'cache-api'
					? 'Cache API'
					: t('Keiner');
		return `${backend} · ${status.cachedModels.length} ${t('Datei(en)')} · ${formatBytes(status.totalBytes)}`;
	}

	function formatMs(value: number | undefined): string {
		if (value === undefined || !Number.isFinite(value)) return '–';
		return `${Math.round(value)} ms`;
	}

	function formatTimestamp(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return date.toLocaleString(settingsStore.language, {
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
		showFeedback(t('Spans geleert.'));
	}

	async function handleClearCache() {
		const seq = loadSeq;
		await clearModelCache();
		const nextCache = await getModelCacheStatus();
		if (seq !== loadSeq || !open) return;
		cache = nextCache;
		showFeedback(t('Modell-Cache geleert.'));
	}

	async function handleReleaseMemory() {
		await releaseMlResources();
		showFeedback(t('ML-Worker beendet & RAM freigegeben.'));
	}

	async function handlePrepareOffline() {
		if (preparingOffline) return;
		const seq = loadSeq;
		preparingOffline = true;
		offlineProgressRatio = 0.05;
		offlineProgressText = t('Speicher sichern …');

		try {
			try {
				await navigator.storage?.persist?.();
			} catch {
				// Persistence API unsupported or declined
			}
			if (seq !== loadSeq || !open) return;

			offlineProgressRatio = 0.15;
			offlineProgressText = t('BLS-Katalog laden …');
			await loadBlsCatalog();
			if (seq !== loadSeq || !open) return;

			offlineProgressRatio = 0.25;
			offlineProgressText = t('Vision-Modell laden …');
			await fetchModelWithCache(VISION_MODEL_KEY, VISION_MODEL_URL, (loaded, total) => {
				if (seq !== loadSeq || !open) return;
				if (total && total > 0) {
					offlineProgressRatio = 0.25 + 0.75 * Math.min(1, loaded / total);
					offlineProgressText = `${t('Vision-Modell')} (${formatBytes(loaded)} / ${formatBytes(total)})`;
				} else {
					offlineProgressText = `${t('Vision-Modell')} (${formatBytes(loaded)})`;
				}
			});
			if (seq !== loadSeq || !open) return;

			const nextCache = await getModelCacheStatus();
			if (seq !== loadSeq || !open) return;
			cache = nextCache;
			offlineProgressRatio = 1;
			offlineProgressText = null;
			showFeedback(t('Offline bereit.'));
		} catch (err) {
			if (seq !== loadSeq || !open) return;
			offlineProgressText = null;
			offlineProgressRatio = 0;
			showFeedback(
				err instanceof Error ? err.message : t('Offline-Vorbereitung fehlgeschlagen.')
			);
		} finally {
			if (seq === loadSeq && open) {
				preparingOffline = false;
			}
		}
	}

	function handleClearBenchmarks() {
		clearBenchmarkHistory();
		runs = [];
		showFeedback(t('Benchmark-Historie geleert.'));
	}

	async function buildExportJson(): Promise<string> {
		const activeDiag = diag ?? (await getDeviceDiagnostics());
		return exportObservabilityJson(activeDiag, getBenchmarkHistory());
	}

	async function handleCopyJson() {
		try {
			const json = await buildExportJson();
			await navigator.clipboard.writeText(json);
			showFeedback(t('Telemetrie-JSON kopiert.'));
		} catch {
			showFeedback(t('Kopieren nicht möglich.'));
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
			showFeedback(t('Export gestartet.'));
		} catch {
			showFeedback(t('Export fehlgeschlagen.'));
		}
	}
</script>

<BottomSheet
	{open}
	variant="modal"
	label={t('Labor & Diagnose')}
	title={t('Labor & Diagnose')}
	closeLabel={t('Labor schließen')}
	height="min(88dvh, 780px)"
	{onClose}
>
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
				<button type="button" class="btn-link" onclick={handleClearSpans}>{t('Spans leeren')}</button>
			{/if}
		</div>
		{#if spanSummary.length === 0}
			<p class="lab-empty">{t('Noch keine Spans aufgezeichnet.')}</p>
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
		<h3 class="section-heading">{t('A/B-Einstellungen')}</h3>
		<div class="setting-row">
			<span>{t('Vision-Modell')}</span>
			<span class="setting-info tabular">MobileCLIP2-S0 FP32 · 43,4 MB · ~130 ms {t('Warm-Inferenz')}</span>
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
			<span>{t('Kyrillische Etiketten (RU)')}</span>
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
						<span class="pack-name">{t(pack.nameDe)}</span>
						<span class="pack-desc">{t(pack.descriptionDe)}</span>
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
		<h3 class="section-heading">{t('Gerät, Cache & Speicher')}</h3>
		<div class="diag-list">
			<div class="diag-kv">
				<span class="diag-kv-key">{t('Offline-Status')}</span>
				<span class={['diag-kv-val', offlineReady && 'status-ready']}>
					{preparingOffline
						? t('Wird vorbereitet …')
						: offlineReady
							? t('Offline bereit')
							: t('Noch nicht geladen')}
				</span>
			</div>
			<div class="diag-kv">
				<span class="diag-kv-key">{t('Modell-Cache')}</span>
				<span class="diag-kv-val tabular">{formatCacheLabel(cache)}</span>
			</div>
			<div class="diag-kv">
				<span class="diag-kv-key">{t('Plattform')}</span>
				<span class="diag-kv-val">
					{diag ? `${diag.isIos ? `iOS ${diag.iosVersion ?? ''}`.trim() : diag.platform || 'Web'} · ${diag.isSafari ? 'Safari' : 'Browser'}` : t('Lade…')}
				</span>
			</div>
			<div class="diag-kv">
				<span class="diag-kv-key">WebGPU / SAB</span>
				<span class="diag-kv-val">
					{diag ? `${diag.hasWebGpu ? t('Ja') : t('Nein')} / ${diag.hasSharedArrayBuffer ? t('Ja') : t('Nein')}` : t('Lade…')}
				</span>
			</div>
			<div class="diag-kv">
				<span class="diag-kv-key">{t('Speicher-Quote')}</span>
				<span class="diag-kv-val tabular">
					{diag ? `${formatBytes(diag.storageUsageBytes)} / ${formatBytes(diag.storageQuotaBytes)}` : t('Lade…')}
				</span>
			</div>
		</div>
		{#if preparingOffline && offlineProgressText}
			<div class="offline-progress" role="status">
				<span class="offline-progress-label tabular">{offlineProgressText}</span>
				<div class="offline-progress-track">
					<div
						class="offline-progress-fill"
						style:width={`${Math.round(Math.min(1, Math.max(0, offlineProgressRatio)) * 100)}%`}
					></div>
				</div>
			</div>
		{/if}
		<div class="lab-actions">
			<button
				type="button"
				class="lab-btn-primary btn-compact"
				disabled={preparingOffline}
				onclick={handlePrepareOffline}
			>
				{preparingOffline
					? t('Lädt …')
					: offlineReady
						? t('Offline bereit')
						: t('Offline bereitmachen')}
			</button>
		</div>
		<div class="lab-actions">
			<button type="button" class="lab-btn-secondary btn-compact" onclick={handleClearCache}>
				{t('Cache leeren')}
			</button>
			<button type="button" class="lab-btn-secondary btn-compact" onclick={handleReleaseMemory}>
				{t('RAM freigeben')}
			</button>
		</div>
	</section>

	<!-- Benchmark-Historie -->
	<section class="lab-section">
		<div class="section-row">
			<h3 class="section-heading">{t('Benchmark-Historie')} ({runs.length})</h3>
			{#if runs.length > 0}
				<button type="button" class="btn-link" onclick={handleClearBenchmarks}>
					{t('Verlauf leeren')}
				</button>
			{/if}
		</div>
		{#if runs.length === 0}
			<p class="lab-empty">{t('Noch keine Benchmarks gespeichert.')}</p>
		{:else}
			<div class="bench-list">
				{#each runs.slice(0, 10) as run (run.id)}
					<article class="bench-card">
						<div class="bench-top">
							<span class="bench-route">{run.route.toUpperCase()} · {run.backend}{run.modelVariant ? ` (${run.modelVariant})` : ''}</span>
							<span class="bench-time tabular">{formatTimestamp(run.timestamp)}</span>
						</div>
						<div class="bench-metrics tabular">
							<span>{t('Gesamt')}: {Math.round(run.totalMs)} ms</span>
							<span>{t('Inferenz')}: {Math.round(run.inferenceMs)} ms</span>
							<span>Prep: {Math.round(run.preprocessMs)} ms</span>
						</div>
						{#if run.error}
							<div class="bench-error">{t('Fehler')}: {run.error}</div>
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
			<span>{t('Telemetrie-JSON kopieren')}</span>
		</button>
		<button type="button" class="lab-btn-primary btn-compact" onclick={handleExportJson}>
			<Download size={15} />
			<span>{t('Exportieren')}</span>
		</button>
	</section>
</BottomSheet>

<style>
	.lab-feedback {
		padding: 10px 12px;
		border-radius: 12px;
		background: #ffffff;
		border: 1px solid rgba(63, 122, 92, 0.28);
		color: var(--accent);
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
		color: var(--sheet-text-muted);
	}

	.btn-link {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--accent);
	}

	.lab-empty {
		font-size: 0.88rem;
		color: var(--sheet-text-muted);
	}

	.vitals-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	.vital-tile {
		padding: 11px 13px;
		border-radius: 14px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.vital-label {
		font-size: 0.74rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.vital-value {
		font-size: 0.98rem;
		font-weight: 700;
		color: var(--sheet-text);
	}

	.spans-table-wrap {
		border: 1px solid var(--sheet-hairline);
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
		border-bottom: 1px solid var(--sheet-hairline);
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
		background: var(--sheet-surface);
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.span-name {
		font-weight: 600;
		color: var(--sheet-text);
	}

	.setting-row,
	.toggle-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 9px 0;
		border-bottom: 1px solid var(--sheet-hairline);
		font-size: 0.9rem;
		color: var(--sheet-text);
	}

	.setting-info {
		font-size: 0.78rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
		text-align: right;
	}

	.lab-segmented {
		display: inline-flex;
		align-items: center;
		padding: 3px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		gap: 2px;
	}

	.lab-seg-item {
		min-height: 30px;
		padding: 0 11px;
		border-radius: var(--radius-pill);
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.lab-seg-item[aria-checked='true'] {
		background: #ffffff;
		color: var(--sheet-text);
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
		color: var(--sheet-text);
	}

	.pack-desc {
		font-size: 0.77rem;
		color: var(--sheet-text-muted);
	}

	.toggle-row input[type='checkbox'] {
		width: 18px;
		height: 18px;
		accent-color: var(--accent);
		flex-shrink: 0;
	}

	.diag-list {
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--sheet-hairline);
	}

	.diag-kv {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 9px 0;
		border-bottom: 1px solid var(--sheet-hairline);
		font-size: 0.86rem;
	}

	.diag-kv-key {
		color: var(--sheet-text-muted);
	}

	.diag-kv-val {
		font-weight: 600;
		color: var(--sheet-text);
		text-align: right;
	}

	.status-ready {
		color: var(--accent);
	}

	.offline-progress {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.offline-progress-label {
		font-size: 0.79rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.offline-progress-track {
		height: 6px;
		border-radius: 999px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		overflow: hidden;
	}

	.offline-progress-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--accent);
		transition: width 160ms ease-out;
	}

	.lab-btn-primary:disabled {
		opacity: 0.65;
		cursor: default;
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
		border-top: 1px solid var(--sheet-hairline);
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
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text);
	}

	.lab-btn-primary {
		background: var(--accent);
		color: var(--accent-text);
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
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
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
		color: var(--sheet-text);
	}

	.bench-time {
		font-size: 0.76rem;
		color: var(--sheet-text-muted);
	}

	.bench-metrics {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		font-size: 0.8rem;
		color: var(--sheet-text-muted);
	}

	.bench-error {
		font-size: 0.78rem;
		color: var(--danger);
		font-weight: 500;
	}
</style>
