<script lang="ts">
	import { itemCount, t } from '#lib/state/i18n.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { formatMealDate, formatMealUnits } from '#lib/state/mealFormat.ts';

	let { onOpen }: { onOpen: () => void } = $props();

	// A stale meal shows its date, never its sum: that could be mistaken for the current one.
	let label = $derived.by(() => {
		if (mealStore.count === 0) return mealStore.history.length > 0 ? t('Verlauf') : null;
		if (mealStore.stale) return `${t('Vorige Mahlzeit')} · ${formatMealDate(mealStore.touchedAt)}`;
		return `${t('Mahlzeit')} · ${formatMealUnits(mealStore.entries)} (${itemCount(mealStore.count)})`;
	});
</script>

{#if label}
	<button type="button" class="camera-meal-pill tabular" onclick={onOpen}>
		{label}{#if mealStore.persistError === 'save'}{` · ${t('nicht gespeichert')}`}{/if}
	</button>
{/if}

<style>
	.camera-meal-pill {
		position: fixed;
		top: calc(74px + env(safe-area-inset-top, 0px));
		left: 50%;
		transform: translateX(-50%);
		z-index: 30;
		width: max-content;
		max-width: calc(100% - 28px);
		min-height: 44px;
		padding: 8px 16px;
		border-radius: 22px;
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		color: #ffffff;
		font-size: 0.84rem;
		font-weight: 600;
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
	}

	.camera-meal-pill:active {
		transform: translateX(-50%) scale(0.97);
	}

	.camera-meal-pill:focus-visible {
		outline-color: #ffffff;
	}
</style>
