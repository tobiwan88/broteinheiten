<script lang="ts">
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import { t } from '#lib/state/i18n.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { formatMealDate, formatMealUnits } from '#lib/state/mealFormat.ts';
	import PastEntries from './PastEntries.svelte';

	let { onReuse, onRemove }: { onReuse: (id: string) => void; onRemove: (id: string) => void } =
		$props();

	const PAGE = 30;
	let limit = $state(PAGE);
</script>

{#if mealStore.history.length === 0}
	<p class="empty">{t('Noch keine abgeschlossenen Mahlzeiten.')}</p>
{:else}
	<ul data-testid="meal-history">
		{#each mealStore.history.slice(0, limit) as meal (meal.id)}
			<li>
				<details>
					<summary>
						<span class="date">{formatMealDate(meal.date)}</span>
						<span class="units tabular">{formatMealUnits(meal.entries)}</span>
						<ChevronDown size={16} aria-hidden="true" />
					</summary>
					<PastEntries entries={meal.entries} />
					<div class="actions">
						<button type="button" onclick={() => onReuse(meal.id)}>{t('Erneut hinzufügen')}</button>
						<button type="button" class="danger" onclick={() => onRemove(meal.id)}>
							{t('Löschen')}
						</button>
					</div>
				</details>
			</li>
		{/each}
	</ul>
	{#if mealStore.history.length > limit}
		<button type="button" onclick={() => (limit += PAGE)}>{t('Mehr anzeigen')}</button>
	{/if}
{/if}

<style>
	.empty {
		padding: 36px 0;
		text-align: center;
		color: var(--sheet-text-muted);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		border-bottom: 1px solid var(--sheet-hairline);
	}

	summary {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 52px;
		cursor: pointer;
		list-style: none;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	summary:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
		border-radius: 8px;
	}

	summary :global(svg) {
		flex-shrink: 0;
		color: var(--sheet-text-muted);
	}

	details[open] summary :global(svg) {
		transform: rotate(180deg);
	}

	.date {
		flex: 1;
		min-width: 0;
		font-size: 0.92rem;
	}

	.units {
		font-weight: 600;
		white-space: nowrap;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 8px;
		padding-bottom: 6px;
	}

	button {
		min-height: 44px;
		padding: 0 4px;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--accent-strong);
	}

	.danger {
		color: var(--danger);
	}
</style>
