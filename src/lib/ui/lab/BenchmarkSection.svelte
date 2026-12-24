<script lang="ts">
	import { clearBenchmarkHistory, getBenchmarkHistory } from '#lib/core/observability/diagnostics.ts';
	import { t } from '#lib/state/i18n.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import LabSection from './LabSection.svelte';

	let { onFeedback }: { onFeedback: (text: string) => void } = $props();

	const VISIBLE_RUNS = 10;

	let runs = $state.raw(getBenchmarkHistory());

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

	function handleClear() {
		clearBenchmarkHistory();
		runs = [];
		onFeedback(t('Benchmark-Historie geleert.'));
	}
</script>

<LabSection
	title={`${t('Benchmark-Historie')} (${runs.length})`}
	actionLabel={runs.length > 0 ? t('Verlauf leeren') : undefined}
	onAction={handleClear}
>
	{#each runs.slice(0, VISIBLE_RUNS) as run (run.id)}
		<article class="bench-card tabular">
			<div class="bench-row bench-top">
				<strong>{run.route.toUpperCase()} · {run.backend}</strong>
				<time datetime={run.timestamp}>{formatTimestamp(run.timestamp)}</time>
			</div>
			<div class="bench-row">
				<span>{t('Gesamt')}: {Math.round(run.totalMs)} ms</span>
				<span>{t('Inferenz')}: {Math.round(run.inferenceMs)} ms</span>
				<span>Prep: {Math.round(run.preprocessMs)} ms</span>
			</div>
			{#if run.error}
				<div class="bench-error">{t('Fehler')}: {run.error}</div>
			{/if}
		</article>
	{:else}
		<p>{t('Noch keine Benchmarks gespeichert.')}</p>
	{/each}
</LabSection>

<style>
	p {
		font-size: 0.88rem;
		color: var(--sheet-text-muted);
	}

	.bench-card {
		padding: 11px 13px;
		border-radius: 14px;
		background: var(--sheet-surface);
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 0.8rem;
	}

	.bench-row {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 10px;
		color: var(--sheet-text-muted);
	}

	.bench-top {
		justify-content: space-between;
	}

	strong {
		color: var(--sheet-text);
	}

	.bench-error {
		color: var(--danger);
	}
</style>
