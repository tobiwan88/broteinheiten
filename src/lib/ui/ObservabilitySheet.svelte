<script lang="ts">
	import Copy from 'lucide-svelte/icons/copy';
	import Download from 'lucide-svelte/icons/download';
	import {
		exportObservabilityJson,
		getBenchmarkHistory,
		getDeviceDiagnostics,
	} from '#lib/core/observability/diagnostics.ts';
	import { t } from '#lib/state/i18n.ts';
	import { offlineStore } from '#lib/state/offline.svelte.ts';
	import type { DeviceDiagnostics } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import BenchmarkSection from './lab/BenchmarkSection.svelte';
	import DeviceSection from './lab/DeviceSection.svelte';
	import PerformanceSection from './lab/PerformanceSection.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();

	let diag = $state.raw<DeviceDiagnostics | null>(null);
	let feedback = $state<string | null>(null);
	let feedbackTimer: ReturnType<typeof setTimeout> | undefined;

	function showFeedback(text: string) {
		feedback = text;
		clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(() => (feedback = null), 2400);
	}

	$effect(() => {
		if (!open) return;
		void offlineStore.refresh();
		void getDeviceDiagnostics().then((next) => (diag = next));
		return () => {
			clearTimeout(feedbackTimer);
			feedback = null;
		};
	});

	async function buildExportJson(): Promise<string> {
		return exportObservabilityJson(diag ?? (await getDeviceDiagnostics()), getBenchmarkHistory());
	}

	async function handleCopyJson() {
		try {
			await navigator.clipboard.writeText(await buildExportJson());
			showFeedback(t('Telemetrie-JSON kopiert.'));
		} catch {
			showFeedback(t('Kopieren nicht möglich.'));
		}
	}

	async function handleExportJson() {
		try {
			const blob = new Blob([await buildExportJson()], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = `broteinheiten-telemetrie-${new Date().toISOString().slice(0, 10)}.json`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			// iOS Safari reads the blob after click() returns
			setTimeout(() => URL.revokeObjectURL(url), 1500);
			showFeedback(t('Export gestartet.'));
		} catch {
			showFeedback(t('Export fehlgeschlagen.'));
		}
	}
</script>

<BottomSheet
	{open}
	label={t('Labor & Diagnose')}
	title={t('Labor & Diagnose')}
	closeLabel={t('Labor schließen')}
	height="min(88dvh, 780px)"
	{onClose}
>
	<div class="lab">
		<div role="status">
			{#if feedback}<p class="lab-feedback">{feedback}</p>{/if}
		</div>
		<PerformanceSection onFeedback={showFeedback} />
		<DeviceSection {diag} onFeedback={showFeedback} />
		<BenchmarkSection onFeedback={showFeedback} />
		<div class="lab-actions">
			<button type="button" class="lab-btn" onclick={handleCopyJson}>
				<Copy size={15} aria-hidden="true" />
				{t('Telemetrie-JSON kopieren')}
			</button>
			<button type="button" class="lab-btn" onclick={handleExportJson}>
				<Download size={15} aria-hidden="true" />
				{t('Exportieren')}
			</button>
		</div>
	</div>
</BottomSheet>

<style>
	.lab {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	[role='status'] {
		position: sticky;
		top: 0;
		z-index: 1;
		margin-bottom: -16px;
	}

	.lab-feedback {
		margin-bottom: 16px;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 0.85rem;
		font-weight: 600;
	}

	/* Shared with the sections in ./lab */
	.lab :global(.lab-actions) {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.lab :global(.lab-btn) {
		flex: 1 1 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		min-height: 44px;
		padding: 8px 12px;
		border-radius: 14px;
		background: var(--sheet-surface);
		font-size: 0.85rem;
		font-weight: 600;
	}
</style>
