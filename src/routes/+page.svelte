<script lang="ts">
	import { t, decimal, itemCount } from '#lib/state/i18n.ts';
	import { getDefaultPortion } from '#lib/core/be/calculator.ts';
	import { recordBenchmark } from '#lib/core/observability/diagnostics.ts';
	import { customFoodsStore } from '#lib/state/customFoods.svelte.ts';
	import { savedMealsStore } from '#lib/state/savedMeals.svelte.ts';
	import { favoritesStore } from '#lib/state/favorites.svelte.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { ConfirmationSubject, FoodItem, MealEntry } from '#lib/types/index.ts';
	import BrowseSheet, { type BrowseTab } from '#lib/ui/BrowseSheet.svelte';
	import CameraView from '#lib/ui/CameraView.svelte';
	import PreferencesSheet from '#lib/ui/PreferencesSheet.svelte';
	import SavedMeals from '#lib/ui/SavedMeals.svelte';
	import MealSheet from '#lib/ui/MealSheet.svelte';
	import ObservabilitySheet from '#lib/ui/ObservabilitySheet.svelte';
	import ResultSheet from '#lib/ui/ResultSheet.svelte';
	import SuggestionsSheet from '#lib/ui/SuggestionsSheet.svelte';

	let browseOpen = $state(false);
	let browseTab = $state<BrowseTab>('all');
	let mealOpen = $state(false);
	let preferencesOpen = $state(false);
	let labOpen = $state(false);
	let toastMessage = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let liveBarcodeSeq = 0;

	let hasActiveSheet = $derived(
		sessionStore.step !== 'capture' || browseOpen || mealOpen || labOpen || preferencesOpen
	);
	let mealTotal = $derived(
		settingsStore.unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe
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
		browseOpen = true;
	}

	function handleAnalyzeFile(file: File) {
		liveBarcodeSeq += 1;
		browseOpen = false;
		mealOpen = false;
		labOpen = false;
		void sessionStore.analyzeFile(file);
	}

	async function handleLiveBarcode(code: string, format: string) {
		const seq = ++liveBarcodeSeq;
		const startedAt = performance.now();
		browseOpen = false;
		mealOpen = false;
		labOpen = false;
		sessionStore.selectedSubject = null;
		sessionStore.error = null;
		sessionStore.result = null;
		sessionStore.analyzing = true;
		sessionStore.progress = { stage: 'barcode', message: 'Suche Produktdaten…' };
		sessionStore.step = 'suggestions';

		try {
			const { lookupBarcode } = await import('#lib/core/ml/barcode.ts');
			const barcode = await lookupBarcode(code, format);
			if (
				seq !== liveBarcodeSeq ||
				sessionStore.step !== 'suggestions' ||
				!sessionStore.analyzing
			) {
				return;
			}
			const hasKh = barcode.khPer100g !== undefined;
			const reason = hasKh
				? `Barcode erkannt (${barcode.barcode}) – Daten aus Open Food Facts.`
				: barcode.error
					? barcode.error
					: `Barcode erkannt (${barcode.barcode}) – keine Nährwertdaten gefunden.`;
			const benchmark = {
				id: `live-barcode-${Date.now()}`,
				timestamp: new Date().toISOString(),
				route: 'barcode' as const,
				requestedMode: settingsStore.analysisMode,
				backend: settingsStore.backend,
				preprocessMs: 0,
				inferenceMs: barcode.lookupMs,
				totalMs: Math.round(performance.now() - startedAt),
				imageWidth: 0,
				imageHeight: 0,
				notes: `Live-Barcode ${barcode.barcode} (${barcode.source})`,
			};
			recordBenchmark(benchmark);
			sessionStore.result = {
				route: 'barcode',
				barcode,
				precheck: {
					recommendedRoute: 'barcode',
					labelScore: 1,
					isGrayZone: false,
					reason,
					signals: {
						edgeDensity: 0,
						meanSaturation: 0,
						projectionPeriodicity: 0,
						blobUniformity: 0,
					},
					barcodeDetected: barcode.barcode,
					elapsedMs: barcode.lookupMs,
				},
				benchmark,
			};
		} catch (err) {
			if (
				seq !== liveBarcodeSeq ||
				sessionStore.step !== 'suggestions' ||
				!sessionStore.analyzing
			) {
				return;
			}
			sessionStore.error =
				err instanceof Error ? err.message : 'Barcode konnte nicht abgefragt werden.';
		} finally {
			if (seq === liveBarcodeSeq) {
				sessionStore.analyzing = false;
			}
		}
	}

	function handlePickFood(food: FoodItem, source: 'vision' | 'manual', confidence?: number) {
		liveBarcodeSeq += 1;
		browseOpen = false;
		sessionStore.pickFood(food, source, confidence);
	}

	function handlePickFromBrowse(food: FoodItem) {
		browseOpen = false;
		sessionStore.pickFood(food, 'manual');
	}

	function handleConfirmNutrition(subject: ConfirmationSubject) {
		if (subject.kind === 'nutrition') {
			sessionStore.pickOcrOrBarcode(subject);
		}
	}

	function recordFavorite() {
		const subject = sessionStore.selectedSubject;
		if (!subject || subject.kind !== 'food') return;
		const food = subject.food;
		if (food.id.startsWith('custom-')) return;
		if (!food.nameDe.trim() || !Number.isFinite(food.khPer100g)) return;
		favoritesStore.record({
			id: food.id,
			name: food.nameDe,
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

	function handleConfirmMealEntry(entry: MealEntry) {
		recordFavorite();
		mealStore.add(entry);
		const unitMode = settingsStore.unitMode;
		const val = unitMode === 'BE' ? entry.be : entry.ke;
		sessionStore.reset();
		const name = entry.source === 'barcode' || entry.foodId?.startsWith('custom-')
			? entry.name
			: t(entry.name);
		showToast(`${name} (+${decimal(val)} ${unitMode}) ${t('hinzugefügt')}`);
	}

	function handleAddMore() {
		sessionStore.reset();
	}

	$effect(() => {
		return () => {
			if (toastTimer) clearTimeout(toastTimer);
		};
	});
</script>

<svelte:window onstorage={({ key }) => {
	customFoodsStore.sync(key);
	savedMealsStore.sync(key);
}} />

<main class="optic-app">
	<CameraView
		dimmed={hasActiveSheet}
		frozenImageUrl={sessionStore.imageUrl}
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
			onConfirmNutrition={handleConfirmNutrition}
			onOpenBrowse={openBrowse}
			onClose={() => {
				liveBarcodeSeq += 1;
				sessionStore.reset();
			}}
		/>
	{:else if sessionStore.step === 'confirm' && sessionStore.selectedSubject}
		<ResultSheet
			subject={sessionStore.selectedSubject}
			onConfirm={handleConfirmMealEntry}
			onAddMore={handleAddMore}
			onOpenMeal={() => (mealOpen = true)}
			onBack={sessionStore.result ? () => sessionStore.backToSuggestions() : undefined}
		/>
	{/if}

	<BrowseSheet
		open={browseOpen}
		initialTab={browseTab}
		onClose={() => (browseOpen = false)}
		onPickFood={handlePickFromBrowse}
	>
		{#snippet savedMeals()}
			<SavedMeals onLoad={() => {
				browseOpen = false;
				liveBarcodeSeq += 1;
				sessionStore.reset();
				mealOpen = true;
			}} />
		{/snippet}
	</BrowseSheet>

	<MealSheet open={mealOpen} onClose={() => (mealOpen = false)} />
	<PreferencesSheet
		open={preferencesOpen}
		onClose={() => (preferencesOpen = false)}
		onOpenLab={() => {
			preferencesOpen = false;
			labOpen = true;
		}}
	/>
	<ObservabilitySheet open={labOpen} onClose={() => (labOpen = false)} />

	{#if mealStore.count > 0 && !hasActiveSheet}
		<button
			type="button"
			class="camera-meal-pill tabular"
			onclick={() => (mealOpen = true)}
		>
			{t('Mahlzeit')} · {decimal(mealTotal)} {settingsStore.unitMode} ({itemCount(mealStore.count)})
		</button>
	{/if}

	{#if toastMessage}
		<div class="optic-toast" role="status" aria-live="polite">{toastMessage}</div>
	{/if}
</main>

<style>
	.optic-app {
		position: relative;
		width: 100%;
		height: 100dvh;
		overflow: hidden;
		background: #111314;
	}

	.optic-toast {
		position: fixed;
		top: max(16px, env(safe-area-inset-top));
		left: 50%;
		transform: translateX(-50%);
		z-index: 90;
		padding: 10px 18px;
		border-radius: var(--radius-pill);
		background: rgba(24, 24, 24, 0.86);
		color: #ffffff;
		font-size: 13px;
		font-weight: 600;
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		border: 1px solid var(--glass-border);
		width: max-content;
		max-width: calc(100% - 24px);
		overflow-wrap: anywhere;
		text-align: center;
		pointer-events: none;
	}

	.camera-meal-pill {
		position: fixed;
		top: calc(74px + env(safe-area-inset-top, 0px));
		left: 50%;
		transform: translateX(-50%);
		z-index: 30;
		padding: 8px 14px;
		min-height: 36px;
		border-radius: var(--radius-pill);
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		color: #ffffff;
		font-size: 13px;
		font-weight: 600;
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
		white-space: nowrap;
		cursor: pointer;
	}

	.camera-meal-pill:active {
		transform: translateX(-50%) scale(0.97);
	}
</style>
