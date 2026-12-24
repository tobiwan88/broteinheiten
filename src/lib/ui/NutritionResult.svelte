<script lang="ts">
	import Utensils from 'lucide-svelte/icons/utensils';
	import { tick } from 'svelte';
	import type { NutritionReading } from '#lib/core/ml/nutritionReading.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import type { FoodItem, OcrNutritionResult } from '#lib/types/index.ts';
	import ActionButton from './ActionButton.svelte';
	import CarbsSource from './CarbsSource.svelte';
	import FoodRow from './FoodRow.svelte';
	import IngredientsCard from './IngredientsCard.svelte';
	import LabelEntryForm from './LabelEntryForm.svelte';
	import ScanProblemNotice from './ScanProblemNotice.svelte';

	interface Props {
		reading: NutritionReading;
		ocr?: OcrNutritionResult;
		onPickFood: (food: FoodItem, source: 'manual') => void;
		onSearch: () => void;
	}

	let { reading, ocr, onPickFood, onSearch }: Props = $props();

	let problem = $derived(sessionStore.problem);
	let photo = $derived(sessionStore.labelPhoto);
	// Already typed values stay visible when coming back from the result sheet
	let manualOpen = $state(sessionStore.khText !== '');
	let inputEl = $state<HTMLInputElement | null>(null);

	let showInput = $derived(!photo && (!problem || manualOpen));
	let unit = $derived(t(reading.isLiquid ? 'ml' : 'g'));
	let isInvalid = $derived(sessionStore.khText.trim() !== '' && sessionStore.khPer100g === null);

	const grams = (value: number | undefined) => (value === undefined ? '–' : `${decimal(value)} ${t('g')}`);

	async function enterManually() {
		manualOpen = true;
		await tick();
		inputEl?.focus();
	}
</script>

{#if photo}
	<LabelEntryForm {photo} />
{:else if problem}
	<ScanProblemNotice
		{problem}
		onRetry={() => void sessionStore.retry()}
		photoLabel={t('Etikett fotografieren')}
		onPhoto={() => sessionStore.photographLabel()}
		{onSearch}
		onEnterManually={manualOpen ? undefined : enterManually}
	/>
{:else}
	<div class="stat-grid">
		<div class="stat-tile highlight">
			<span class="stat-tile-label">{t('KH')} / 100 {unit}</span>
			<span class="stat-tile-value tabular">{grams(reading.khPer100g)}</span>
			{#if reading.khPer100g !== undefined}
				<span class="stat-tile-label"><CarbsSource url={reading.sourceUrl} edited={false} /></span>
			{/if}
		</div>
		<div class="stat-tile">
			<span class="stat-tile-label">{t('davon Zucker')}</span>
			<span class="stat-tile-value tabular">{grams(reading.sugarPer100g)}</span>
		</div>
	</div>

	{#if ocr && ocr.warnings.length > 0}
		<div class="ocr-warnings" role="note">
			{#each ocr.warnings as warning (warning)}
				<p class="ocr-warning-line">{t(warning)}</p>
			{/each}
		</div>
	{/if}
{/if}

{#if showInput}
	<div class="edit-kh-card">
		<label for="suggestions-kh-input" class="edit-kh-label">
			{t('Kohlenhydrate pro 100')} {unit} {t('prüfen / anpassen')}
		</label>
		<div class={['edit-kh-row', isInvalid && 'is-invalid']}>
			<input
				bind:this={inputEl}
				id="suggestions-kh-input"
				type="text"
				inputmode="decimal"
				autocomplete="off"
				placeholder={t('z. B. 52')}
				aria-invalid={isInvalid}
				aria-describedby={isInvalid ? 'suggestions-kh-error' : undefined}
				bind:value={sessionStore.khText}
			/>
			<span class="edit-kh-unit">{t('g')} / 100 {unit}</span>
		</div>
		{#if isInvalid}
			<p id="suggestions-kh-error" class="edit-kh-error" role="alert">
				{t('Bitte eine Zahl von 0 bis 100 eingeben.')}
			</p>
		{/if}
	</div>
{/if}

{#if showInput}
	<ActionButton
		variant="primary"
		disabled={sessionStore.khPer100g === null}
		onclick={() => sessionStore.confirmNutrition()}
	>
		{t('Portion & BE wählen')}
	</ActionButton>
{/if}

{#if ocr?.matchedFoods?.length && !ocr.ingredients?.items.length}
	<!-- Words of an ingredient list are not what is on the plate -->
	<div>
		<h3 class="section-label">{t('Im Text erkannt')}</h3>
		{#each ocr.matchedFoods as food (food.id)}
			<FoodRow {food} onclick={() => onPickFood(food, 'manual')} />
		{/each}
	</div>
{/if}

{#if ocr?.ingredients?.items.length}
	<IngredientsCard ingredients={ocr.ingredients} />
{/if}

<ActionButton variant="wide" onclick={() => void sessionStore.switchMode('food')}>
	<Utensils size={15} aria-hidden="true" />
	<span>{t('Doch loses Essen?')}</span>
</ActionButton>

<style>
	.stat-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr));
		gap: 10px;
	}

	.stat-tile {
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.stat-tile.highlight {
		background: #ffffff;
		border-color: rgba(63, 122, 92, 0.3);
	}

	.stat-tile-label {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.stat-tile-value {
		font-size: 1.4rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--sheet-text);
	}

	.stat-tile.highlight .stat-tile-value {
		color: var(--accent);
	}

	.ocr-warnings {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 9px 12px;
		border-radius: 12px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		font-size: 0.82rem;
		line-height: 1.35;
		color: var(--sheet-text-muted);
	}

	.section-label {
		font-size: 0.84rem;
		font-weight: 600;
	}

	.edit-kh-card {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.edit-kh-label {
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.edit-kh-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 14px;
		min-height: 48px;
		border-radius: 14px;
		border: 1px solid rgba(27, 35, 38, 0.5);
		background: #ffffff;
	}

	.edit-kh-row:focus-within {
		border-color: var(--accent);
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.edit-kh-row.is-invalid {
		border-color: var(--danger);
	}

	.edit-kh-row input {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		border: 0;
		background: transparent;
		/* Below 16px iOS zooms into the field */
		font-size: max(16px, 1rem);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--sheet-text);
		outline: none;
	}

	.edit-kh-unit {
		font-size: 0.84rem;
		color: var(--sheet-text-muted);
		white-space: nowrap;
	}

	.edit-kh-error {
		font-size: 0.82rem;
		color: var(--danger);
	}
</style>
