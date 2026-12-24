<script lang="ts">
	import { estimateFoodUnits } from '#lib/core/be/calculator.ts';
	import { decimal, foodName, t } from '#lib/state/i18n.ts';
	import { formatAmount, formatCarbsPer100 } from '#lib/state/mealFormat.ts';
	import { portionDefaultsStore } from '#lib/state/portionDefaults.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { FoodItem } from '#lib/types/index.ts';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		food: FoodItem;
		badge?: string;
		/** Variant to preselect, shown instead of the food's general value */
		variantId?: string;
		/** A name typed by the user, which must not be translated */
		custom?: boolean;
		onPick: (food: FoodItem, variantId?: string) => void;
	}

	let { food, badge, variantId, custom = false, onPick }: Props = $props();

	let variant = $derived(food.variants?.find(({ id }) => id === variantId));
	let khPer100g = $derived(variant?.khPer100g ?? food.khPer100g);
	let estimate = $derived(
		estimateFoodUnits({ ...food, khPer100g }, settingsStore.unitMode, portionDefaultsStore.get(food.id))
	);
</script>

<button type="button" class="browse-row" onclick={() => onPick(food, variantId)}>
	<FoodIcon category={food.category} kind={custom ? 'food' : undefined} size={20} slot={true} />
	<span class="main">
		<span class="title">
			<span class="name">{custom ? food.nameDe : foodName(food.nameDe, food.nameEn)}</span>
			{#if variant}<span class="badge">{t(variant.label)}</span>{/if}
			{#if badge}<span class="badge">{badge}</span>{/if}
		</span>
		<span class="sub tabular">
			{formatAmount(estimate.portion.grams)} {t(estimate.unitText)} · {formatCarbsPer100(khPer100g, estimate.unitText)}
		</span>
	</span>
	<span class="units tabular">~{decimal(estimate.units)} {settingsStore.unitMode}</span>
</button>

<style>
	.browse-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		flex: 1;
		min-width: 0;
		min-height: 60px;
		padding: 10px 4px;
		text-align: left;
	}

	.browse-row:hover {
		background: rgba(27, 35, 38, 0.03);
	}

	.main {
		flex: 1 1 100px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 6px;
	}

	.name {
		min-width: 0;
		font-size: 0.94rem;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.badge {
		padding: 2px 6px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		color: var(--sheet-text-muted);
		font-size: 0.7rem;
		font-weight: 600;
	}

	.sub {
		font-size: 0.8rem;
		color: var(--sheet-text-muted);
	}

	.units {
		font-size: 0.9rem;
		font-weight: 600;
		white-space: nowrap;
	}
</style>
