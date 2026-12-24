<script lang="ts">
	import '../app.css';
	import { customFoodsStore } from '#lib/state/customFoods.svelte.ts';
	import { favoritesStore } from '#lib/state/favorites.svelte.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { portionDefaultsStore } from '#lib/state/portionDefaults.svelte.ts';
	import { savedMealsStore } from '#lib/state/savedMeals.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';

	import type { Snippet } from 'svelte';
	import { initVitalsObserver } from '#lib/core/observability/vitals.ts';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	const syncedStores = [
		mealStore,
		favoritesStore,
		savedMealsStore,
		customFoodsStore,
		portionDefaultsStore,
	];

	$effect(() => {
		document.documentElement.lang = settingsStore.language;
	});

	$effect(() => {
		settingsStore.loadLanguage();
		initVitalsObserver();
	});
</script>

<svelte:window
	onlanguagechange={() => {
		if (settingsStore.isLanguageAuto) settingsStore.loadLanguage();
	}}
	onstorage={({ key }) => {
		for (const store of syncedStores) store.sync(key);
	}}
/>
<svelte:document
	onvisibilitychange={() => {
		if (!document.hidden) mealStore.refreshClock();
	}}
/>

{@render children()}
