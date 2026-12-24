<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { MAX_SAVED_MEAL_NAME_LENGTH, savedMealsStore } from '#lib/state/savedMeals.svelte.ts';
	import SheetForm from './SheetForm.svelte';
	import TextField from './TextField.svelte';

	let { onSaved, onCancel }: { onSaved: () => void; onCancel: () => void } = $props();

	let name = $state('');
	let error = $state<string | null>(null);

	function save() {
		if (!name.trim()) error = t('Bitte einen Namen eingeben.');
		else if (savedMealsStore.save(name, mealStore.entries)) onSaved();
		else error = t('Speichern nicht möglich.');
	}
</script>

<SheetForm
	data-testid="saved-meal-save-form"
	{error}
	onSubmit={save}
	{onCancel}
	oninput={() => (error = null)}
>
	<TextField
		label={t('Name der Mahlzeit')}
		placeholder={t('z. B. Frühstück')}
		maxlength={MAX_SAVED_MEAL_NAME_LENGTH}
		invalid={error !== null && !name.trim()}
		focusOnMount
		bind:value={name}
	/>
</SheetForm>
