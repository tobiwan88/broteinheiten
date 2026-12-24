<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import type { ParsedIngredients } from '#lib/types/index.ts';

	let { ingredients }: { ingredients: ParsedIngredients } = $props();

	const MAX_ITEMS = 8;

	let groups = $derived([
		{ label: 'KH-Quellen:', items: ingredients.carbDrivers },
		{ label: 'Hinweis:', items: ingredients.lowCarbHints },
	]);
</script>

<div class="ingredients-card">
	<h3>{t('Zutatenliste erkannt')}</h3>
	{#each groups as { label, items } (label)}
		{#if items.length > 0}
			<div class="row">
				<span class="label">{t(label)}</span>
				{#each items as item, i (i)}
					<span class="pill">{t(item)}</span>
				{/each}
			</div>
		{/if}
	{/each}
	<p>
		{ingredients.items.slice(0, MAX_ITEMS).join(', ')}{ingredients.items.length > MAX_ITEMS ? '…' : ''}
	</p>
	<p class="note">{t('Aus Zutaten allein werden keine BE geschätzt.')}</p>
</div>

<style>
	.ingredients-card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		font-size: 0.84rem;
		overflow-wrap: anywhere;
	}

	h3 {
		font-size: inherit;
		font-weight: 600;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.label,
	.note {
		font-size: 0.8rem;
		color: var(--sheet-text-muted);
	}

	.pill {
		padding: 2px 9px;
		border-radius: 14px;
		background: rgba(255, 255, 255, 0.55);
		border: 1px solid var(--sheet-hairline);
		font-size: 0.8rem;
		font-weight: 500;
	}
</style>
