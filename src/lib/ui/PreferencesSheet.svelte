<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import FlaskConical from 'lucide-svelte/icons/flask-conical';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import { onMount } from 'svelte';
	import { t } from '#lib/state/i18n.ts';
	import { install, requestInstallation, watchInstallation } from '#lib/state/install.svelte.ts';
	import { offlineStore } from '#lib/state/offline.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import BottomSheet from './BottomSheet.svelte';

	let {
		open,
		onClose,
		onOpenLab,
	}: {
		open: boolean;
		onClose: () => void;
		onOpenLab: () => void;
	} = $props();

	const languages = [
		['de', 'Deutsch'],
		['en', 'English'],
		['ru', 'Русский'],
	] as const;

	const instructions = {
		ios: 'Öffne diese Seite in Safari. Tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Aktiviere „Als Web-App öffnen“, falls angezeigt, und tippe auf „Hinzufügen“.',
		android:
			'Öffne das Chrome-Menü und wähle „Zum Startbildschirm hinzufügen“ oder „App installieren“.',
		other:
			'Wenn dein Browser die Installation unterstützt, findest du sie im Browsermenü oder in der Adressleiste.',
	};

	onMount(watchInstallation);

	$effect(() => {
		if (!open) return;
		void offlineStore.refresh();
	});

</script>

<BottomSheet
	{open}
	{onClose}
	label={t('Sprache & Installation')}
	title={t('Sprache & Installation')}
>
	<section class="pref-section">
		<div role="group" aria-label={t('Sprache')} class="languages">
			{#each languages as [code, name] (code)}
				<button
					type="button"
					class="lang-btn"
					lang={code}
					aria-pressed={settingsStore.language === code}
					onclick={() => settingsStore.setLanguage(code)}
				>
					{name}
				</button>
			{/each}
		</div>
		<div class="lang-meta">
			{#if settingsStore.isLanguageAuto}
				<span class="lang-auto-hint">{t('Automatisch')} · {t('Gerätesprache')}</span>
			{:else}
				<button
					type="button"
					class="lang-reset-btn"
					onclick={() => settingsStore.resetLanguageToAuto()}
				>
					<RotateCcw size={13} aria-hidden="true" />
					<span>{t('Auf automatisch zurücksetzen')}</span>
				</button>
			{/if}
		</div>
	</section>

	<section class="offline-card" aria-label={t('Offline-Nutzung')}>
		<div class="offline-head">
			<h3>{t('Offline-Nutzung')}</h3>
			{#if offlineStore.isReady}
				<span class="offline-status" role="status">{t('Offline bereit')}</span>
			{/if}
		</div>

		{#if !offlineStore.isReady}
			<p class="offline-desc">
				{t('Lebensmittel und Etiketten ohne Internet erkennen. Einmaliger Download von etwa 70 MB.')}
			</p>
		{/if}

		{#if offlineStore.preparing}
			<div class="offline-progress">
				{#if offlineStore.progressLabel}
					<span class="offline-progress-label tabular">{t('Wird vorbereitet …')}</span>
				{/if}
				<div
					class="offline-progress-track"
					role="progressbar"
					aria-label={t('Offline-Nutzung')}
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round(Math.min(1, Math.max(0, offlineStore.progress)) * 100)}
				>
					<div
						class="offline-progress-fill"
						style:width={`${Math.round(Math.min(1, Math.max(0, offlineStore.progress)) * 100)}%`}
					></div>
				</div>
			</div>
		{/if}

		{#if offlineStore.error && !offlineStore.preparing}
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

	{#if !install.installed}
		{#if install.prompt}
			<button type="button" class="install" onclick={requestInstallation}>
				<Download size={18} aria-hidden="true" />
				<span>{t('App installieren')}</span>
			</button>
		{:else}
			<section class="install-note">
				<h3>{t('App installieren')}</h3>
				<p>{t(instructions[install.platform])}</p>
			</section>
		{/if}
	{/if}

	<footer class="pref-footer">
		<button type="button" class="lab-link" onclick={onOpenLab}>
			<FlaskConical size={15} aria-hidden="true" />
			<span>{t('Labor öffnen')}</span>
		</button>
	</footer>
</BottomSheet>

<style>
	.pref-section {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.languages {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		background: var(--sheet-surface);
		padding: 4px;
		border-radius: 16px;
		gap: 2px;
	}

	.lang-btn {
		min-height: 44px;
		border-radius: 12px;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--sheet-text);
	}

	.lang-btn[aria-pressed='true'],
	.install,
	.offline-action {
		background: var(--accent);
		color: var(--accent-text);
	}

	.lang-meta {
		display: flex;
		justify-content: flex-end;
		min-height: 24px;
		align-items: center;
		padding: 0 4px;
	}

	.lang-auto-hint {
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
	}

	.lang-reset-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--accent);
		padding: 2px 4px;
		border-radius: 8px;
	}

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
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	h3 {
		font-size: 0.96rem;
		font-weight: 700;
		margin: 0;
		color: var(--sheet-text);
	}

	.offline-status {
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--accent);
	}

	.offline-desc,
	.install-note p {
		color: var(--sheet-text-muted);
		font-size: 0.88rem;
		line-height: 1.45;
		margin: 0;
	}

	.offline-progress {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.offline-progress-label {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.offline-progress-track {
		height: 6px;
		border-radius: 999px;
		background: var(--sheet-bg);
		border: 1px solid var(--sheet-hairline);
		overflow: hidden;
	}

	.offline-progress-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--accent);
		transition: width 160ms ease-out;
	}

	.offline-error {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.4;
		color: var(--danger);
		font-weight: 500;
	}

	.offline-action,
	.install {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 44px;
		border-radius: 12px;
		font-size: 0.9rem;
		font-weight: 600;
	}

	.offline-action.is-retry {
		background: var(--sheet-bg);
		color: var(--sheet-text);
		border: 1px solid var(--sheet-hairline);
	}

	.offline-action:disabled {
		opacity: 0.65;
		cursor: default;
	}

	.install-note {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.pref-footer {
		display: flex;
		justify-content: center;
		padding-top: 8px;
		border-top: 1px solid var(--sheet-hairline);
	}

	.lab-link {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 12px;
		border-radius: var(--radius-pill);
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.lab-link:hover {
		color: var(--sheet-text);
		background: var(--sheet-surface);
	}
</style>
