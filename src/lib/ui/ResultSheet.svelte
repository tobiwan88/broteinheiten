<script lang="ts">
	import { untrack } from 'svelte';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import CircleCheck from 'lucide-svelte/icons/circle-check';
	import { calculateUnits, getDefaultPortion } from '#lib/core/be/calculator.ts';
	import { isUnusuallyLarge } from '#lib/core/be/plausibility.ts';
	import {
		formatAmountInput,
		getAmountOrigin,
		getAmountScale,
		getAmountUnit,
		getDefaultAmount,
		getPortionOptions,
		parsePortionAmount,
	} from '#lib/core/be/portion.ts';
	import { needsRawLabel } from '#lib/core/catalog/everyday.ts';
	import { getToppings } from '#lib/core/catalog/toppings.ts';
	import { calculateResultCarbs, createResultEntry, getVariantOptions } from '#lib/core/meal/result.ts';
	import { isCustomFoodId } from '#lib/state/customFoods.svelte.ts';
	import { foodName, itemCount, t } from '#lib/state/i18n.ts';
	import { formatCarbsPer100, formatMealUnits, formatUnits } from '#lib/state/mealFormat.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { portionDefaultsStore, portionKey } from '#lib/state/portionDefaults.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { ConfirmationSubject, MealEntry } from '#lib/types/index.ts';
	import AmountCheck from './AmountCheck.svelte';
	import AmountControl from './AmountControl.svelte';
	import BottomSheet from './BottomSheet.svelte';
	import CarbsSource from './CarbsSource.svelte';
	import FoodIcon from './FoodIcon.svelte';
	import OwnPortion from './OwnPortion.svelte';
	import RadioOptions from './RadioOptions.svelte';
	import ResultHero from './ResultHero.svelte';
	import ToppingPicker from './ToppingPicker.svelte';

	interface Props {
		subject: ConfirmationSubject;
		/** Preselected instead of the default variant; null leaves the choice to the user */
		initialVariantId?: string | null;
		/** The carb value was typed in, not taken from the scan */
		carbsEdited?: boolean;
		/** Returns false if the entry could not be saved */
		onConfirm: (entry: MealEntry) => boolean;
		onCancel: () => void;
		onOpenMeal: () => void;
		onBack?: () => void;
	}

	let { subject, initialVariantId, carbsEdited = false, onConfirm, onCancel, onOpenMeal, onBack }: Props = $props();

	let food = $derived(subject.kind === 'food' ? subject.food : null);
	let isCustomFood = $derived(isCustomFoodId(food?.id));
	let name = $derived(subject.kind === 'food' ? subject.food.nameDe : subject.name);
	let displayTitle = $derived(isCustomFood || subject.source === 'barcode' ? name : foodName(name, food?.nameEn));

	let locale = $derived(settingsStore.language);
	let unitMode = $derived(settingsStore.unitMode);
	let unit = $derived(getAmountUnit(subject));

	// A custom food carries the user's own portion itself
	let storageKey = $derived(portionKey(subject));
	let ownAmount = $derived(
		food && isCustomFood ? getDefaultPortion(food).grams : portionDefaultsStore.get(storageKey)
	);
	let defaultAmount = $derived(getDefaultAmount(subject, ownAmount));
	let portions = $derived(getPortionOptions(subject, ownAmount));

	// Choices start over with every subject, and only then
	let amountText = $derived.by(() => {
		void subject;
		return untrack(() => (defaultAmount === null ? '' : formatAmountInput(defaultAmount, locale)));
	});
	let amount = $derived(parsePortionAmount(amountText, locale));
	let selectedPortion = $derived(portions.find(({ grams }) => grams === amount));

	let variants = $derived(food ? getVariantOptions(food) : null);
	let variantId = $derived(
		variants && (initialVariantId === undefined ? variants.defaultId : initialVariantId)
	);
	let variant = $derived(variants?.options.find(({ id }) => id === variantId));
	let needsVariant = $derived(variants !== null && variants.options.length > 0 && !variant);

	let toppings = $derived(food ? getToppings(food) : []);
	let toppingIds = $derived.by((): string[] => {
		void subject;
		return [];
	});
	let activeToppings = $derived(toppings.filter(({ id }) => toppingIds.includes(id)));

	let baseKhPer100g = $derived(subject.kind === 'food' ? subject.food.khPer100g : subject.khPer100g);
	let khPer100g = $derived(variant?.khPer100g ?? baseKhPer100g);
	let carbsGrams = $derived(calculateResultCarbs(amount ?? 0, khPer100g, activeToppings));
	let units = $derived(amount === null || needsVariant ? null : calculateUnits(carbsGrams, unitMode));
	let origin = $derived(getAmountOrigin(subject, amount, ownAmount));
	let estimated = $derived(units !== null && origin !== 'user');

	let unusual = $derived(
		amount !== null &&
			isUnusuallyLarge({ amount, carbsGrams, usualAmounts: portions.map(({ grams }) => grams) })
	);
	// Every other choice needs a new answer
	let checking = $derived.by(() => {
		void [amount, variantId, toppingIds, subject];
		return false;
	});
	let saveFailed = $derived.by(() => {
		void subject;
		return false;
	});
	let amountBlock = $state<HTMLElement | null>(null);

	function amountLabel(grams: number): string {
		return `${grams.toLocaleString(locale, { maximumFractionDigits: 1 })} ${t(unit)}`;
	}

	function setAmount(grams: number) {
		amountText = formatAmountInput(grams, locale);
	}

	function toggleTopping(id: string) {
		toppingIds = toppingIds.includes(id)
			? toppingIds.filter((item) => item !== id)
			: [...toppingIds, id];
	}

	function handleConfirm() {
		if (unusual) checking = true;
		else confirm();
	}

	function changeAmount() {
		checking = false;
		amountBlock?.querySelector<HTMLInputElement>('.amount-input')?.focus();
	}

	function confirm() {
		if (amount === null || needsVariant) return;
		checking = false;
		saveFailed = !onConfirm(
			createResultEntry({
				subject,
				amount,
				variant,
				toppings: activeToppings,
				portion: selectedPortion,
			})
		);
	}
</script>

<BottomSheet
	variant="docked"
	label={t('Schritt 3: Ergebnis bestätigen')}
	maxHeight="min(92dvh, 42rem)"
	onClose={onCancel}
>
	{#snippet header()}
		<div class="title-row">
			{#if onBack}
				<button type="button" class="back-btn" aria-label={t('Zurück')} onclick={onBack}>
					<ArrowLeft size={18} />
				</button>
			{/if}
			<span class="title-icon" aria-hidden="true">
				{#if food}
					<FoodIcon category={food.category} size={18} />
				{:else}
					<FoodIcon kind={subject.source === 'barcode' ? 'barcode' : 'label'} size={18} />
				{/if}
			</span>
			<div class="title-text">
				<h2 class="food-title">{displayTitle}</h2>
				<p class="kh-meta tabular">
					{#if !needsVariant}{formatCarbsPer100(khPer100g, unit)}{/if}
					{#if subject.kind === 'nutrition'}· <CarbsSource url={subject.sourceUrl} edited={carbsEdited} />{/if}
					{#if food && needsRawLabel(food)}<span>· {t('Roh / trocken')}</span>{/if}
				</p>
			</div>
		</div>
	{/snippet}

	<ResultHero
		{units}
		{unitMode}
		{carbsGrams}
		toppingCarbsGrams={activeToppings.reduce((sum, topping) => sum + topping.carbsGrams, 0)}
		amountLabel={amountLabel(amount ?? 0)}
		{origin}
		{estimated}
		{needsVariant}
		variantNote={variant?.note}
	/>

	{#if variants && variants.options.length > 0}
		<div class="control-block">
			<h3 class={['block-label', !needsVariant && 'block-label-settled']}>
				{t(food?.variantPromptDe ?? 'Variante')}
			</h3>
			<RadioOptions
				label={t('Variante wählen')}
				options={variants.options.map(({ id, label }) => ({ id, label: t(label) }))}
				selectedId={variantId ?? null}
				onSelect={(id) => (variantId = id)}
			/>
		</div>
	{/if}

	<div class="control-block" bind:this={amountBlock}>
		<RadioOptions
			label={t('Portionsgröße')}
			layout="segments"
			options={portions.map(({ label, grams }) => ({
				id: String(grams),
				label: label ? t(label) : amountLabel(grams),
				detail: label ? amountLabel(grams) : undefined,
			}))}
			selectedId={selectedPortion ? String(selectedPortion.grams) : null}
			onSelect={(id) => setAmount(Number(id))}
		/>
		<AmountControl
			text={amountText}
			{amount}
			{unit}
			scale={getAmountScale(portions, unit)}
			onText={(text) => (amountText = text)}
			onAmount={setAmount}
		/>
		{#if storageKey && amount !== null}
			{#key storageKey}
				<OwnPortion {storageKey} {amount} {defaultAmount} />
			{/key}
		{/if}
	</div>

	{#if toppings.length > 0}
		<div class="control-block">
			<h3 class="block-label">{t('Belag / dazu')}</h3>
			<ToppingPicker {toppings} selectedIds={toppingIds} onToggle={toggleTopping} />
		</div>
	{/if}

	{#snippet footer()}
		{#if saveFailed}<p class="save-error" role="alert">{t('Speichern nicht möglich.')}</p>{/if}
		{#if checking && amount !== null}
			<AmountCheck
				amount="{amountLabel(amount)} · {formatUnits(carbsGrams, estimated)}"
				onChange={changeAmount}
				onKeep={confirm}
			/>
		{:else}
			<button
				type="button"
				class="confirm-cta tabular"
				disabled={units === null}
				onclick={handleConfirm}
			>
				<CircleCheck size={19} />
				<span>{t('Bestätigen')}{#if units !== null}{` · ${formatUnits(carbsGrams, estimated)}`}{/if}</span>
			</button>
		{/if}
		<div class="footer-links">
			{#if mealStore.count > 0 && !mealStore.stale}
				<button type="button" class="footer-link tabular" onclick={onOpenMeal}>
					{t('Mahlzeit')}: {formatMealUnits(mealStore.entries)} ({itemCount(mealStore.count)})
				</button>
			{/if}
			<button type="button" class="footer-link cancel-link" onclick={onCancel}>
				{t('Abbrechen')}
			</button>
		</div>
	{/snippet}
</BottomSheet>

<style>
	.title-row {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.back-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 44px;
		height: 44px;
		margin-left: -12px;
		border-radius: var(--radius-pill);
		color: var(--sheet-text-muted);
	}

	.back-btn:hover {
		background: var(--sheet-surface);
		color: var(--sheet-text);
	}

	.title-icon {
		display: inline-flex;
		flex-shrink: 0;
		color: var(--sheet-text-muted);
	}

	.title-text {
		min-width: 0;
	}

	.food-title {
		font-size: 1.06rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}

	.kh-meta {
		font-size: 0.8rem;
		color: var(--sheet-text-muted);
	}

	.control-block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}


	.block-label {
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.confirm-cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		width: 100%;
		min-height: 54px;
		padding: 8px 16px;
		border-radius: 16px;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
	}

	.footer-links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 16px;
	}

	.footer-link {
		min-height: 44px;
		font-size: 0.86rem;
		font-weight: 500;
		text-align: left;
		color: var(--sheet-text-muted);
	}

	.cancel-link {
		margin-left: auto;
		font-weight: 600;
		color: var(--sheet-text);
	}

	.save-error {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--danger);
	}

	/* Small phones: the amount stays visible above the footer */
	@media (max-height: 640px) {
		.control-block {
			gap: 6px;
		}

		.block-label-settled {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}

		.confirm-cta {
			min-height: 48px;
		}
	}
</style>
