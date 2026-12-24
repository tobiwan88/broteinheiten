<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import { portionDefaultsStore } from '#lib/state/portionDefaults.svelte.ts';

	interface Props {
		storageKey: string;
		amount: number;
		/** The preselected amount, own or standard: there is nothing to remember then */
		defaultAmount: number | null;
	}

	let { storageKey, amount, defaultAmount }: Props = $props();

	let failed = $state(false);
	let isOwn = $derived(portionDefaultsStore.get(storageKey) === amount);
</script>

{#if isOwn || amount !== defaultAmount}
	<div class="own-portion">
		{#if isOwn}
			<span role="status">{t('Als deine Portion gemerkt.')}</span>
			<button type="button" onclick={() => (failed = !portionDefaultsStore.reset(storageKey))}>
				{t('Zurücksetzen')}
			</button>
		{:else}
			<button type="button" onclick={() => (failed = !portionDefaultsStore.set(storageKey, amount))}>
				{t('Als meine Portion merken')}
			</button>
		{/if}
		{#if failed}<span class="own-portion-error" role="alert">{t('Speichern nicht möglich.')}</span>{/if}
	</div>
{/if}

<style>
	.own-portion {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		column-gap: 12px;
		font-size: 0.84rem;
		color: var(--sheet-text-muted);
	}

	button {
		min-height: 44px;
		padding: 0 8px;
		font-weight: 600;
		color: var(--accent);
	}

	.own-portion-error {
		color: var(--danger);
	}
</style>
