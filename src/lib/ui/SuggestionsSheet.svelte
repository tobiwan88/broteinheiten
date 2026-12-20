<script lang="ts">
	import AlertCircle from 'lucide-svelte/icons/circle-alert';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ScanText from 'lucide-svelte/icons/scan-text';
	import Search from 'lucide-svelte/icons/search';
	import Utensils from 'lucide-svelte/icons/utensils';
	import X from 'lucide-svelte/icons/x';
	import {
		calculateCarbs,
		calculateUnits,
		formatDecimalDe,
	} from '#lib/core/be/calculator.ts';
	import { FOOD_CATEGORY_LABELS, FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { ConfirmationSubject, FoodItem, VisionCandidate } from '#lib/types/index.ts';
	import type { BrowseTab } from './BrowseSheet.svelte';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		onPickFood: (food: FoodItem, source: 'vision' | 'manual', confidence?: number) => void;
		onConfirmNutrition: (subject: ConfirmationSubject) => void;
		onOpenBrowse: (tab?: BrowseTab) => void;
		onClose: () => void;
	}

	let { onPickFood, onConfirmNutrition, onOpenBrowse, onClose }: Props = $props();

	$effect(() => {
		function handleKeydown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				onClose();
			}
		}
		window.addEventListener('keydown', handleKeydown);
		return () => window.removeEventListener('keydown', handleKeydown);
	});

	let showMoreVision = $state(false);
	let rawOcrOpen = $state(false);
	let editedKhText = $state('');

	let unitMode = $derived(settingsStore.unitMode);
	let result = $derived(sessionStore.result);
	let visionCandidates = $derived(result?.vision ?? []);
	let visibleCandidates = $derived(
		showMoreVision ? visionCandidates.slice(0, 5) : visionCandidates.slice(0, 3)
	);
	let topCandidate = $derived(visionCandidates[0] ?? null);

	let barcode = $derived(result?.barcode);
	let ocr = $derived(result?.ocr);

	let isNutritionResult = $derived(
		result !== null && (result.route === 'barcode' || result.route === 'label')
	);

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
			editedKhText = formatDecimalDe(detectedKh, detectedKh % 1 === 0 ? 0 : 1);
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

	let nutritionTitle = $derived.by(() => {
		if (result?.route === 'barcode' && barcode?.productName) {
			return barcode.productName;
		}
		if (detectedKh !== undefined) {
			return 'Nährwerte erkannt';
		}
		return 'Tabelle nicht eindeutig';
	});

	function getCandidateDisplay(candidate: VisionCandidate) {
		const food = FOOD_MAP[candidate.foodId];
		const portion =
			food?.portions.find((p) => p.label === 'Mittel') ??
			food?.portions[0] ?? { label: 'Mittel', grams: 100 };
		const carbs = calculateCarbs(portion.grams, candidate.khPer100g);
		const units = calculateUnits(carbs, unitMode);
		const unitText = food?.isLiquid ? 'ml' : 'g';
		return { portion, units, unitText };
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
		});
	}
</script>

<section class="suggestions-sheet" aria-label="Schritt 2: Vorschläge">
	<div class="grab-handle" aria-hidden="true"></div>

	<header class="sheet-top">
		<div class="heading-wrap">
			{#if sessionStore.analyzing}
				<h2 class="sheet-heading">Wird erkannt…</h2>
			{:else if sessionStore.error}
				<h2 class="sheet-heading">Nicht erkannt</h2>
			{:else if result?.route === 'food'}
				<h2 class="sheet-heading">Was ist das?</h2>
			{:else if isNutritionResult}
				<h2 class="sheet-heading">{nutritionTitle}</h2>
			{:else}
				<h2 class="sheet-heading">Vorschläge</h2>
			{/if}
			{#if isNutritionResult && barcode?.brands}
				<p class="sheet-sub">{barcode.brands}</p>
			{/if}
		</div>
		<button type="button" class="close-btn" aria-label="Vorschläge schließen" onclick={onClose}>
			<X size={18} />
		</button>
	</header>

	<div class="sheet-scroll">
		{#if sessionStore.analyzing}
			<div class="loading-box" role="status" aria-live="polite">
				<p class="loading-text">{sessionStore.progress?.message ?? 'Bild wird analysiert…'}</p>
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
					<span>{sessionStore.error}</span>
				</div>
				<div class="error-actions">
					<button
						type="button"
						class="action-pill"
						onclick={() => sessionStore.switchMode('food')}
					>
						<Utensils size={15} />
						<span>Als loses Essen prüfen</span>
					</button>
					<button
						type="button"
						class="action-pill"
						onclick={() => sessionStore.switchMode('label')}
					>
						<ScanText size={15} />
						<span>Etikett scannen</span>
					</button>
				</div>
			</div>
		{:else if result?.route === 'food'}
			<div class="candidate-list">
				{#each visibleCandidateRows as row (row.candidate.foodId)}
					<button
						type="button"
						class="candidate-card"
						onclick={() => selectCandidate(row.candidate)}
					>
						<FoodIcon category={row.candidate.category} size={20} slot={true} />
						<div class="candidate-info">
							<span class="candidate-name">{row.candidate.nameDe}</span>
							<span class="candidate-meta tabular">
								{row.meta.portion.grams} {row.meta.unitText} · {formatDecimalDe(row.candidate.khPer100g)} g KH/100 {row.meta.unitText}
							</span>
						</div>
						<span class="candidate-be tabular">~{formatDecimalDe(row.meta.units)} {unitMode}</span>
					</button>
				{/each}
			</div>

			{#if visionCandidates.length > 3}
				<button
					type="button"
					class="more-link"
					onclick={() => (showMoreVision = !showMoreVision)}
				>
					<span>{showMoreVision ? 'Weniger anzeigen' : '2 weitere anzeigen'}</span>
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
						<span>Mehr aus {FOOD_CATEGORY_LABELS[topCandidate.category]}</span>
					</button>
				{/if}
				<button type="button" class="action-pill" onclick={() => onOpenBrowse('all')}>
					<Search size={14} />
					<span>Suche / BLS 4.0</span>
				</button>
				<button
					type="button"
					class="action-pill"
					onclick={() => sessionStore.switchMode('label')}
				>
					<ScanText size={14} />
					<span>Doch ein Etikett?</span>
				</button>
			</div>
		{:else if isNutritionResult}
			<div class="stat-grid">
				<div class="stat-tile highlight">
					<span class="stat-tile-label">KH / 100 g</span>
					<span class="stat-tile-value tabular">
						{detectedKh !== undefined ? `${formatDecimalDe(detectedKh)} g` : '–'}
					</span>
				</div>
				<div class="stat-tile">
					<span class="stat-tile-label">davon Zucker</span>
					<span class="stat-tile-value tabular">
						{detectedSugar !== undefined ? `${formatDecimalDe(detectedSugar)} g` : '–'}
					</span>
				</div>
			</div>

			<div class="edit-kh-card">
				<label for="suggestions-kh-input" class="edit-kh-label">
					Kohlenhydrate pro 100 g prüfen / anpassen
				</label>
				<div class="edit-kh-row">
					<input
						id="suggestions-kh-input"
						type="text"
						inputmode="decimal"
						aria-label="Kohlenhydrate pro 100 g"
						placeholder="z. B. 52"
						bind:value={editedKhText}
					/>
					<span class="edit-kh-unit">g / 100 g</span>
				</div>
			</div>

			{#if ocr?.rawText}
				<div class="ocr-disclosure">
					<button
						type="button"
						class="ocr-toggle"
						aria-expanded={rawOcrOpen}
						onclick={() => (rawOcrOpen = !rawOcrOpen)}
					>
						<span>OCR-Rohtext anzeigen</span>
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
					Portion &amp; BE wählen
				</button>
				<button
					type="button"
					class="action-pill full-pill"
					onclick={() => sessionStore.switchMode('food')}
				>
					<Utensils size={15} />
					<span>Doch loses Essen?</span>
				</button>
			</div>
		{:else}
			<div class="empty-box">
				<button type="button" class="action-pill" onclick={() => onOpenBrowse('all')}>
					<Search size={14} />
					<span>Suche / BLS 4.0</span>
				</button>
			</div>
		{/if}
	</div>
</section>

<style>
	.suggestions-sheet {
		position: fixed;
		inset: auto 0 0 0;
		z-index: 40;
		width: 100%;
		max-width: 560px;
		margin: 0 auto;
		max-height: min(58dvh, 520px);
		display: flex;
		flex-direction: column;
		background: var(--sheet-bg, #f6f5f1);
		color: var(--sheet-text, #1b2326);
		border-radius: var(--radius-sheet, 28px) var(--radius-sheet, 28px) 0 0;
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		box-shadow: 0 -10px 36px rgba(27, 35, 38, 0.16);
		padding-bottom: env(safe-area-inset-bottom, 0px);
		overflow: hidden;
		animation: suggestionsUp 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes suggestionsUp {
		from {
			transform: translateY(28px);
			opacity: 0.92;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	.grab-handle {
		width: 36px;
		height: 4px;
		margin: 10px auto 4px;
		border-radius: var(--radius-pill, 999px);
		background: rgba(27, 35, 38, 0.16);
		flex-shrink: 0;
	}

	.sheet-top {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding: 6px 20px 12px;
		flex-shrink: 0;
	}

	.heading-wrap {
		min-width: 0;
		flex: 1;
	}

	.sheet-heading {
		font-size: 1.32rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		color: var(--sheet-text, #1b2326);
		line-height: 1.2;
	}

	.sheet-sub {
		margin-top: 2px;
		font-size: 0.84rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		color: var(--sheet-text, #1b2326);
		flex-shrink: 0;
	}

	.sheet-scroll {
		flex: 1;
		overflow-y: auto;
		-webkit-overflow-scrolling: touch;
		padding: 0 20px 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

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
		color: var(--sheet-text-muted, #5c6669);
		text-align: center;
	}

	.progress-track {
		width: 100%;
		height: 5px;
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		border-radius: var(--radius-pill, 999px);
		background: var(--accent, #3f7a5c);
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
		color: var(--danger, #b42318);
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
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.candidate-card {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 64px;
		padding: 10px 4px;
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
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
		color: var(--sheet-text, #1b2326);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.candidate-meta {
		font-size: 0.79rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.candidate-be {
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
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
		color: var(--sheet-text-muted, #5c6669);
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
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		color: var(--sheet-text, #1b2326);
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
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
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
		color: var(--sheet-text-muted, #5c6669);
	}

	.stat-tile-value {
		font-size: 1.4rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--sheet-text, #1b2326);
	}

	.stat-tile.highlight .stat-tile-value {
		color: var(--accent, #3f7a5c);
	}

	.edit-kh-card {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.edit-kh-label {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--sheet-text-muted, #5c6669);
	}

	.edit-kh-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 14px;
		min-height: 48px;
		border-radius: 14px;
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.12));
		background: #ffffff;
	}

	.edit-kh-row:focus-within {
		border-color: var(--accent, #3f7a5c);
	}

	.edit-kh-row input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--sheet-text, #1b2326);
		outline: none;
	}

	.edit-kh-unit {
		font-size: 0.84rem;
		color: var(--sheet-text-muted, #5c6669);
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
		color: var(--sheet-text-muted, #5c6669);
	}

	.ocr-raw {
		margin: 0;
		padding: 12px;
		border-radius: 12px;
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.75rem;
		line-height: 1.45;
		color: var(--sheet-text, #1b2326);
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

	.primary-cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: 52px;
		padding: 0 20px;
		border-radius: 16px;
		background: var(--accent, #3f7a5c);
		color: var(--accent-text, #ffffff);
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
		.suggestions-sheet {
			animation: none;
		}
		.progress-fill.indeterminate {
			animation: none;
		}
	}
</style>
