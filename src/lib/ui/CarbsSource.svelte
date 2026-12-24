<script lang="ts">
	import { t } from '#lib/state/i18n.ts';

	interface Props {
		/** Product page in Open Food Facts; without it the value was read off a label */
		url?: string;
		/** The user typed the value */
		edited: boolean;
	}

	let { url, edited }: Props = $props();
</script>

{#if edited}
	<span>{t('eigene Angabe')}</span>
{:else if url}
	<a href={url} target="_blank" rel="external noopener noreferrer">Open Food Facts</a>
{:else}
	<span>{t('vom Etikett')}</span>
{/if}

<style>
	a {
		/* Tap height without moving the line */
		display: inline-block;
		margin: -14px 0;
		padding: 14px 0;
		color: var(--accent-strong);
		text-underline-offset: 3px;
	}
</style>
