<script lang="ts">
	import { untrack } from 'svelte';
	import { parseAmount } from '#lib/core/be/amount.ts';
	import { isUnusuallyLarge } from '#lib/core/be/plausibility.ts';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { isEstimatedEntry, withAmount } from '#lib/core/meal/entry.ts';
	import { getEntryChoices, withChoices } from '#lib/core/meal/result.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import { MAX_ENTRY_NAME_LENGTH, mealStore } from '#lib/state/meal.svelte.ts';
	import { amountInput, entryName, formatEntryAmount, formatUnits } from '#lib/state/mealFormat.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { StoredMealEntry } from '#lib/types/index.ts';
	import RadioOptions from './RadioOptions.svelte';
	import SheetForm from './SheetForm.svelte';
	import TextField from './TextField.svelte';
	import ToppingPicker from './ToppingPicker.svelte';

	let { entry, onClose }: { entry: StoredMealEntry; onClose: () => void } = $props();

	const initial = untrack(() => ({ name: entryName(entry), amount: amountInput(entry.grams) }));

	let name = $state(initial.name);
	let amount = $state(initial.amount);
	let error = $state<{ field: 'name' | 'amount'; message: string } | null>(null);

	const choices = untrack(() => getEntryChoices(entry));
	let variantId = $state(choices?.chosen.variantId);
	let toppingIds = $state.raw(choices?.chosen.toppingIds ?? []);
	let choicesChanged = $derived(
		variantId !== choices?.chosen.variantId || toppingIds !== choices?.chosen.toppingIds
	);

	let grams = $derived(parseAmount(amount, { locale: settingsStore.language }));
	let resized = $derived(
		amount === initial.amount ? entry : grams === null ? null : withAmount(entry, grams)
	);
	let changed = $derived(
		resized && choices && choicesChanged ? withChoices(resized, { variantId, toppingIds }) : resized
	);

	let unusual = $derived(
		changed !== null &&
			changed.carbsGrams > entry.carbsGrams &&
			isUnusuallyLarge({
				amount: changed.grams,
				carbsGrams: changed.carbsGrams,
				usualAmounts: [
					entry.grams,
					...((entry.foodId ? FOOD_MAP[entry.foodId]?.portions : undefined) ?? []).map(({ grams }) => grams),
				],
			})
	);

	function toggleTopping(id: string) {
		toppingIds = toppingIds.includes(id)
			? toppingIds.filter((item) => item !== id)
			: [...toppingIds, id];
	}

	function save() {
		if (!name.trim()) {
			error = { field: 'name', message: t('Bitte einen Namen eingeben.') };
		} else if (!changed) {
			error = { field: 'amount', message: t('Bitte eine gültige Menge eingeben.') };
		} else {
			// Only what was edited: rewriting a translated name or a rounded amount would alter the entry.
			mealStore.updateEntry(entry.id, {
				...(resized === entry ? {} : { grams: changed.grams }),
				...(choices && choicesChanged ? { choices: { variantId, toppingIds } } : {}),
				...(name.trim() === initial.name ? {} : { name }),
			});
			onClose();
		}
	}
</script>

<SheetForm
	data-testid="meal-entry-form"
	aria-label={`${t('Bearbeiten')} · ${initial.name}`}
	preview={changed && `${isEstimatedEntry(changed) ? '~' : ''}${decimal(changed.carbsGrams)} ${t('g')} ${t('KH')} · ${formatUnits(changed.carbsGrams, isEstimatedEntry(changed))}`}
	unusual={unusual && changed ? `${formatEntryAmount(changed)} · ${formatUnits(changed.carbsGrams)}` : null}
	error={error?.message}
	onSubmit={save}
	onCancel={onClose}
	oninput={() => (error = null)}
>
	<TextField
		label={entry.source === 'carbs' ? t('Kohlenhydrate (g)') : `${t('Menge')} (${t(entry.unit)})`}
		inputmode="decimal"
		invalid={error?.field === 'amount'}
		focusOnMount
		bind:value={amount}
	/>
	{#if choices && choices.variants.length > 0}
		<RadioOptions
			label={t('Variante wählen')}
			options={choices.variants.map(({ id, label }) => ({ id, label: t(label) }))}
			selectedId={variantId ?? null}
			onSelect={(id) => (variantId = id)}
		/>
	{/if}
	{#if choices && choices.toppings.length > 0}
		<ToppingPicker toppings={choices.toppings} selectedIds={toppingIds} onToggle={toggleTopping} />
	{/if}
	<TextField
		label={t('Name')}
		maxlength={MAX_ENTRY_NAME_LENGTH}
		invalid={error?.field === 'name'}
		bind:value={name}
	/>
</SheetForm>
