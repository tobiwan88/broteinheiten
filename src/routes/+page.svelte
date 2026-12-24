<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import { getDefaultPortion } from '#lib/core/be/calculator.ts';
	import { isEstimatedEntry } from '#lib/core/meal/entry.ts';
	import { isCustomFoodId } from '#lib/state/customFoods.svelte.ts';
	import { favoritesStore } from '#lib/state/favorites.svelte.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { entryName, formatUnits } from '#lib/state/mealFormat.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import type { FoodItem, MealEntry } from '#lib/types/index.ts';
	import BrowseSheet, { type BrowseTab } from '#lib/ui/BrowseSheet.svelte';
	import CameraView from '#lib/ui/CameraView.svelte';
	import PreferencesSheet from '#lib/ui/PreferencesSheet.svelte';
	import SavedMeals from '#lib/ui/SavedMeals.svelte';
	import MealPill from '#lib/ui/MealPill.svelte';
	import MealSheet from '#lib/ui/MealSheet.svelte';
	import ObservabilitySheet from '#lib/ui/ObservabilitySheet.svelte';
	import ResultSheet from '#lib/ui/ResultSheet.svelte';
	import SuggestionsSheet from '#lib/ui/SuggestionsSheet.svelte';

	let browseOpen = $state(false);
	let browseTab = $state<BrowseTab>('all');
	/** Reopens the search as it was left */
	let browseResume = $state(false);
	let mealOpen = $state(false);
	let preferencesOpen = $state(false);
	let labOpen = $state(false);
	let toastMessage = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	let hasActiveSheet = $derived(
		sessionStore.step !== 'capture' || browseOpen || mealOpen || labOpen || preferencesOpen
	);

	function showToast(message: string) {
		toastMessage = message;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toastMessage = null;
			toastTimer = null;
		}, 2600);
	}

	function openBrowse(tab: BrowseTab = 'all') {
		browseTab = tab;
		browseResume = false;
		browseOpen = true;
	}

	function closeSheets() {
		browseOpen = false;
		mealOpen = false;
		labOpen = false;
		preferencesOpen = false;
	}

	function handleAnalyzeFile(file: File, secondFrame?: File) {
		closeSheets();
		void sessionStore.analyzeFile(file, secondFrame);
	}

	function handleLiveBarcode(code: string, format: string) {
		closeSheets();
		void sessionStore.scanBarcode(code, format);
	}

	function handlePickFood(food: FoodItem, source: 'vision' | 'manual', confidence?: number) {
		browseOpen = false;
		sessionStore.pickFood(food, source, { confidence });
	}

	function handlePickFromSearch(food: FoodItem, variantId?: string | null) {
		browseOpen = false;
		sessionStore.pickFood(food, 'manual', { variantId, fromSearch: true });
	}

	function leaveResult() {
		if (!sessionStore.fromSearch) {
			sessionStore.reset();
			return;
		}
		sessionStore.backToSuggestions();
		browseResume = true;
		browseOpen = true;
	}

	function goBack() {
		if (sessionStore.fromSearch) leaveResult();
		else sessionStore.backToSuggestions();
	}

	function recordFavorite() {
		const subject = sessionStore.selectedSubject;
		if (!subject || subject.kind !== 'food') return;
		const food = subject.food;
		if (isCustomFoodId(food.id)) return;
		if (!food.nameDe.trim() || !Number.isFinite(food.khPer100g)) return;
		favoritesStore.record({
			id: food.id,
			name: food.nameDe,
			...(food.nameEn ? { nameEn: food.nameEn } : {}),
			category: food.category,
			carbsPer100g: food.khPer100g,
			defaultGrams: getDefaultPortion(food).grams,
			...(food.isLiquid !== undefined ? { isLiquid: food.isLiquid } : {}),
			source: food.id.startsWith('bls-')
				? 'bls'
				: food.category === 'getraenke'
					? 'drink'
					: 'food',
		});
	}

	function handleConfirmMealEntry(entry: MealEntry): boolean {
		if (!mealStore.add(entry)) return false;
		recordFavorite();
		sessionStore.reset();
		showToast(`${entryName(entry)} (${formatUnits(entry.carbsGrams, isEstimatedEntry(entry))}) ${t('hinzugefügt')}`);
		return true;
	}

	$effect(() => {
		return () => {
			if (toastTimer) clearTimeout(toastTimer);
		};
	});
</script>

<main class="optic-app">
	<CameraView
		dimmed={hasActiveSheet}
		frozenImageUrl={sessionStore.imageUrl}
		labelWanted={sessionStore.captureMode === 'label'}
		onLabelWanted={(wanted) => (wanted ? sessionStore.photographLabel() : sessionStore.reset())}
		hideSuggestions={toastMessage !== null}
		onAnalyzeFile={handleAnalyzeFile}
		onPickFood={handlePickFood}
		onLiveBarcode={handleLiveBarcode}
		onOpenDrinks={() => openBrowse('getraenke')}
		onOpenSearch={() => openBrowse('all')}
		onOpenPreferences={() => (preferencesOpen = true)}
	/>

	{#if sessionStore.step === 'suggestions'}
		<SuggestionsSheet
			onPickFood={handlePickFood}
			onOpenBrowse={openBrowse}
			onClose={() => sessionStore.reset()}
		/>
	{:else if sessionStore.step === 'confirm' && sessionStore.selectedSubject}
		<ResultSheet
			subject={sessionStore.selectedSubject}
			initialVariantId={sessionStore.selectedVariantId}
			carbsEdited={sessionStore.khEdited}
			onConfirm={handleConfirmMealEntry}
			onCancel={leaveResult}
			onOpenMeal={() => (mealOpen = true)}
			onBack={sessionStore.fromSearch || sessionStore.canGoBack ? goBack : undefined}
		/>
	{/if}

	<BrowseSheet
		open={browseOpen}
		initialTab={browseTab}
		resume={browseResume}
		onClose={() => (browseOpen = false)}
		onOpenMeal={() => {
			browseOpen = false;
			mealOpen = true;
		}}
		onPickFood={handlePickFromSearch}
	>
		{#snippet savedMeals()}
			<SavedMeals onLoad={() => {
				browseOpen = false;
				sessionStore.reset();
				mealOpen = true;
			}} />
		{/snippet}
	</BrowseSheet>

	<MealSheet
		open={mealOpen}
		onClose={() => (mealOpen = false)}
		onAddFood={() => {
			mealOpen = false;
			openBrowse('all');
		}}
	/>
	<PreferencesSheet
		open={preferencesOpen}
		onClose={() => (preferencesOpen = false)}
		onOpenLab={() => {
			preferencesOpen = false;
			labOpen = true;
		}}
	/>
	<ObservabilitySheet open={labOpen} onClose={() => (labOpen = false)} />

	<!-- One column, so the message covers neither the pill nor the buttons of the camera -->
	<div class="camera-status">
		{#if !hasActiveSheet}<MealPill onOpen={() => (mealOpen = true)} />{/if}
		<div role="status">
			{#if toastMessage && !hasActiveSheet}<p class="optic-toast">{toastMessage}</p>{/if}
		</div>
	</div>
</main>

<style>
	.optic-app {
		position: relative;
		width: 100%;
		height: 100dvh;
		overflow: hidden;
		background: #111314;
	}

	.camera-status {
		position: fixed;
		inset: calc(74px + env(safe-area-inset-top, 0px)) 14px auto;
		z-index: 30;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		pointer-events: none;
	}

	.camera-status > :global(button) {
		pointer-events: auto;
	}

	.optic-toast {
		padding: 10px 18px;
		border-radius: 22px;
		background: rgba(24, 24, 24, 0.96);
		color: #ffffff;
		font-size: 0.82rem;
		font-weight: 600;
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		border: 1px solid var(--glass-border);
		overflow-wrap: anywhere;
		text-align: center;
	}
</style>
