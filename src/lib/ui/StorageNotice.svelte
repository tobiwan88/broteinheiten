<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import type { StorageError } from '#lib/state/persisted.svelte.ts';

	let { error }: { error: StorageError | null } = $props();
</script>

{#if error}
	<p role="alert" data-testid="storage-notice">
		{error === 'save'
			? t('Nicht gespeichert: Der Speicher ist voll oder blockiert. Beim Schließen der App geht die Änderung verloren.')
			: t('Einige gespeicherte Daten konnten nicht gelesen werden.')}
	</p>
{/if}

<style>
	p {
		padding: 10px 12px;
		border-radius: 12px;
		background: rgba(180, 35, 24, 0.08);
		color: var(--danger);
		font-size: 0.84rem;
		font-weight: 500;
	}
</style>
