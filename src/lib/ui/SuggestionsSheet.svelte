<script lang="ts">
	import { t, decimal, progressText } from '#lib/state/i18n.ts';
	import AlertCircle from 'lucide-svelte/icons/circle-alert';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ScanText from 'lucide-svelte/icons/scan-text';
	import Search from 'lucide-svelte/icons/search';
	import Utensils from 'lucide-svelte/icons/utensils';
	import {
		estimateFoodUnits,
	} from '#lib/core/be/calculator.ts';
	import { FOOD_CATEGORY_LABELS, FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { isLikelyFood } from '#lib/core/ml/vision.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { ConfirmationSubject, FoodItem, VisionCandidate } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import type { BrowseTab } from './BrowseSheet.svelte';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		onPickFood: (food: FoodItem, source: 'vision' | 'manual', confidence?: number) => void;
		onConfirmNutrition: (subject: ConfirmationSubject) => void;
		onOpenBrowse: (tab?: BrowseTab) => void;
		onClose: () => void;
	}

	let { onPickFood, onConfirmNutrition, onOpenBrowse, onClose }: Props = $props();

	let showMoreVision = $state(false);
	let forceShowSuggestions = $state(false);
	let rawOcrOpen = $state(false);
	let editedKhText = $state('');

	let unitMode = $derived(settingsStore.unitMode);
	let result = $derived(sessionStore.result);
	let visionCandidates = $derived(result?.vision ?? []);
	let isLowConfidenceNonFood = $derived(
		result?.route === 'food' && visionCandidates.length > 0 && !isLikelyFood(visionCandidates)
	);
	let visibleCandidates = $derived(
		showMoreVision ? visionCandidates.slice(0, 5) : visionCandidates.slice(0, 3)
	);
	let topCandidate = $derived(visionCandidates[0] ?? null);

	$effect(() => {
		void result;
		forceShowSuggestions = false;
		showMoreVision = false;
		rawOcrOpen = false;
	});

	let barcode = $derived(result?.barcode);
	let ocr = $derived(result?.ocr);

	let matchedFoods = $derived(
		result?.route === 'label' ? (ocr?.matchedFoods ?? []) : []
	);
	let matchedFoodRows = $derived(
		matchedFoods.map((food: FoodItem) => ({ food, meta: estimateFoodUnits(food, unitMode) }))
	);
	let parsedIngredients = $derived(result?.route === 'label' ? ocr?.ingredients : undefined);
	let carbDrivers = $derived(parsedIngredients?.carbDrivers ?? []);
	let lowCarbHints = $derived(parsedIngredients?.lowCarbHints ?? []);
	let ingredientPreview = $derived.by(() => {
		const items = parsedIngredients?.items ?? [];
		if (items.length === 0) return '';
		return items.slice(0, 8).join(', ') + (items.length > 8 ? '…' : '');
	});
	let hasBarcodeError = $derived(result?.route === 'barcode' && Boolean(barcode?.error));

	let isNutritionResult = $derived(
		result !== null && (result.route === 'barcode' || result.route === 'label')
	);

	let isLiquidNutrition = $derived.by(() => {
		if (result?.route === 'barcode') {
			return /\bml\b/i.test(barcode?.servingSizeText ?? '');
		}
		if (result?.route === 'label') {
			return Boolean(ocr?.isLiquid) || (ocr?.warnings ?? []).some((w) => /\b100\s*ml\b/i.test(w));
		}
		return false;
	});

	let nutritionUnit = $derived(isLiquidNutrition ? 'ml' : 'g');

	let detectedKh = $derived(
		result?.route === 'barcode' ? barcode?.khPer100g : ocr?.khPer100g
	);
	let detectedSugar = $derived(
		result?.route === 'barcode' ? barcode?.sugarPer100g : ocr?.sugarPer100g
	);

	$effect(() => {
		if (!isNutritionResult) {
			editedKhText = '';
			return;
		}
		if (detectedKh !== undefined && Number.isFinite(detectedKh)) {
			editedKhText = decimal(detectedKh, detectedKh % 1 === 0 ? 0 : 1);
		} else {
			editedKhText = '';
		}
	});

	let parsedKh = $derived.by(() => {
		const cleaned = editedKhText.trim().replace(',', '.');
		if (!cleaned) return null;
		const num = Number(cleaned);
		if (!Number.isFinite(num) || num < 0 || num > 100) return null;
		return Math.round(num * 10) / 10;
	});

	let sheetTitle = $derived.by(() => {
		if (sessionStore.analyzing) return 'Wird erkannt…';
		if (sessionStore.error) return 'Nicht erkannt';
		if (result?.route === 'food') {
			return isLowConfidenceNonFood ? 'Kein Lebensmittel erkannt' : 'Was ist das?';
		}
		if (isNutritionResult) {
			if (result?.route === 'barcode' && barcode?.productName) {
				return barcode.productName;
			}
			return detectedKh !== undefined ? 'Nährwerte erkannt' : 'Tabelle nicht eindeutig';
		}
		return 'Vorschläge';
	});

	let sheetSubtitle = $derived(
		isNutritionResult && barcode?.brands ? barcode.brands : undefined
	);

	function getCandidateDisplay(candidate: VisionCandidate) {
		const food = FOOD_MAP[candidate.foodId];
		if (!food) {
			return {
				portion: { label: 'Mittel', grams: 100 },
				carbsGrams: 0,
				units: 0,
				unitText: 'g' as const,
			};
		}
		return estimateFoodUnits(food, unitMode);
	}

	let visibleCandidateRows = $derived(
		visibleCandidates.map((candidate) => ({
			candidate,
			meta: getCandidateDisplay(candidate),
		}))
	);

	function selectCandidate(candidate: VisionCandidate) {
		const food = FOOD_MAP[candidate.foodId];
		if (!food) return;
		onPickFood(food, 'vision', candidate.confidence);
	}

	function confirmNutrition() {
		if (parsedKh === null) return;
		if (result?.route === 'barcode' && barcode) {
			onConfirmNutrition({
				kind: 'nutrition',
				name: barcode.productName || `Barcode ${barcode.barcode}`,
				source: 'barcode',
				khPer100g: parsedKh,
				sugarPer100g: detectedSugar,
				servingGrams: barcode.servingGrams,
				barcode: barcode.barcode,
				imageUrl: barcode.imageUrl,
				...(isLiquidNutrition ? { isLiquid: true } : {}),
			});
			return;
		}
		onConfirmNutrition({
			kind: 'nutrition',
			name: 'Etikett / Nährwerttabelle',
			source: 'ocr',
			khPer100g: parsedKh,
			sugarPer100g: detectedSugar,
			servingGrams: ocr?.servingGrams,
			...(isLiquidNutrition ? { isLiquid: true } : {}),
		});
	}
</script>

<BottomSheet
	variant="docked"
	label={t('Schritt 2: Vorschläge')}
	title={result?.route === 'barcode' && barcode?.productName ? sheetTitle : t(sheetTitle)}
	subtitle={sheetSubtitle}
	closeLabel={t('Vorschläge schließen')}
	maxHeight="min(58dvh, 520px)"
	{onClose}
>
	{#if sessionStore.analyzing}
		<div class="loading-box" role="status" aria-live="polite">
			<p class="loading-text">{progressText(sessionStore.progress?.message ?? 'Bild wird analysiert…')}</p>
			<div class="progress-track">
				<div
					class={[
						'progress-fill',
						sessionStore.progress?.progress === undefined && 'indeterminate',
					]}
					style:width={sessionStore.progress?.progress !== undefined
						? `${Math.min(100, Math.max(8, Math.round(sessionStore.progress.progress * 100)))}%`
						: '42%'}
				></div>
			</div>
		</div>
	{:else if sessionStore.error}
		<div class="error-box" role="alert">
			<div class="error-notice">
				<AlertCircle size={18} />
				<span>{t(sessionStore.error)}</span>
			</div>
			<div class="error-actions">
				<button
					type="button"
					class="action-pill"
					onclick={() => sessionStore.switchMode('food')}
				>
					<Utensils size={15} />
					<span>{t('Als loses Essen prüfen')}</span>
				</button>
				<button
					type="button"
					class="action-pill"
					onclick={() => sessionStore.switchMode('label')}
				>
					<ScanText size={15} />
					<span>{t('Etikett scannen')}</span>
				</button>
			</div>
		</div>
	{:else if result?.route === 'food'}
		{#if isLowConfidenceNonFood && !forceShowSuggestions}
			<div class="nonfood-box">
				<p class="nonfood-text">
					{t('Kein Lebensmittel klar erkannt. Halte das Essen näher in die Mitte oder wähle es direkt über Suche / BLS.')}
				</p>
				<button type="button" class="primary-cta" onclick={() => onOpenBrowse('all')}>
					<Search size={17} />
					<span>{t('Suche / BLS öffnen')}</span>
				</button>
				<button
					type="button"
					class="nonfood-override"
					onclick={() => (forceShowSuggestions = true)}
				>
					{t('Trotzdem Vorschläge zeigen')}
				</button>
			</div>
		{:else}
			<div class="candidate-list">
				{#each visibleCandidateRows as row (row.candidate.foodId)}
					<button
						type="button"
						class="candidate-card"
						onclick={() => selectCandidate(row.candidate)}
					>
						<FoodIcon category={row.candidate.category} size={20} slot={true} />
						<div class="candidate-info">
							<span class="candidate-name">{t(row.candidate.nameDe)}</span>
							<span class="candidate-meta tabular">
								{row.meta.portion.grams} {row.meta.unitText} · {decimal(row.candidate.khPer100g)} g {t('KH')}/100 {row.meta.unitText}
							</span>
						</div>
						<span class="candidate-be tabular">~{decimal(row.meta.units)} {unitMode}</span>
					</button>
				{/each}
			</div>

			{#if visionCandidates.length > 3}
				<button
					type="button"
					class="more-link"
					onclick={() => (showMoreVision = !showMoreVision)}
				>
					<span>{showMoreVision ? t('Weniger anzeigen') : t('2 weitere anzeigen')}</span>
					<ChevronDown size={15} class={showMoreVision ? 'chevron open' : 'chevron'} />
				</button>
			{/if}

			<div class="secondary-chips">
				{#if topCandidate}
					<button
						type="button"
						class="action-pill"
						onclick={() => onOpenBrowse(topCandidate.category)}
					>
						<span>{t('Mehr aus')} {t(FOOD_CATEGORY_LABELS[topCandidate.category])}</span>
					</button>
				{/if}
				<button type="button" class="action-pill" onclick={() => onOpenBrowse('all')}>
					<Search size={14} />
					<span>{t('Suche / BLS 4.0')}</span>
				</button>
				<button
					type="button"
					class="action-pill"
					onclick={() => sessionStore.switchMode('label')}
				>
					<ScanText size={14} />
					<span>{t('Doch ein Etikett?')}</span>
				</button>
			</div>
		{/if}
	{:else if isNutritionResult}
		<div class="stat-grid">
			<div class="stat-tile highlight">
				<span class="stat-tile-label">{t('KH')} / 100 {nutritionUnit}</span>
				<span class="stat-tile-value tabular">
					{detectedKh !== undefined ? `${decimal(detectedKh)} g` : '–'}
				</span>
			</div>
			<div class="stat-tile">
				<span class="stat-tile-label">{t('davon Zucker')}</span>
				<span class="stat-tile-value tabular">
					{detectedSugar !== undefined ? `${decimal(detectedSugar)} g` : '–'}
				</span>
			</div>
		</div>

		{#if result?.route === 'label' && ocr?.warnings && ocr.warnings.length > 0}
			<div class="ocr-warnings" role="note">
				{#each ocr.warnings as warning (warning)}
					<p class="ocr-warning-line">{progressText(warning)}</p>
				{/each}
			</div>
		{/if}

		{#if result?.route === 'label' && matchedFoodRows.length > 0}
			<div class="ocr-matched">
				<p class="ocr-section-label">{t('Im Text erkannt')}</p>
				<div class="candidate-list">
					{#each matchedFoodRows as row (row.food.id)}
						<button
							type="button"
							class="candidate-card"
							onclick={() => onPickFood(row.food, 'manual')}
						>
							<FoodIcon category={row.food.category} size={20} slot={true} />
							<div class="candidate-info">
								<span class="candidate-name">{t(row.food.nameDe)}</span>
								<span class="candidate-meta tabular">
									{row.meta.portion.grams} {row.meta.unitText} · {decimal(row.food.khPer100g)} g {t('KH')}/100 {row.meta.unitText}
								</span>
							</div>
							<span class="candidate-be tabular">~{decimal(row.meta.units)} {unitMode}</span>
						</button>
					{/each}
				</div>
			</div>
		{/if}

		{#if result?.route === 'label' && (parsedIngredients?.items.length ?? 0) > 0}
			<div class="ingredients-card">
				<p class="ingredients-title">{t('Zutatenliste erkannt')}</p>
				{#if carbDrivers.length > 0}
					<div class="ingredient-row">
						<span class="ingredient-row-label">{t('KH-Quellen:')}</span>
						<div class="ingredient-pills">
							{#each carbDrivers as driver, i (i)}
								<span class="ingredient-pill">{t(driver)}</span>
							{/each}
						</div>
					</div>
				{/if}
				{#if lowCarbHints.length > 0}
					<div class="ingredient-row">
						<span class="ingredient-row-label">{t('Hinweis:')}</span>
						<div class="ingredient-pills">
							{#each lowCarbHints as hint, i (i)}
								<span class="ingredient-pill">{t(hint)}</span>
							{/each}
						</div>
					</div>
				{/if}
				<p class="ingredients-list">{ingredientPreview}</p>
				<p class="ingredients-note">{t('Aus Zutaten allein werden keine BE geschätzt.')}</p>
			</div>
		{/if}

		<div class="edit-kh-card">
			<label for="suggestions-kh-input" class="edit-kh-label">
				{t('Kohlenhydrate pro 100')} {nutritionUnit} {t('prüfen / anpassen')}
			</label>
			<div class="edit-kh-row">
				<input
					id="suggestions-kh-input"
					type="text"
					inputmode="decimal"
					placeholder={t('z. B. 52')}
					bind:value={editedKhText}
				/>
				<span class="edit-kh-unit">g / 100 {nutritionUnit}</span>
			</div>
		</div>

		{#if hasBarcodeError}
			<div class="barcode-fallback">
				{#if barcode?.error}
					<p class="barcode-error">{t(barcode.error)}</p>
				{/if}
				<button type="button" class="action-pill full-pill" onclick={() => onOpenBrowse('all')}>
					<Search size={15} />
					<span>{t('Suche / BLS öffnen')}</span>
				</button>
			</div>
		{/if}

		{#if ocr?.rawText}
			<div class="ocr-disclosure">
				<button
					type="button"
					class="ocr-toggle"
					aria-expanded={rawOcrOpen}
					onclick={() => (rawOcrOpen = !rawOcrOpen)}
				>
					<span>{t('OCR-Rohtext anzeigen')}</span>
					<ChevronDown size={15} class={rawOcrOpen ? 'chevron open' : 'chevron'} />
				</button>
				{#if rawOcrOpen}
					<pre class="ocr-raw">{ocr.rawText}</pre>
				{/if}
			</div>
		{/if}

		<div class="nutrition-actions">
			<button
				type="button"
				class="primary-cta"
				disabled={parsedKh === null}
				onclick={confirmNutrition}
			>
				{t('Portion & BE wählen')}
			</button>
			<button
				type="button"
				class="action-pill full-pill"
				onclick={() => sessionStore.switchMode('food')}
			>
				<Utensils size={15} />
				<span>{t('Doch loses Essen?')}</span>
			</button>
		</div>
	{:else}
		<div class="empty-box">
			<button type="button" class="action-pill" onclick={() => onOpenBrowse('all')}>
				<Search size={14} />
				<span>{t('Suche / BLS 4.0')}</span>
			</button>
		</div>
	{/if}
</BottomSheet>

<style>
	/* Loading */
	.loading-box {
		padding: 18px 4px 12px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.loading-text {
		font-size: 0.92rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
		text-align: center;
	}

	.progress-track {
		width: 100%;
		height: 5px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		border-radius: var(--radius-pill);
		background: var(--accent);
		transition: width 220ms ease;
	}

	.progress-fill.indeterminate {
		animation: pulseSlide 1.4s ease-in-out infinite;
	}

	@keyframes pulseSlide {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(260%);
		}
	}

	/* Error */
	.error-box {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.error-notice {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px 14px;
		border-radius: 14px;
		background: rgba(180, 35, 24, 0.06);
		border: 1px solid rgba(180, 35, 24, 0.16);
		color: var(--danger);
		font-size: 0.88rem;
		line-height: 1.4;
	}

	.error-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	/* Vision candidates */
	.candidate-list {
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--sheet-hairline);
	}

	.candidate-card {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 64px;
		padding: 10px 4px;
		border-bottom: 1px solid var(--sheet-hairline);
		text-align: left;
		transition: background-color 110ms ease;
	}

	.candidate-card:hover,
	.candidate-card:active {
		background: rgba(27, 35, 38, 0.03);
	}

	.candidate-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.candidate-name {
		font-size: 0.98rem;
		font-weight: 600;
		color: var(--sheet-text);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.candidate-meta {
		font-size: 0.79rem;
		color: var(--sheet-text-muted);
	}

	.candidate-be {
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--sheet-text);
		white-space: nowrap;
		flex-shrink: 0;
	}

	.more-link {
		align-self: center;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.secondary-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.action-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 38px;
		padding: 0 13px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text);
		font-size: 0.83rem;
		font-weight: 500;
		transition: background-color 120ms ease;
	}

	.action-pill:hover {
		background: rgba(27, 35, 38, 0.07);
	}

	.full-pill {
		width: 100%;
		min-height: 46px;
		border-radius: 14px;
	}

	/* Barcode / OCR */
	.stat-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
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
		font-size: 0.76rem;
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
	}

	.ocr-warning-line {
		font-size: 0.8rem;
		line-height: 1.35;
		color: var(--sheet-text-muted);
	}

	.ocr-matched {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.ocr-section-label {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--sheet-text);
	}

	.ingredients-card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
	}

	.ingredients-title {
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--sheet-text);
	}

	.ingredient-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
	}

	.ingredient-row-label {
		font-size: 0.78rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.ingredient-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.ingredient-pill {
		display: inline-flex;
		align-items: center;
		min-height: 26px;
		padding: 2px 9px;
		border-radius: var(--radius-pill);
		background: rgba(255, 255, 255, 0.55);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text);
		font-size: 0.78rem;
		font-weight: 500;
		line-height: 1.3;
	}

	.ingredients-list {
		font-size: 0.84rem;
		line-height: 1.45;
		color: var(--sheet-text);
	}

	.ingredients-note {
		font-size: 0.78rem;
		line-height: 1.4;
		color: var(--sheet-text-muted);
	}

	.barcode-fallback {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.barcode-error {
		font-size: 0.82rem;
		line-height: 1.4;
		color: var(--sheet-text-muted);
	}

	.edit-kh-card {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.edit-kh-label {
		font-size: 0.8rem;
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
		border: 1px solid rgba(27, 35, 38, 0.12);
		background: #ffffff;
	}

	.edit-kh-row:focus-within {
		border-color: var(--accent);
	}

	.edit-kh-row input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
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

	.ocr-disclosure {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.ocr-toggle {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.ocr-raw {
		margin: 0;
		padding: 12px;
		border-radius: 12px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.75rem;
		line-height: 1.45;
		color: var(--sheet-text);
		white-space: pre-wrap;
		word-break: break-word;
		max-height: 160px;
		overflow-y: auto;
	}

	.nutrition-actions {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding-top: 2px;
	}

	.nonfood-box {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		padding: 6px 2px 2px;
	}

	.nonfood-text {
		margin: 0;
		font-size: 0.92rem;
		line-height: 1.48;
		color: var(--sheet-text-muted);
		text-align: center;
	}

	.nonfood-override {
		min-height: 36px;
		padding: 4px 12px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
		text-decoration: underline;
		text-underline-offset: 3px;
		text-decoration-color: rgba(27, 35, 38, 0.24);
	}

	.nonfood-override:hover {
		color: var(--sheet-text);
	}

	.primary-cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		width: 100%;
		min-height: 52px;
		padding: 0 20px;
		border-radius: 16px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 0.98rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.empty-box {
		padding: 12px 0;
		display: flex;
		justify-content: center;
	}

	:global(.chevron) {
		transition: transform 150ms ease;
	}

	:global(.chevron.open) {
		transform: rotate(180deg);
	}

	@media (prefers-reduced-motion: reduce) {
		.progress-fill.indeterminate {
			animation: none;
		}
	}
</style>
