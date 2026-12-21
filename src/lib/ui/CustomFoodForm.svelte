<script lang="ts">
	import { calculateCarbs, calculateUnits } from '#lib/core/be/calculator.ts';
	import {
		customFoodsStore,
		parseCarbsInput,
		parsePortionInput,
		type CustomFoodEntry,
	} from '#lib/state/customFoods.svelte.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';

	interface Props {
		initialName?: string;
		onSave: (entry: CustomFoodEntry) => void;
		onCancel: () => void;
	}

	let { initialName = '', onSave, onCancel }: Props = $props();

	const getInitialName = () => initialName;

	let nameInput = $state(getInitialName());
	let khInput = $state('');
	let portionInput = $state('100');
	let errorMessage = $state<string | null>(null);

	let nameEl = $state<HTMLInputElement | null>(null);
	let khEl = $state<HTMLInputElement | null>(null);

	let unitMode = $derived(settingsStore.unitMode);
	let parsedKh = $derived(parseCarbsInput(khInput));
	let parsedPortion = $derived(parsePortionInput(portionInput));

	let preview = $derived.by(() => {
		if (parsedKh === null || parsedPortion === null) return null;
		const carbsGrams = calculateCarbs(parsedPortion, parsedKh);
		const units = calculateUnits(carbsGrams, unitMode);
		return { carbsGrams, units };
	});

	$effect(() => {
		if (getInitialName().trim()) {
			khEl?.focus();
		} else {
			nameEl?.focus();
		}
	});

	function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		const trimmedName = nameInput.trim();
		if (!trimmedName) {
			errorMessage = t('Bitte einen Namen eingeben.');
			nameEl?.focus();
			return;
		}
		if (parsedKh === null) {
			errorMessage = t('Bitte Kohlenhydrate zwischen 0 und 100 g eingeben.');
			khEl?.focus();
			return;
		}
		if (parsedPortion === null) {
			errorMessage = t('Bitte eine gültige Portion in Gramm eingeben.');
			return;
		}

		const created = customFoodsStore.add({
			name: trimmedName,
			khPer100g: parsedKh,
			portionGrams: parsedPortion,
		});
		if (!created) {
			errorMessage = t('Speichern nicht möglich.');
			return;
		}
		errorMessage = null;
		onSave(created);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			onCancel();
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
	class="custom-food-form"
	data-testid="custom-food-form"
	onsubmit={handleSubmit}
	onkeydown={handleKeydown}
	novalidate
>
	<label class="field">
		<span class="field-label">{t('Name')}</span>
		<input
			bind:this={nameEl}
			id="custom-food-name"
			data-testid="custom-food-name-input"
			type="text"
			maxlength="80"
			autocomplete="off"
			placeholder={t('z. B. Omas Käsekuchen')}
			bind:value={nameInput}
			oninput={() => {
				if (errorMessage) errorMessage = null;
			}}
		/>
	</label>

	<div class="field-grid">
		<label class="field">
			<span class="field-label">{t('KH pro 100 g')}</span>
			<input
				bind:this={khEl}
				id="custom-food-kh"
				data-testid="custom-food-kh-input"
				type="text"
				inputmode="decimal"
				autocomplete="off"
				placeholder="0–100"
				bind:value={khInput}
				oninput={() => {
					if (errorMessage) errorMessage = null;
				}}
			/>
		</label>

		<label class="field">
			<span class="field-label">{t('Portion (g)')}</span>
			<input
				id="custom-food-portion"
				data-testid="custom-food-portion-input"
				type="text"
				inputmode="decimal"
				autocomplete="off"
				placeholder="100"
				bind:value={portionInput}
				oninput={() => {
					if (errorMessage) errorMessage = null;
				}}
			/>
		</label>
	</div>

	{#if preview}
		<span class="form-preview tabular">
			{decimal(preview.carbsGrams)} g {t('KH')} · {decimal(preview.units)} {unitMode}
		</span>
	{/if}
	{#if errorMessage}
		<p class="form-error" role="alert" data-testid="custom-food-error">{errorMessage}</p>
	{/if}

	<div class="form-actions">
		<button
			type="button"
			class="btn-cancel"
			data-testid="custom-food-cancel-btn"
			onclick={onCancel}
		>
			{t('Abbrechen')}
		</button>
		<button type="submit" class="btn-save" data-testid="custom-food-save-btn">
			{t('Speichern')}
		</button>
	</div>
</form>

<style>
	.custom-food-form {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
		border-radius: 16px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
	}

	.form-preview {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--accent);
		white-space: nowrap;
	}

	.field-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.field-label {
		font-size: 0.76rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.field input {
		width: 100%;
		min-height: 42px;
		padding: 0 12px;
		border-radius: 12px;
		border: 1px solid var(--sheet-hairline);
		background: #ffffff;
		font-size: 16px;
		color: var(--sheet-text);
		outline: none;
	}

	.field input:focus {
		border-color: var(--accent);
	}

	.field input::placeholder {
		color: var(--sheet-text-muted);
		opacity: 0.75;
	}

	.form-error {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--danger);
	}

	.form-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 2px;
	}

	.btn-cancel {
		min-height: 38px;
		padding: 0 14px;
		border-radius: 12px;
		font-size: 0.86rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.btn-cancel:hover {
		background: rgba(27, 35, 38, 0.06);
		color: var(--sheet-text);
	}

	.btn-save {
		min-height: 38px;
		padding: 0 18px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 0.86rem;
		font-weight: 600;
	}
</style>
