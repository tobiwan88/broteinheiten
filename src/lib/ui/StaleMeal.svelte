<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { formatMealDate } from '#lib/state/mealFormat.ts';
	import PastEntries from './PastEntries.svelte';

	let { onFinish, onContinue }: { onFinish: () => void; onContinue: () => void } = $props();
</script>

<section aria-labelledby="stale-meal-title" data-testid="stale-meal">
	<h3 id="stale-meal-title">{t('Vorige Mahlzeit')} · {formatMealDate(mealStore.touchedAt)}</h3>
	<PastEntries entries={mealStore.entries} />
	<p>{t('Möchtest du eine neue Mahlzeit beginnen oder diese weiterführen?')}</p>
	<div class="actions">
		<button type="button" onclick={onContinue}>{t('Weiterführen')}</button>
		<button type="button" class="primary" onclick={onFinish}>{t('Neue Mahlzeit')}</button>
	</div>
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 16px;
		border-radius: 18px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
	}

	h3 {
		font-size: 1rem;
		font-weight: 700;
	}

	p {
		font-size: 0.9rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	button {
		flex: 1 1 110px;
		min-height: 48px;
		padding: 0 14px;
		border-radius: 14px;
		border: 1px solid var(--sheet-hairline);
		background: var(--sheet-bg);
		font-weight: 600;
	}

	.primary {
		background: var(--accent);
		color: var(--accent-text);
	}
</style>
