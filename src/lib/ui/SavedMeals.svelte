<script lang="ts">
	import { t, decimal, itemCount } from '#lib/state/i18n.ts';
	import DeletableRow from './DeletableRow.svelte';
	import { getSavedMealTotals, savedMealsStore } from '#lib/state/savedMeals.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		onLoad: () => void;
	}

	let { onLoad }: Props = $props();

	let unitMode = $derived(settingsStore.unitMode);

	let rows = $derived(
		savedMealsStore.templates.map((template) => {
			const totals = getSavedMealTotals(template.entries);
			return {
				template,
				totals,
				units: unitMode === 'BE' ? totals.be : totals.ke,
			};
		})
	);

	function handleLoad(id: string) {
		if (savedMealsStore.loadIntoMeal(id) > 0) {
			onLoad();
		}
	}
</script>

{#if rows.length > 0}
	<section class="saved-meals" aria-label={t('Gespeicherte Mahlzeiten')} data-testid="saved-meals">
		<p class="section-heading">{t('Gespeicherte Mahlzeiten')}</p>
		<ul class="saved-list">
			{#each rows as row (row.template.id)}
				<li class="saved-row" data-testid="saved-meal-row">
					<DeletableRow
						name={row.template.name}
						label={t('Mahlzeit löschen')}
						onDelete={() => savedMealsStore.remove(row.template.id)}
					>
						<button
							type="button"
							class="saved-load-btn"
							data-testid="saved-meal-load"
							onclick={() => handleLoad(row.template.id)}
						>
							<FoodIcon kind="food" size={20} slot={true} />
							<div class="row-main">
								<div class="row-name">{row.template.name}</div>
								<div class="row-sub tabular">
									{itemCount(row.template.entries.length)} · {decimal(row.totals.carbsGrams)} g {t('KH')}
								</div>
							</div>
							<span class="row-units tabular">{decimal(row.units)} {unitMode}</span>
						</button>
					</DeletableRow>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.saved-meals {
		margin-bottom: 10px;
	}

	.section-heading {
		padding: 4px 4px 2px;
		font-size: 0.82rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--sheet-text-muted);
	}

	.saved-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	.saved-row {
		display: flex;
		align-items: center;
		gap: 4px;
		min-height: 58px;
		border-bottom: 1px solid var(--sheet-hairline);
	}

	.saved-load-btn {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 9px 4px;
		border-radius: 12px;
		text-align: left;
		transition: background-color 100ms ease;
	}

	.saved-load-btn:hover {
		background: rgba(27, 35, 38, 0.03);
	}

	.row-main {
		flex: 1;
		min-width: 0;
	}

	.row-name {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--sheet-text);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row-sub {
		margin-top: 2px;
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
	}

	.row-units {
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--sheet-text);
		white-space: nowrap;
		flex-shrink: 0;
	}
</style>
