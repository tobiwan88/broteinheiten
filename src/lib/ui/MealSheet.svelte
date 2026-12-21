<script lang="ts">
	import { t, decimal } from '#lib/state/i18n.ts';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import { calculateUnits } from '#lib/core/be/calculator.ts';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { MealEntry } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();

	let unitMode = $derived(settingsStore.unitMode);
	let totalPrimary = $derived(unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe);

	function formatTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		return date.toLocaleTimeString(settingsStore.language, { hour: '2-digit', minute: '2-digit' });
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
			name: entry.source === 'barcode' ? entry.name : t(entry.name),
			category: getEntryCategory(entry),
			amountUnit: getEntryUnit(entry),
		}))
	);
</script>

<BottomSheet
	{open}
	variant="modal"
	label={t('Mahlzeit')}
	title={`${t('Mahlzeit')} (${mealStore.count})`}
	closeLabel={t('Mahlzeit schließen')}
	{onClose}
>
	{#if mealStore.count === 0}
		<p class="empty-state">{t('Noch nichts hinzugefügt.')}</p>
	{:else}
		<section class="total-card">
			<div class="total-primary tabular">
				<span class="total-number">{decimal(totalPrimary)}</span>
				<span class="total-unit">{unitMode}</span>
			</div>
			<div class="total-meta tabular">
				<span>{decimal(mealStore.totalCarbs)} g {t('KH')}</span>
				<span aria-hidden="true">·</span>
				<span>{decimal(mealStore.totalBe)} BE</span>
				<span aria-hidden="true">·</span>
				<span>{decimal(mealStore.totalKe)} KE</span>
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
							{row.name}{#if row.entry.variantLabel}<span class="entry-variant"> · {row.entry.variantLabel.split(' · ').map(t).join(' · ')}</span>{/if}
						</div>
						<div class="entry-sub tabular">
							{Math.round(row.entry.grams)} {row.amountUnit} · {decimal(row.entry.carbsGrams)} g {t('KH')}{#if formatTime(row.entry.timestamp)} · {formatTime(row.entry.timestamp)}{/if}
						</div>
					</div>
					<div class="entry-right">
						<span class="entry-value tabular">{decimal(calculateUnits(row.entry.carbsGrams, unitMode))} {unitMode}</span>
						<button
							type="button"
							class="icon-delete"
							aria-label={settingsStore.language === 'de' ? `${row.name} entfernen` : `${t('Entfernen')} ${row.name}`}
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
				<span>{t('Leeren')}</span>
			</button>
			<button type="button" class="done-btn" onclick={onClose}>{t('Fertig')}</button>
		</div>
	{/if}
</BottomSheet>

<style>
	.empty-state {
		padding: 36px 0;
		text-align: center;
		color: var(--sheet-text-muted);
		font-size: 0.94rem;
	}

	.total-card {
		padding: 18px 20px;
		border-radius: 18px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.total-primary {
		display: flex;
		align-items: baseline;
		gap: 6px;
		color: var(--sheet-text);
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
		color: var(--accent);
	}

	.total-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 0.84rem;
		color: var(--sheet-text-muted);
	}

	.entry-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--sheet-hairline);
	}

	.entry-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 0;
		border-bottom: 1px solid var(--sheet-hairline);
	}

	.entry-info {
		flex: 1;
		min-width: 0;
	}

	.entry-name {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--sheet-text);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.entry-variant {
		font-weight: 400;
		color: var(--sheet-text-muted);
	}

	.entry-sub {
		font-size: 0.79rem;
		color: var(--sheet-text-muted);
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
		color: var(--sheet-text);
		white-space: nowrap;
	}

	.icon-delete {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: var(--radius-slot);
		color: var(--sheet-text-muted);
	}

	.icon-delete:hover {
		background: rgba(180, 35, 24, 0.08);
		color: var(--danger);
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
		color: var(--danger);
	}

	.clear-btn:hover {
		background: rgba(180, 35, 24, 0.07);
	}

	.done-btn {
		min-height: 46px;
		padding: 0 22px;
		border-radius: 14px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 0.94rem;
		font-weight: 600;
	}
</style>
