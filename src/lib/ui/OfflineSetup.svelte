<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import { offlineStore } from '#lib/state/offline.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';

	let percent = $derived(Math.round(Math.min(1, Math.max(0, offlineStore.progress)) * 100));

	$effect(() => {
		void offlineStore.refresh();
	});
</script>

<section class="offline-card" aria-label={t('Offline-Nutzung')}>
	<div class="offline-head">
		<h3>{t('Offline-Nutzung')}</h3>
		{#if offlineStore.isReady}
			<span class="offline-status" role="status">{t('Offline bereit')}</span>
		{/if}
	</div>

	{#if !offlineStore.isReady}
		<p>
			{settingsStore.ocrEngine === 'paddle'
				? t('Lebensmittel und Etiketten ohne Internet erkennen. Einmaliger Download von etwa 87 MB.')
				: t('Lebensmittel und Etiketten ohne Internet erkennen. Einmaliger Download von etwa 70 MB.')}
		</p>
	{/if}

	{#if offlineStore.preparing}
		<span class="offline-progress-label">{t('Wird vorbereitet …')}</span>
		<div
			class="offline-progress-track"
			role="progressbar"
			aria-label={t('Offline-Nutzung')}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
		>
			<div class="offline-progress-fill" style:width={`${percent}%`}></div>
		</div>
	{:else if offlineStore.error}
		<p class="offline-error" role="alert">{t('Offline-Vorbereitung fehlgeschlagen.')}</p>
	{/if}

	{#if !offlineStore.isReady || offlineStore.preparing}
		<button
			type="button"
			class={['offline-action', offlineStore.error && 'is-retry']}
			disabled={offlineStore.preparing}
			onclick={() => void offlineStore.prepare()}
		>
			{offlineStore.preparing
				? t('Lädt …')
				: offlineStore.error
					? t('Erneut versuchen')
					: t('Offline bereitmachen')}
		</button>
	{/if}
</section>

<style>
	.offline-card {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
		border-radius: 16px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
	}

	.offline-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	h3 {
		font-size: 0.96rem;
		font-weight: 700;
	}

	p {
		font-size: 0.88rem;
		color: var(--sheet-text-muted);
	}

	.offline-status {
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--accent-strong);
	}

	.offline-progress-label {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.offline-progress-track {
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--sheet-bg);
		border: 1px solid var(--sheet-hairline);
		overflow: hidden;
	}

	.offline-progress-fill {
		height: 100%;
		background: var(--accent);
		transition: width 160ms ease-out;
	}

	.offline-error {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--danger);
	}

	.offline-action {
		min-height: 44px;
		padding: 8px 12px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 0.9rem;
		font-weight: 600;
	}

	.offline-action.is-retry {
		background: var(--sheet-bg);
		color: var(--sheet-text);
		border: 1px solid var(--sheet-hairline);
	}
</style>
