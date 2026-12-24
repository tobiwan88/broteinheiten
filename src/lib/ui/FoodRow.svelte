<script lang="ts">
	import { estimateFoodUnits } from '#lib/core/be/calculator.ts';
	import { decimal, foodName, t } from '#lib/state/i18n.ts';
	import { formatCarbsPer100 } from '#lib/state/mealFormat.ts';
	import { portionDefaultsStore } from '#lib/state/portionDefaults.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { FoodItem } from '#lib/types/index.ts';
	import FoodIcon from './FoodIcon.svelte';

	let { food, onclick }: { food: FoodItem; onclick: () => void } = $props();

	let estimate = $derived(
		estimateFoodUnits(food, settingsStore.unitMode, portionDefaultsStore.get(food.id))
	);
</script>

<button type="button" class="candidate-card" {onclick}>
	<FoodIcon category={food.category} size={20} slot={true} />
	<span class="candidate-info">
		<span class="candidate-name">{foodName(food.nameDe, food.nameEn)}</span>
		<span class="candidate-meta tabular">
			{estimate.portion.grams} {t(estimate.unitText)} · {formatCarbsPer100(food.khPer100g, estimate.unitText)}
		</span>
	</span>
	<span class="candidate-be tabular">~{decimal(estimate.units)} {settingsStore.unitMode}</span>
</button>

<style>
	.candidate-card {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		width: 100%;
		min-height: 64px;
		padding: 10px 4px;
		border-bottom: 1px solid var(--sheet-hairline);
		text-align: left;
		transition: background-color 110ms ease;
	}

	.candidate-card:hover,
	.candidate-card:active {
		background: rgba(27, 35, 38, 0.03);
	}

	.candidate-info {
		/* Large text moves the estimate below instead of squeezing the name */
		flex: 1 1 7rem;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.candidate-name {
		font-size: 0.98rem;
		font-weight: 600;
		color: var(--sheet-text);
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.candidate-meta {
		font-size: 0.8rem;
		color: var(--sheet-text-muted);
	}

	.candidate-be {
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--sheet-text);
		margin-left: auto;
		white-space: nowrap;
	}

	@media (prefers-reduced-motion: reduce) {
		.candidate-card {
			transition: none;
		}
	}
</style>
