<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import { onMount } from 'svelte';
	import { install, requestInstallation, watchInstallation } from '#lib/state/install.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import { t } from '#lib/state/i18n.ts';
	import BottomSheet from './BottomSheet.svelte';

	let { open, onClose }: { open: boolean; onClose: () => void } = $props();
	const languages = [['de', 'Deutsch'], ['en', 'English'], ['ru', 'Русский']] as const;

	const instructions = {
		ios: 'Öffne diese Seite in Safari. Tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Aktiviere „Als Web-App öffnen“, falls angezeigt, und tippe auf „Hinzufügen“.',
		android: 'Öffne das Chrome-Menü und wähle „Zum Startbildschirm hinzufügen“ oder „App installieren“.',
		other: 'Wenn dein Browser die Installation unterstützt, findest du sie im Browsermenü oder in der Adressleiste.',
	};

	onMount(watchInstallation);
</script>

<BottomSheet {open} {onClose} label={t('Sprache & Installation')} title={t('Sprache & Installation')}>
	<div role="group" aria-label={t('Sprache')} class="languages">
		{#each languages as [code, name] (code)}
			<button type="button" lang={code} aria-pressed={settingsStore.language === code}
				onclick={() => settingsStore.setLanguage(code)}>{name}</button>
		{/each}
	</div>
	{#if !install.installed}
		{#if install.prompt}
			<button type="button" class="install" onclick={requestInstallation}>
				<Download size={18} /> {t('App installieren')}
			</button>
		{:else}
			<section>
				<h3>{t('App installieren')}</h3>
				<p>{t(instructions[install.platform])}</p>
			</section>
		{/if}
	{/if}
</BottomSheet>

<style>
	.languages {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		background: var(--sheet-surface);
		padding: 4px;
		border-radius: 16px;
	}
	button {
		min-height: 44px;
		border-radius: 12px;
		font-size: 0.9rem;
		font-weight: 600;
	}
	[aria-pressed='true'], .install {
		background: var(--accent);
		color: var(--accent-text);
	}
	.install {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}
	h3 { font-size: 1rem; margin: 6px 0; }
	p { color: var(--sheet-text-muted); font-size: 0.94rem; line-height: 1.5; margin: 0; }
</style>
