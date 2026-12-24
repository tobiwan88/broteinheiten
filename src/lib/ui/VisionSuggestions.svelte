<script lang="ts">
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ScanText from 'lucide-svelte/icons/scan-text';
	import Search from 'lucide-svelte/icons/search';
	import { FOOD_CATEGORY_LABELS, FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { t } from '#lib/state/i18n.ts';
	import type { FoodCategory, FoodItem, VisionCandidate } from '#lib/types/index.ts';
	import ActionButton from './ActionButton.svelte';
	import FoodRow from './FoodRow.svelte';

	interface Props {
		candidates: VisionCandidate[];
		/** False when the photo probably shows no food */
		likely: boolean;
		onPickFood: (food: FoodItem, source: 'vision', confidence: number) => void;
		onOpenBrowse: (category: FoodCategory | 'all') => void;
		onScanLabel: () => void;
	}

	let { candidates, likely, onPickFood, onOpenBrowse, onScanLabel }: Props = $props();

	let showUnlikely = $state(false);
	let showMore = $state(false);

	let rows = $derived(
		candidates.slice(0, 5).flatMap(({ foodId, confidence }) => {
			const food = FOOD_MAP[foodId];
			return food ? [{ food, confidence }] : [];
		})
	);
	let topCategory = $derived(rows[0]?.food.category);
</script>

{#if !likely && !showUnlikely}
	<div class="nonfood-box">
		<p class="nonfood-text">
			{t('Kein Lebensmittel klar erkannt. Halte das Essen näher in die Mitte oder wähle es über die Suche.')}
		</p>
		<ActionButton variant="primary" onclick={() => onOpenBrowse('all')}>
			<Search size={17} aria-hidden="true" />
			<span>{t('Suche öffnen')}</span>
		</ActionButton>
		{#if rows.length > 0}
			<button type="button" class="text-link underlined" onclick={() => (showUnlikely = true)}>
				{t('Trotzdem Vorschläge zeigen')}
			</button>
		{/if}
	</div>
{:else}
	<div class="candidate-list">
		{#each rows.slice(0, showMore ? 5 : 3) as { food, confidence } (food.id)}
			<FoodRow {food} onclick={() => onPickFood(food, 'vision', confidence)} />
		{/each}
	</div>

	{#if rows.length > 3}
		<button
			type="button"
			class="text-link"
			aria-expanded={showMore}
			onclick={() => (showMore = !showMore)}
		>
			<span>{showMore ? t('Weniger anzeigen') : t('2 weitere anzeigen')}</span>
			<span class={['chevron', showMore && 'open']}><ChevronDown size={15} aria-hidden="true" /></span>
		</button>
	{/if}

	<div class="chips">
		{#if topCategory}
			<ActionButton onclick={() => onOpenBrowse(topCategory)}>
				{t('Mehr aus')} {t(FOOD_CATEGORY_LABELS[topCategory])}
			</ActionButton>
		{/if}
		<ActionButton onclick={() => onOpenBrowse('all')}>
			<Search size={14} aria-hidden="true" />
			<span>{t('Suche öffnen')}</span>
		</ActionButton>
		<ActionButton onclick={onScanLabel}>
			<ScanText size={14} aria-hidden="true" />
			<span>{t('Doch ein Etikett?')}</span>
		</ActionButton>
	</div>
{/if}

<style>
	.nonfood-box {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		padding: 6px 2px 2px;
	}

	.nonfood-text {
		font-size: 0.92rem;
		line-height: 1.48;
		color: var(--sheet-text-muted);
		text-align: center;
	}

	.candidate-list {
		border-top: 1px solid var(--sheet-hairline);
	}

	.text-link {
		align-self: center;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 44px;
		padding: 4px 12px;
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.underlined {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.chevron {
		display: inline-flex;
		transition: transform 150ms ease;
	}

	.chevron.open {
		transform: rotate(180deg);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	@media (prefers-reduced-motion: reduce) {
		.chevron {
			transition: none;
		}
	}
</style>
