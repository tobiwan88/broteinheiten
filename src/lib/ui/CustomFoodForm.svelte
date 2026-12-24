<script lang="ts">
	import { untrack } from 'svelte';
	import { calculateCarbs } from '#lib/core/be/calculator.ts';
	import {
		customFoodsStore,
		parseCarbsInput,
		parsePortionInput,
		type CustomFoodEntry,
	} from '#lib/state/customFoods.svelte.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import { amountInput, formatUnits } from '#lib/state/mealFormat.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { AmountUnit } from '#lib/types/index.ts';
	import SheetForm from './SheetForm.svelte';
	import TextField from './TextField.svelte';

	interface Props {
		/** The food to edit; without it a new one is created */
		food?: CustomFoodEntry | null;
		initialName?: string;
		onSave: (entry: CustomFoodEntry) => void;
		onCancel: () => void;
	}

	let { food = null, initialName = '', onSave, onCancel }: Props = $props();

	const UNITS: AmountUnit[] = ['g', 'ml'];
	const initial = untrack(() => ({
		name: food?.name ?? initialName,
		kh: food ? amountInput(food.khPer100g) : '',
		portion: amountInput(food?.portionGrams ?? 100),
		unit: food?.unit ?? 'g',
	}));

	let name = $state(initial.name);
	let kh = $state(initial.kh);
	let portion = $state(initial.portion);
	let unit = $state<AmountUnit>(initial.unit);
	let error = $state<{ field?: 'name' | 'kh' | 'portion'; message: string } | null>(null);

	let khPer100g = $derived(parseCarbsInput(kh, settingsStore.language));
	let portionGrams = $derived(parsePortionInput(portion, settingsStore.language));
	let preview = $derived.by(() => {
		if (khPer100g === null || portionGrams === null) return null;
		const carbs = calculateCarbs(portionGrams, khPer100g);
		return `${decimal(carbs)} ${t('g')} ${t('KH')} · ${formatUnits(carbs)}`;
	});

	function save() {
		if (!name.trim()) {
			error = { field: 'name', message: t('Bitte einen Namen eingeben.') };
		} else if (khPer100g === null) {
			error = { field: 'kh', message: t('Bitte Kohlenhydrate zwischen 0 und 100 g eingeben.') };
		} else if (portionGrams === null) {
			error = { field: 'portion', message: t('Bitte eine gültige Portion eingeben.') };
		} else {
			const input = { name, khPer100g, portionGrams, unit };
			const saved = food ? customFoodsStore.update(food.id, input) : customFoodsStore.add(input);
			if (saved) onSave(saved);
			else error = { message: t('Speichern nicht möglich.') };
		}
	}
</script>

<SheetForm
	data-testid="custom-food-form"
	{preview}
	error={error?.message}
	onSubmit={save}
	{onCancel}
	oninput={() => (error = null)}
>
	<TextField
		label={t('Name')}
		maxlength={80}
		placeholder={t('z. B. Omas Käsekuchen')}
		invalid={error?.field === 'name'}
		focusOnMount={!initial.name.trim()}
		bind:value={name}
	/>
	<fieldset>
		<legend>{t('Einheit')}</legend>
		{#each UNITS as option (option)}
			<label>
				<input type="radio" name="custom-food-unit" value={option} bind:group={unit} />
				{t(option)}
			</label>
		{/each}
	</fieldset>
	<div class="grid">
		<TextField
			label={t(unit === 'ml' ? 'KH pro 100 ml' : 'KH pro 100 g')}
			inputmode="decimal"
			placeholder="0–100"
			invalid={error?.field === 'kh'}
			focusOnMount={Boolean(initial.name.trim())}
			bind:value={kh}
		/>
		<TextField
			label={t(unit === 'ml' ? 'Portion (ml)' : 'Portion (g)')}
			inputmode="decimal"
			invalid={error?.field === 'portion'}
			bind:value={portion}
		/>
	</div>
</SheetForm>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
		gap: 10px;
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 18px;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	fieldset label {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-width: 44px;
		min-height: 44px;
		font-weight: 600;
	}

	fieldset input {
		width: 20px;
		height: 20px;
		margin: 0;
		accent-color: var(--accent);
	}
</style>
