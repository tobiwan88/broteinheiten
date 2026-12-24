<script lang="ts">
	import type { Topping } from '#lib/core/catalog/toppings.ts';
	import { t } from '#lib/state/i18n.ts';

	interface Props {
		toppings: readonly Topping[];
		selectedIds: readonly string[];
		onToggle: (id: string) => void;
	}

	let { toppings, selectedIds, onToggle }: Props = $props();
</script>

<div class="toppings" role="group" aria-label={t('Belag hinzufügen')}>
	{#each toppings as topping (topping.id)}
		<button
			type="button"
			aria-pressed={selectedIds.includes(topping.id)}
			onclick={() => onToggle(topping.id)}
		>
			<span>{t(topping.label)}</span>
			<span class="topping-carbs tabular">
				{topping.carbsGrams > 0 ? '+' : ''}{topping.carbsGrams} {t('g')} {t('KH')}
			</span>
		</button>
	{/each}
</div>

<style>
	.toppings {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	button {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		column-gap: 6px;
		min-height: 44px;
		padding: 6px 14px;
		border: 1px solid var(--sheet-hairline);
		border-radius: 22px;
		background: var(--sheet-surface);
		font-size: 0.88rem;
		font-weight: 500;
		line-height: 1.25;
	}

	button[aria-pressed='true'] {
		border-color: var(--accent);
		background: #ffffff;
		color: var(--accent);
		font-weight: 600;
	}

	.topping-carbs {
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
	}
</style>
