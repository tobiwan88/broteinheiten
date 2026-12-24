<script lang="ts">
	import { formatBytes } from '#lib/core/catalog/meta.ts';
	import { clearModelCache } from '#lib/core/ml/cache.ts';
	import { releaseMlResources } from '#lib/core/ml/pipeline.ts';
	import { t } from '#lib/state/i18n.ts';
	import { offlineStore } from '#lib/state/offline.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { DeviceDiagnostics } from '#lib/types/index.ts';
	import ToggleRow from '../ToggleRow.svelte';
	import LabSection from './LabSection.svelte';

	interface Props {
		diag: DeviceDiagnostics | null;
		onFeedback: (text: string) => void;
	}

	let { diag, onFeedback }: Props = $props();

	const BACKEND_LABELS = { opfs: 'OPFS', 'cache-api': 'Cache API' } as const;

	let rows = $derived<[label: string, value: string][]>([
		[
			t('Offline-Status'),
			([
				['Katalog & Daten', offlineStore.readiness.catalog],
				['Basis-WASM', offlineStore.readiness.wasm],
				['OCR-Dateien', offlineStore.readiness.ocr],
				['Vision-Modell', offlineStore.readiness.model],
				...(offlineStore.readiness.paddle === undefined
					? []
					: [['PP-OCR-Dateien', offlineStore.readiness.paddle] as const]),
			] as const)
				.map(([label, ready]) => `${t(label)}: ${t(ready ? 'Bereit' : 'Fehlt')}`)
				.join(' · '),
		],
		[t('Modell-Cache'), cacheLabel()],
		[
			t('Plattform'),
			diag
				? `${diag.isIos ? `iOS ${diag.iosVersion ?? ''}`.trim() : diag.platform || 'Web'} · ${diag.isSafari ? 'Safari' : 'Browser'}`
				: t('Lade…'),
		],
		[
			'WebGPU / SAB',
			diag
				? `${t(diag.hasWebGpu ? 'Ja' : 'Nein')} / ${t(diag.hasSharedArrayBuffer ? 'Ja' : 'Nein')}`
				: t('Lade…'),
		],
		[
			t('Speicher-Quote'),
			diag
				? `${formatBytes(diag.storageUsageBytes)} / ${formatBytes(diag.storageQuotaBytes)}`
				: t('Lade…'),
		],
	]);

	function cacheLabel(): string {
		const status = offlineStore.cacheStatus;
		if (!status) return t('Lade…');
		const backend = status.backend === 'none' ? t('Keiner') : BACKEND_LABELS[status.backend];
		return `${backend} · ${status.cachedModels.length} ${t('Datei(en)')} · ${formatBytes(status.totalBytes)}`;
	}

	async function handleClearCache() {
		await clearModelCache();
		await offlineStore.refresh();
		onFeedback(t('Modell-Cache geleert.'));
	}

	async function handleReleaseMemory() {
		await releaseMlResources();
		onFeedback(t('ML-Worker beendet & RAM freigegeben.'));
	}
</script>

<LabSection title={t('Gerät, Cache & Speicher')}>
	<dl>
		{#each rows as [label, value] (label)}
			<div class="diag-kv">
				<dt>{label}</dt>
				<dd class="diag-kv-val tabular">{value}</dd>
			</div>
		{/each}
	</dl>
	{#if offlineStore.error}
		<p role="alert">{offlineStore.error}</p>
	{/if}
	<ToggleRow
		label={t('WebGPU (experimentell)')}
		checked={settingsStore.backend === 'webgpu'}
		onChange={(checked) => settingsStore.setBackend(checked ? 'webgpu' : 'wasm')}
	/>
	<div class="lab-actions">
		<button type="button" class="lab-btn" onclick={handleClearCache}>{t('Cache leeren')}</button>
		<button type="button" class="lab-btn" onclick={handleReleaseMemory}>{t('RAM freigeben')}</button>
	</div>
</LabSection>

<style>
	dl {
		margin: 0;
	}

	.diag-kv {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 2px 12px;
		padding: 9px 0;
		border-bottom: 1px solid var(--sheet-hairline);
		font-size: 0.86rem;
	}

	dt {
		color: var(--sheet-text-muted);
	}

	dd {
		margin: 0;
		font-weight: 600;
	}

	p {
		font-size: 0.8rem;
		color: var(--danger);
	}
</style>
