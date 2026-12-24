<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import { onMount } from 'svelte';
	import { FOOD_PACKS } from '#lib/core/catalog/foods.ts';
	import { t } from '#lib/state/i18n.ts';
	import { install, requestInstallation, watchInstallation } from '#lib/state/install.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import { version } from '../../../package.json';
	import BottomSheet from './BottomSheet.svelte';
	import OfflineSetup from './OfflineSetup.svelte';
	import ToggleRow from './ToggleRow.svelte';

	let {
		open,
		onClose,
		onOpenLab,
	}: {
		open: boolean;
		onClose: () => void;
		onOpenLab: () => void;
	} = $props();

	const LAB_ACTIVATIONS = 5;
	const optionalPacks = FOOD_PACKS.filter((pack) => !pack.required);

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

	let versionActivations = 0;

	onMount(watchInstallation);

	$effect(() => {
		if (open) versionActivations = 0;
	});

	// Hidden lab entry. A real button, so Enter and Space count like taps.
	function handleVersionClick() {
		versionActivations += 1;
		if (versionActivations === LAB_ACTIVATIONS) onOpenLab();
	}
</script>

<BottomSheet {open} {onClose} label={t('Einstellungen')} title={t('Einstellungen')}>
	<section class="pref-section">
		<h3>{t('Sprache')}</h3>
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
	</section>

	<section class="pref-section">
		<h3>{t('Erkennung')}</h3>
		<div>
			{#each optionalPacks as pack (pack.id)}
				<ToggleRow
					label={t(pack.nameDe)}
					description={t(pack.descriptionDe)}
					checked={settingsStore.enabledPacks.includes(pack.id)}
					onChange={() => settingsStore.togglePack(pack.id)}
				/>
			{/each}
			<ToggleRow
				label={t('Kyrillische Etiketten (RU)')}
				description={t('Liest auch russische Nährwerttabellen.')}
				checked={settingsStore.ocrRussian}
				onChange={(checked) => settingsStore.setOcrRussian(checked)}
			/>
		</div>
	</section>

	<OfflineSetup />

	{#if !install.installed}
		{#if install.prompt}
			<button type="button" class="install" onclick={requestInstallation}>
				<Download size={18} aria-hidden="true" />
				<span>{t('App installieren')}</span>
			</button>
		{:else}
			<section class="pref-section">
				<h3>{t('App installieren')}</h3>
				<p>{t(instructions[install.platform])}</p>
			</section>
		{/if}
	{/if}

	<section class="pref-section">
		<h3>{t('Wichtiger Hinweis')}</h3>
		<p>
			{t('Alle Werte sind Richtwerte und können abweichen. Die App ersetzt keine medizinische Beratung und berechnet keine Insulindosis.')}
		</p>
	</section>

	<button type="button" class="version tabular" onclick={handleVersionClick}>
		{t('Version')} {version}
	</button>
</BottomSheet>

<style>
	.pref-section {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	h3 {
		font-size: 0.96rem;
		font-weight: 700;
	}

	p {
		font-size: 0.88rem;
		color: var(--sheet-text-muted);
	}

	.languages {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 5.5rem), 1fr));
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
	}

	.lang-btn[aria-pressed='true'],
	.install {
		background: var(--accent);
		color: var(--accent-text);
	}

	.lang-auto-hint,
	.lang-reset-btn {
		display: inline-flex;
		align-items: center;
		align-self: flex-end;
		gap: 5px;
		min-height: 44px;
		padding: 0 4px;
		font-size: 0.78rem;
	}

	.lang-auto-hint {
		color: var(--sheet-text-muted);
	}

	.lang-reset-btn {
		font-weight: 600;
		color: var(--accent-strong);
	}

	.install {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 44px;
		padding: 8px 12px;
		border-radius: 12px;
		font-size: 0.9rem;
		font-weight: 600;
	}

	.version {
		align-self: center;
		min-height: 44px;
		padding: 0 16px;
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
		cursor: default;
	}
</style>
