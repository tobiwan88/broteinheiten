<script lang="ts">
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { calculateUnits, formatDecimalDe } from '#lib/core/be/calculator.ts';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { MealEntry } from '#lib/types/index.ts';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();

	let unitMode = $derived(settingsStore.unitMode);
	let totalPrimary = $derived(unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe);

	$effect(() => {
		if (!open) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				onClose();
			}
		}
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	});

	function formatTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
	}

	function getEntryCategory(entry: MealEntry) {
		return entry.foodId ? FOOD_MAP[entry.foodId]?.category : undefined;
	}

	function getEntryUnit(entry: MealEntry): string {
		return entry.foodId && FOOD_MAP[entry.foodId]?.isLiquid ? 'ml' : 'g';
	}
	let entryRows = $derived(
		mealStore.entries.map((entry) => ({
			entry,
			category: getEntryCategory(entry),
			amountUnit: getEntryUnit(entry),
		}))
	);
</script>

{#if open}
	<div
		class="sheet-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div class="sheet meal-sheet" role="dialog" aria-modal="true" aria-label="Mahlzeit">
			<div class="sheet-handle meal-handle" aria-hidden="true"></div>
			<header class="sheet-header meal-header">
				<h2 class="sheet-title meal-title">Mahlzeit ({mealStore.count})</h2>
				<button type="button" class="sheet-close meal-close" aria-label="Mahlzeit schließen" onclick={onClose}>
					<X size={18} />
				</button>
			</header>

			<div class="sheet-body meal-body">
				{#if mealStore.count === 0}
					<p class="empty-state">Noch nichts hinzugefügt.</p>
				{:else}
					<section class="total-card">
						<div class="total-primary tabular">
							<span class="total-number">{formatDecimalDe(totalPrimary)}</span>
							<span class="total-unit">{unitMode}</span>
						</div>
						<div class="total-meta tabular">
							<span>{formatDecimalDe(mealStore.totalCarbs)} g KH</span>
							<span aria-hidden="true">·</span>
							<span>{formatDecimalDe(mealStore.totalBe)} BE</span>
							<span aria-hidden="true">·</span>
							<span>{formatDecimalDe(mealStore.totalKe)} KE</span>
						</div>
					</section>

					<ul class="entry-list">
						{#each entryRows as row (row.entry.id)}
							<li class="entry-row">
								{#if row.category}
									<FoodIcon category={row.category} size={20} slot={true} />
								{:else if row.entry.source === 'barcode'}
									<FoodIcon kind="barcode" size={20} slot={true} />
								{:else if row.entry.source === 'ocr'}
									<FoodIcon kind="label" size={20} slot={true} />
								{:else}
									<FoodIcon kind="food" size={20} slot={true} />
								{/if}
								<div class="entry-info">
									<div class="entry-name">
										{row.entry.name}{#if row.entry.variantLabel}<span class="entry-variant"> · {row.entry.variantLabel}</span>{/if}
									</div>
									<div class="entry-sub tabular">
										{Math.round(row.entry.grams)} {row.amountUnit} · {formatDecimalDe(row.entry.carbsGrams)} g KH{#if formatTime(row.entry.timestamp)} · {formatTime(row.entry.timestamp)}{/if}
									</div>
								</div>
								<div class="entry-right">
									<span class="entry-value tabular">{formatDecimalDe(calculateUnits(row.entry.carbsGrams, unitMode))} {unitMode}</span>
									<button
										type="button"
										class="icon-delete"
										aria-label={`${row.entry.name} entfernen`}
										onclick={() => mealStore.remove(row.entry.id)}
									>
										<Trash2 size={15} />
									</button>
								</div>
							</li>
						{/each}
					</ul>

					<div class="sheet-footer-actions">
						<button type="button" class="clear-btn" onclick={() => mealStore.clear()}>
							<Trash2 size={15} />
							<span>Leeren</span>
						</button>
						<button type="button" class="done-btn" onclick={onClose}>Fertig</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.meal-sheet {
		background: var(--sheet-bg, #f6f5f1);
		color: var(--sheet-text, #1b2326);
		border-radius: var(--radius-sheet, 28px) var(--radius-sheet, 28px) 0 0;
	}

	@media (min-width: 640px) {
		.meal-sheet {
			border-radius: var(--radius-sheet, 28px);
		}
	}

	.meal-handle {
		background: rgba(27, 35, 38, 0.16);
	}

	.meal-header {
		border-bottom-color: var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.meal-title {
		color: var(--sheet-text, #1b2326);
	}

	.meal-close {
		background: var(--sheet-surface, #eceae4);
		color: var(--sheet-text, #1b2326);
	}

	.meal-body {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.empty-state {
		padding: 36px 0;
		text-align: center;
		color: var(--sheet-text-muted, #5c6669);
		font-size: 0.94rem;
	}

	.total-card {
		padding: 18px 20px;
		border-radius: 18px;
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.total-primary {
		display: flex;
		align-items: baseline;
		gap: 6px;
		color: var(--sheet-text, #1b2326);
	}

	.total-number {
		font-size: 2.35rem;
		font-weight: 700;
		letter-spacing: -0.035em;
		line-height: 1.02;
	}

	.total-unit {
		font-size: 1.1rem;
		font-weight: 700;
		color: var(--accent, #3f7a5c);
	}

	.total-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 0.84rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.entry-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.entry-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 0;
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.entry-info {
		flex: 1;
		min-width: 0;
	}

	.entry-name {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.entry-variant {
		font-weight: 400;
		color: var(--sheet-text-muted, #5c6669);
	}

	.entry-sub {
		font-size: 0.79rem;
		color: var(--sheet-text-muted, #5c6669);
		margin-top: 2px;
	}

	.entry-right {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}

	.entry-value {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
		white-space: nowrap;
	}

	.icon-delete {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: var(--radius-slot, 10px);
		color: var(--sheet-text-muted, #5c6669);
	}

	.icon-delete:hover {
		background: rgba(180, 35, 24, 0.08);
		color: var(--danger, #b42318);
	}

	.sheet-footer-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding-top: 4px;
	}

	.clear-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 12px;
		border-radius: 12px;
		font-size: 0.86rem;
		font-weight: 500;
		color: var(--danger, #b42318);
	}

	.clear-btn:hover {
		background: rgba(180, 35, 24, 0.07);
	}

	.done-btn {
		min-height: 46px;
		padding: 0 22px;
		border-radius: 14px;
		background: var(--accent, #3f7a5c);
		color: var(--accent-text, #ffffff);
		font-size: 0.94rem;
		font-weight: 600;
	}
</style>
