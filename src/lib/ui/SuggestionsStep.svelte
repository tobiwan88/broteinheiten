<script lang="ts">
	import AlertCircle from 'lucide-svelte/icons/circle-alert';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import LayoutGrid from 'lucide-svelte/icons/layout-grid';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import ScanText from 'lucide-svelte/icons/scan-text';
	import Utensils from 'lucide-svelte/icons/utensils';
	import { formatDecimalDe } from '#lib/core/be/calculator.ts';
	import { FOOD_CATEGORY_LABELS, FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { getFoodEmoji } from '#lib/core/catalog/meta.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import type { FoodItem, VisionCandidate } from '#lib/types/index.ts';
	import type { BrowseTab } from './BrowseSheet.svelte';

	interface Props {
		fileName: string;
		onOpenBrowse: (tab: BrowseTab) => void;
		onPickFood: (food: FoodItem, source?: 'vision' | 'manual', confidence?: number) => void;
		onBack: () => void;
	}

	let { fileName, onOpenBrowse, onPickFood, onBack }: Props = $props();

	let showMoreVision = $state(false);
	let rawOcrOpen = $state(false);
	let editedKhText = $state('');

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

	let statusSubtitle = $derived.by(() => {
		if (sessionStore.analyzing) {
			return sessionStore.progress?.message ?? 'Analysiere…';
		}
		if (result) {
			const routeLabel =
				result.route === 'barcode'
					? 'Barcode'
					: result.route === 'label'
						? 'Etikett / OCR'
						: 'Foto-Erkennung';
			return `${routeLabel} · ${Math.round(result.benchmark.totalMs)} ms`;
		}
		if (sessionStore.error) {
			return 'Analyse fehlgeschlagen';
		}
		return 'Bereit';
	});

	function selectCandidate(candidate: VisionCandidate) {
		const food = FOOD_MAP[candidate.foodId];
		if (!food) return;
		onPickFood(food, 'vision', candidate.confidence);
	}

	function confirmNutrition() {
		if (parsedKh === null) return;
		if (result?.route === 'barcode' && barcode) {
			sessionStore.pickOcrOrBarcode({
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
		sessionStore.pickOcrOrBarcode({
			name: 'Etikett / Nährwerttabelle',
			source: 'ocr',
			khPer100g: parsedKh,
			sugarPer100g: detectedSugar,
			servingGrams: ocr?.servingGrams,
		});
	}
</script>

<section class="suggestions-step" aria-label="Schritt 2: Vorschläge">
	<div class="step-top">
		<button type="button" class="btn-ghost back-btn" onclick={onBack}>
			<ArrowLeft size={16} />
			<span>Zurück</span>
		</button>
	</div>

	<!-- Foto-Vorschau -->
	<div class="card photo-preview">
		{#if sessionStore.imageUrl}
			<img src={sessionStore.imageUrl} alt="Ausgewähltes Foto" class="preview-thumb" />
		{/if}
		<div class="preview-meta">
			<div class="photo-preview-title">{fileName}</div>
			<div class="photo-preview-sub tabular">{statusSubtitle}</div>
		</div>
	</div>

	<!-- Ladezustand -->
	{#if sessionStore.analyzing}
		<div class="card loading-card" role="status" aria-live="polite">
			<p class="loading-text">{sessionStore.progress?.message ?? 'Bild wird analysiert…'}</p>
			<div class="progress-track">
				<div
					class={['progress-fill', sessionStore.progress?.progress === undefined && 'indeterminate']}
					style:width={sessionStore.progress?.progress !== undefined
						? `${Math.min(100, Math.max(8, Math.round(sessionStore.progress.progress * 100)))}%`
						: '42%'}
				></div>
			</div>
		</div>
	{:else if sessionStore.error}
		<div class="card error-card" role="alert">
			<div class="banner banner-danger">
				<AlertCircle size={18} />
				<span>{sessionStore.error}</span>
			</div>
			<div class="error-actions">
				<button
					type="button"
					class="btn btn-secondary"
					onclick={() => sessionStore.switchMode('food')}
				>
					<Utensils size={16} />
					<span>Als loses Essen prüfen</span>
				</button>
				<button
					type="button"
					class="btn btn-secondary"
					onclick={() => sessionStore.switchMode('label')}
				>
					<ScanText size={16} />
					<span>Etikett scannen</span>
				</button>
				<button type="button" class="btn btn-ghost" onclick={onBack}>
					<RotateCcw size={15} />
					<span>Neues Foto</span>
				</button>
			</div>
		</div>
	{:else if result?.route === 'food'}
		<div class="result-block">
			<h2 class="step-heading">Was ist das?</h2>

			<div class="candidate-list">
				{#each visibleCandidates as candidate (candidate.foodId)}
					<button
						type="button"
						class="card candidate-card"
						onclick={() => selectCandidate(candidate)}
					>
						<span class="candidate-emoji" aria-hidden="true">
							{getFoodEmoji(candidate.foodId, candidate.category)}
						</span>
						<div class="candidate-info">
							<span class="candidate-name">{candidate.nameDe}</span>
							<span class="candidate-meta tabular">
								{formatDecimalDe(candidate.khPer100g)} g KH / 100 g
							</span>
						</div>
						<span class="candidate-pct tabular">{Math.round(candidate.confidence * 100)} %</span>
					</button>
				{/each}
			</div>

			<div class="vision-secondary">
				{#if visionCandidates.length > 3}
					<button
						type="button"
						class="btn btn-ghost"
						onclick={() => (showMoreVision = !showMoreVision)}
					>
						<span>{showMoreVision ? 'Weniger anzeigen' : '2 weitere anzeigen'}</span>
						<ChevronDown size={15} class={showMoreVision ? 'chevron open' : 'chevron'} />
					</button>
				{/if}

				<div class="vision-chips">
					{#if topCandidate}
						<button
							type="button"
							class="chip-btn"
							onclick={() => onOpenBrowse(topCandidate.category)}
						>
							Mehr aus {FOOD_CATEGORY_LABELS[topCandidate.category]}
						</button>
					{/if}
					<button type="button" class="chip-btn" onclick={() => onOpenBrowse('all')}>
						<LayoutGrid size={14} />
						<span>Alle Kategorien &amp; BLS 4.0 durchsuchen</span>
					</button>
					<button
						type="button"
						class="chip-btn"
						onclick={() => sessionStore.switchMode('label')}
					>
						<ScanText size={14} />
						<span>Doch ein Etikett? Text scannen</span>
					</button>
				</div>
			</div>
		</div>
	{:else if isNutritionResult}
		<div class="result-block">
			<h2 class="step-heading">{nutritionTitle}</h2>

			{#if barcode?.brands}
				<p class="product-brand">{barcode.brands}</p>
			{/if}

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

			<div class="card edit-kh-card">
				<label for="kh-input" class="edit-kh-label">Kohlenhydrate pro 100 g prüfen / anpassen</label>
				<div class="edit-kh-row">
					<input
						id="kh-input"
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
					class="btn btn-primary full-btn"
					disabled={parsedKh === null}
					onclick={confirmNutrition}
				>
					Portion &amp; BE wählen
				</button>
				<button
					type="button"
					class="btn btn-secondary full-btn"
					onclick={() => sessionStore.switchMode('food')}
				>
					<Utensils size={16} />
					<span>Doch loses Essen?</span>
				</button>
			</div>
		</div>
	{/if}
</section>

<style>
	.suggestions-step {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.step-top {
		display: flex;
		align-items: center;
	}

	.back-btn {
		margin-left: -8px;
	}

	.photo-preview {
		padding: 12px;
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.preview-thumb {
		width: 56px;
		height: 56px;
		border-radius: var(--radius-sm);
		object-fit: cover;
		background: var(--surface-subtle);
		flex-shrink: 0;
	}

	.preview-meta {
		min-width: 0;
		flex: 1;
	}

	.photo-preview-title {
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.photo-preview-sub {
		font-size: 0.8rem;
		color: var(--muted);
		margin-top: 2px;
	}

	.loading-card {
		padding: 24px 20px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.loading-text {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--ink);
		text-align: center;
	}

	.progress-track {
		width: 100%;
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--surface-subtle);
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

	.error-card {
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.error-actions {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.result-block {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.step-heading {
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		color: var(--ink);
	}

	.product-brand {
		margin-top: -8px;
		font-size: 0.88rem;
		color: var(--muted);
	}

	/* Vision Candidate Cards */
	.candidate-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.candidate-card {
		display: flex;
		align-items: center;
		gap: 14px;
		width: 100%;
		min-height: 68px;
		padding: 12px 16px;
		text-align: left;
		transition: border-color 130ms ease, background-color 130ms ease, transform 90ms ease;
	}

	.candidate-card:hover {
		border-color: var(--accent-border);
		background: var(--accent-soft);
	}

	.candidate-card:active {
		transform: scale(0.99);
	}

	.candidate-emoji {
		font-size: 1.85rem;
		line-height: 1;
		width: 36px;
		text-align: center;
		flex-shrink: 0;
	}

	.candidate-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.candidate-name {
		font-size: 1.02rem;
		font-weight: 700;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.candidate-meta {
		font-size: 0.82rem;
		color: var(--muted);
	}

	.candidate-pct {
		font-size: 0.92rem;
		font-weight: 700;
		color: var(--accent);
		flex-shrink: 0;
	}

	.vision-secondary {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}

	.vision-chips {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
	}

	.chip-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 12px;
		border-radius: var(--radius-pill);
		background: var(--surface);
		border: 1px solid var(--border-strong);
		color: var(--ink);
		font-size: 0.82rem;
		font-weight: 600;
	}

	.chip-btn:hover {
		border-color: var(--accent-border);
		background: var(--accent-soft);
		color: var(--accent);
	}

	/* Barcode / OCR */
	.stat-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.stat-tile {
		padding: 14px 16px;
		border-radius: var(--radius-md);
		background: var(--surface);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.stat-tile.highlight {
		background: var(--accent-soft);
		border-color: var(--accent-border);
	}

	.stat-tile-label {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--muted);
	}

	.stat-tile-value {
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--ink);
	}

	.stat-tile.highlight .stat-tile-value {
		color: var(--accent);
	}

	.edit-kh-card {
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.edit-kh-label {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--muted);
	}

	.edit-kh-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 12px;
		min-height: 46px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
	}

	.edit-kh-row input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		outline: none;
	}

	.edit-kh-unit {
		font-size: 0.86rem;
		color: var(--muted);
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
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--muted);
	}

	.ocr-raw {
		margin: 0;
		padding: 12px;
		border-radius: var(--radius-md);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.76rem;
		line-height: 1.45;
		white-space: pre-wrap;
		word-break: break-word;
		max-height: 180px;
		overflow-y: auto;
	}

	.nutrition-actions {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.full-btn {
		width: 100%;
	}

	:global(.chevron) {
		transition: transform 150ms ease;
	}

	:global(.chevron.open) {
		transform: rotate(180deg);
	}
</style>
