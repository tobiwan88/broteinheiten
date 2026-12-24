<script lang="ts">
	import { parseAmount } from '#lib/core/be/amount.ts';
	import { isUnusuallyLarge } from '#lib/core/be/plausibility.ts';
	import { MAX_DIRECT_CARBS } from '#lib/core/meal/entry.ts';
	import { t } from '#lib/state/i18n.ts';
	import { MAX_ENTRY_NAME_LENGTH, mealStore } from '#lib/state/meal.svelte.ts';
	import { formatAmount, formatUnits } from '#lib/state/mealFormat.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import SheetForm from './SheetForm.svelte';
	import TextField from './TextField.svelte';

	let { onAdded, onCancel }: { onAdded: () => void; onCancel: () => void } = $props();

	let carbs = $state('');
	let name = $state('');
	let invalid = $state(false);
	let grams = $derived(
		parseAmount(carbs, { locale: settingsStore.language, min: 0.1, max: MAX_DIRECT_CARBS })
	);

	function add() {
		if (grams !== null && mealStore.addCarbs(grams, name.trim() || undefined)) onAdded();
		else invalid = true;
	}
</script>

<SheetForm
	data-testid="carbs-form"
	aria-label={t('KH direkt eingeben')}
	preview={grams === null ? null : formatUnits(grams)}
	unusual={grams !== null && isUnusuallyLarge({ amount: grams, carbsGrams: grams })
		? `${formatAmount(grams)} ${t('g')} ${t('KH')} · ${formatUnits(grams)}`
		: null}
	error={invalid ? t('Bitte eine gültige Menge eingeben.') : null}
	submitLabel={t('Hinzufügen')}
	onSubmit={add}
	{onCancel}
	oninput={() => (invalid = false)}
>
	<TextField
		label={t('Kohlenhydrate (g)')}
		inputmode="decimal"
		{invalid}
		focusOnMount
		bind:value={carbs}
	/>
	<TextField label={t('Name (optional)')} maxlength={MAX_ENTRY_NAME_LENGTH} bind:value={name} />
</SheetForm>
