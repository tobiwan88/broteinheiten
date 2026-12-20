<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import {
		calculateBE,
		calculateCarbs,
		calculateKE,
		calculateUnits,
		formatDecimalDe,
	} from '#lib/core/be/calculator.ts';
	import { getFoodEmoji } from '#lib/core/catalog/meta.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { ConfirmationSubject, MealEntry } from '#lib/types/index.ts';

	interface Props {
		subject: ConfirmationSubject;
		onAddEntry: (entry: MealEntry, options?: { stayOnStep?: boolean }) => void;
		onNewPhoto: () => void;
		onBack: () => void;
	}

	interface SpreadPreset {
		id: string;
		label: string;
		name: string;
		grams: number;
		khPer100g: number;
		sugarPer100g: number;
	}

	const SPREAD_PRESETS: SpreadPreset[] = [
		{
			id: 'spread-marmelade',
			label: '+ Marmelade',
			name: 'Marmelade / Konfitüre',
			grams: 20,
			khPer100g: 60.0,
			sugarPer100g: 56.0,
		},
		{
			id: 'spread-honig',
			label: '+ Honig',
			name: 'Honig',
			grams: 20,
			khPer100g: 75.0,
			sugarPer100g: 75.0,
		},
		{
			id: 'spread-nutella',
			label: '+ Nutella',
			name: 'Nuss-Nougat-Creme (Nutella)',
			grams: 20,
			khPer100g: 57.5,
			sugarPer100g: 56.3,
		},
	];

	let { subject, onAddEntry, onNewPhoto, onBack }: Props = $props();

	let unitMode = $derived(settingsStore.unitMode);
	let isFood = $derived(subject.kind === 'food');
	let isLiquid = $derived(subject.kind === 'food' && Boolean(subject.food.isLiquid));
	let amountUnit = $derived(isLiquid ? 'ml' : 'g');

	let title = $derived(subject.kind === 'food' ? subject.food.nameDe : subject.name);
	let emoji = $derived(
		subject.kind === 'food'
			? getFoodEmoji(subject.food.id, subject.food.category)
			: subject.source === 'barcode'
				? '🏷️'
				: '📋'
	);

	let variants = $derived(subject.kind === 'food' ? (subject.food.variants ?? []) : []);
	let selectedVariantId = $state<string | null>(null);
	let selectedPortionLabel = $state<string>('Mittel');
	let baseGrams = $state<number>(100);
	let quantity = $state<number>(1);
	let customGramsInput = $state<string>('100');

	let portions = $derived.by(() => {
		if (subject.kind === 'food') {
			return subject.food.portions;
		}
		const base = subject.servingGrams && subject.servingGrams > 0 ? Math.round(subject.servingGrams) : 100;
		return [
			{ label: 'Klein', grams: Math.max(10, Math.round(base * 0.5)) },
			{ label: 'Mittel', grams: base },
			{ label: 'Groß', grams: Math.round(base * 1.5) },
		];
	});

	$effect(() => {
		if (subject.kind === 'food') {
			const defaultPortion =
				subject.food.portions.find((p) => p.label === 'Mittel') ??
				subject.food.portions[0] ?? { label: 'Mittel', grams: 100 };
			selectedVariantId = null;
			selectedPortionLabel = defaultPortion.label;
			baseGrams = defaultPortion.grams;
			quantity = 1;
			customGramsInput = String(defaultPortion.grams);
		} else {
			const defaultGrams =
				subject.servingGrams && subject.servingGrams > 0 ? Math.round(subject.servingGrams) : 100;
			selectedVariantId = null;
			selectedPortionLabel = 'Mittel';
			baseGrams = defaultGrams;
			quantity = 1;
			customGramsInput = String(defaultGrams);
		}
	});

	let activeVariant = $derived(
		selectedVariantId ? (variants.find((v) => v.id === selectedVariantId) ?? null) : null
	);

	let activeKhPer100g = $derived(
		activeVariant
			? activeVariant.khPer100g
			: subject.kind === 'food'
				? subject.food.khPer100g
				: subject.khPer100g
	);

	let activeSugarPer100g = $derived(
		activeVariant?.sugarPer100g !== undefined
			? activeVariant.sugarPer100g
			: subject.kind === 'food'
				? subject.food.sugarPer100g
				: subject.sugarPer100g
	);

	let parsedTotalGrams = $derived.by(() => {
		const cleaned = customGramsInput.trim().replace(',', '.');
		if (!cleaned) return 0;
		const num = Number(cleaned);
		if (!Number.isFinite(num) || num <= 0) return 0;
		return Math.round(num);
	});

	let carbsGrams = $derived(calculateCarbs(parsedTotalGrams, activeKhPer100g));
	let beValue = $derived(calculateBE(carbsGrams));
	let keValue = $derived(calculateKE(carbsGrams));
	let displayUnits = $derived(calculateUnits(carbsGrams, unitMode));
	let canSubmit = $derived(parsedTotalGrams > 0);

	let sliderMax = $derived(Math.max(400, Math.round(baseGrams * 3), parsedTotalGrams));
	let sliderStep = $derived(isLiquid ? 10 : baseGrams < 40 ? 1 : 5);
	let showSpreads = $derived(subject.kind === 'food' && subject.food.category === 'backwaren');

	function syncTotalFromPortion(nextBase: number, nextQty: number) {
		const total = Math.max(0, Math.round(nextBase * nextQty));
		customGramsInput = String(total);
	}

	function selectPortion(label: string, grams: number) {
		selectedPortionLabel = label;
		baseGrams = grams;
		syncTotalFromPortion(grams, quantity);
	}

	function changeQuantity(delta: number) {
		const nextQty = Math.min(20, Math.max(1, quantity + delta));
		quantity = nextQty;
		syncTotalFromPortion(baseGrams, nextQty);
	}

	function handleSliderInput(event: Event) {
		const value = Number((event.currentTarget as HTMLInputElement).value);
		if (!Number.isFinite(value)) return;
		selectedPortionLabel = '';
		customGramsInput = String(Math.round(value));
	}

	function handleDirectGramsInput(event: Event) {
		selectedPortionLabel = '';
		customGramsInput = (event.currentTarget as HTMLInputElement).value;
	}

	function addMainEntry() {
		if (!canSubmit) return;
		const entry: MealEntry = {
			id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
			timestamp: new Date().toISOString(),
			name: title,
			source: subject.source,
			grams: parsedTotalGrams,
			khPer100g: activeKhPer100g,
			sugarPer100g: activeSugarPer100g,
			carbsGrams,
			be: beValue,
			ke: keValue,
			...(subject.kind === 'food' ? { foodId: subject.food.id } : {}),
			...(activeVariant
				? { variantId: activeVariant.id, variantLabel: activeVariant.label }
				: {}),
			...(selectedPortionLabel ? { portionLabel: selectedPortionLabel } : {}),
			...(subject.kind === 'nutrition' && subject.barcode ? { barcode: subject.barcode } : {}),
			...(subject.kind === 'food' && subject.confidence !== undefined
				? { confidence: subject.confidence }
				: {}),
		};
		onAddEntry(entry);
	}

	function addSpread(preset: SpreadPreset) {
		const carbs = calculateCarbs(preset.grams, preset.khPer100g);
		const entry: MealEntry = {
			id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
			timestamp: new Date().toISOString(),
			name: preset.name,
			source: 'manual',
			grams: preset.grams,
			khPer100g: preset.khPer100g,
			sugarPer100g: preset.sugarPer100g,
			carbsGrams: carbs,
			be: calculateBE(carbs),
			ke: calculateKE(carbs),
			portionLabel: '1 Portion',
		};
		onAddEntry(entry, { stayOnStep: true });
	}
</script>

<section class="confirm-step" aria-label="Schritt 3: Ergebnis bestätigen">
	<div class="step-top">
		<button type="button" class="btn-ghost back-btn" onclick={onBack}>
			<ArrowLeft size={16} />
			<span>Zurück</span>
		</button>
		<span class="badge-teal">{formatDecimalDe(activeKhPer100g)} g / 100 {amountUnit}</span>
	</div>

	<!-- Hero BE/KE Card -->
	<div class="card hero-card">
		<div class="hero-title-row">
			<span class="hero-emoji" aria-hidden="true">{emoji}</span>
			<div class="hero-title-text">
				<h2>{title}</h2>
				{#if activeVariant}
					<span class="hero-variant-sub">{activeVariant.label}</span>
				{/if}
			</div>
		</div>

		<div class="hero-number-block">
			<span class="hero-be-value tabular">{formatDecimalDe(displayUnits)}</span>
			<span class="hero-be-unit">{unitMode}</span>
		</div>

		<p class="hero-be-sub tabular">
			{formatDecimalDe(carbsGrams)} g Kohlenhydrate
			{#if activeSugarPer100g !== undefined && parsedTotalGrams > 0}
				<span>· ca. {formatDecimalDe(calculateCarbs(parsedTotalGrams, activeSugarPer100g))} g Zucker</span>
			{/if}
		</p>
		<p class="hero-be-meta tabular">
			Portion: {parsedTotalGrams} {amountUnit}
			{#if quantity > 1}
				<span>({quantity} × {baseGrams} {amountUnit})</span>
			{/if}
		</p>
	</div>

	<!-- 1-Tap-Rückfrage-Varianten -->
	{#if isFood && variants.length > 0}
		<div class="control-section">
			<h3 class="control-heading">
				{subject.kind === 'food' && subject.food.variantPromptDe
					? subject.food.variantPromptDe
					: 'Welche Variante?'}
			</h3>
			<div class="variants-grid" role="radiogroup" aria-label="Variante wählen">
				{#each variants as variant (variant.id)}
					<button
						type="button"
						role="radio"
						class="variant-card"
						aria-checked={selectedVariantId === variant.id}
						onclick={() => (selectedVariantId = variant.id)}
					>
						<div class="variant-main">
							<span class="variant-label">{variant.label}</span>
							{#if variant.note}
								<span class="variant-note">{variant.note}</span>
							{/if}
						</div>
						<span class="variant-kh tabular">{formatDecimalDe(variant.khPer100g)} g/100</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Klein / Mittel / Groß -->
	<div class="control-section">
		<h3 class="control-heading">Portionsgröße</h3>
		<div class="portions-grid" role="radiogroup" aria-label="Portionsgröße">
			{#each portions as portion (portion.label)}
				<button
					type="button"
					role="radio"
					class="portion-btn"
					aria-checked={selectedPortionLabel === portion.label}
					onclick={() => selectPortion(portion.label, portion.grams)}
				>
					<span class="portion-label">{portion.label}</span>
					<span class="portion-grams tabular">{portion.grams} {amountUnit}</span>
				</button>
			{/each}
		</div>

		<!-- Mengen-Stepper + Direkt-Eingabe -->
		<div class="fine-controls">
			<div class="stepper" aria-label="Anzahl">
				<button
					type="button"
					class="stepper-btn"
					aria-label="Menge verringern"
					disabled={quantity <= 1}
					onclick={() => changeQuantity(-1)}
				>
					<Minus size={18} />
				</button>
				<span class="stepper-value tabular">{quantity}×</span>
				<button
					type="button"
					class="stepper-btn"
					aria-label="Menge erhöhen"
					onclick={() => changeQuantity(1)}
				>
					<Plus size={18} />
				</button>
			</div>

			<div class="grams-input-wrap">
				<input
					type="text"
					inputmode="numeric"
					aria-label={`Menge in ${amountUnit}`}
					value={customGramsInput}
					oninput={handleDirectGramsInput}
				/>
				<span class="grams-unit">{amountUnit}</span>
			</div>
		</div>

		<input
			type="range"
			class="grams-slider"
			aria-label="Menge fein einstellen"
			min="0"
			max={sliderMax}
			step={sliderStep}
			value={Math.min(sliderMax, parsedTotalGrams)}
			oninput={handleSliderInput}
		/>
	</div>

	<!-- Ruhige "Dazu gegessen?"-Chips bei Backwaren -->
	{#if showSpreads}
		<div class="control-section">
			<h3 class="control-heading">Dazu gegessen?</h3>
			<div class="spreads-row">
				{#each SPREAD_PRESETS as spread (spread.id)}
					<button
						type="button"
						class="spread-chip"
						onclick={() => addSpread(spread)}
					>
						<span>{spread.label}</span>
						<span class="spread-meta tabular">
							+{formatDecimalDe(calculateUnits(calculateCarbs(spread.grams, spread.khPer100g), unitMode))} {unitMode}
						</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Aktionen -->
	<div class="confirm-actions">
		<button
			type="button"
			class="btn btn-primary full-btn"
			disabled={!canSubmit}
			onclick={addMainEntry}
		>
			Zur Mahlzeit hinzufügen
		</button>
		<div class="secondary-row">
			<button type="button" class="btn btn-secondary secondary-btn" onclick={onNewPhoto}>
				<RotateCcw size={16} />
				<span>Neues Foto</span>
			</button>
			<button type="button" class="btn btn-secondary secondary-btn" onclick={onBack}>
				<span>Zurück</span>
			</button>
		</div>
	</div>
</section>

<style>
	.confirm-step {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	.step-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.back-btn {
		margin-left: -8px;
	}

	.hero-card {
		padding: 22px 20px;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 8px;
	}

	.hero-title-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		max-width: 100%;
	}

	.hero-emoji {
		font-size: 1.7rem;
		line-height: 1;
	}

	.hero-title-text {
		min-width: 0;
		text-align: left;
	}

	.hero-title-text h2 {
		font-size: 1.15rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.hero-variant-sub {
		display: block;
		font-size: 0.82rem;
		color: var(--muted);
	}

	.hero-number-block {
		display: flex;
		align-items: baseline;
		justify-content: center;
		gap: 8px;
		margin-top: 6px;
		color: var(--accent);
	}

	.hero-be-value {
		font-size: clamp(3.4rem, 15vw, 4.4rem);
		font-weight: 700;
		letter-spacing: -0.04em;
		line-height: 1;
	}

	.hero-be-unit {
		font-size: 1.35rem;
		font-weight: 700;
	}

	.hero-be-sub {
		font-size: 0.96rem;
		font-weight: 600;
		color: var(--ink);
	}

	.hero-be-meta {
		font-size: 0.85rem;
		color: var(--muted);
	}

	.control-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.control-heading {
		font-size: 0.82rem;
		font-weight: 700;
		letter-spacing: 0.01em;
		color: var(--muted);
	}

	/* Variants */
	.variants-grid {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.variant-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		width: 100%;
		min-height: 50px;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		background: var(--surface);
		border: 1px solid var(--border);
		text-align: left;
		transition: border-color 120ms ease, background-color 120ms ease;
	}

	.variant-card[aria-checked='true'] {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.variant-main {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.variant-label {
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--ink);
	}

	.variant-note {
		font-size: 0.78rem;
		color: var(--muted);
	}

	.variant-kh {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--muted);
		white-space: nowrap;
	}

	.variant-card[aria-checked='true'] .variant-kh {
		color: var(--accent);
	}

	/* Portions */
	.portions-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
	}

	.portion-btn {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		min-height: 58px;
		padding: 8px 6px;
		border-radius: var(--radius-md);
		background: var(--surface);
		border: 1px solid var(--border);
		transition: border-color 120ms ease, background-color 120ms ease;
	}

	.portion-btn[aria-checked='true'] {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.portion-label {
		font-size: 0.92rem;
		font-weight: 700;
		color: var(--ink);
	}

	.portion-grams {
		font-size: 0.8rem;
		color: var(--muted);
	}

	.portion-btn[aria-checked='true'] .portion-label,
	.portion-btn[aria-checked='true'] .portion-grams {
		color: var(--accent);
	}

	/* Fine controls */
	.fine-controls {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.stepper {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 3px;
		border-radius: var(--radius-md);
		background: var(--surface);
		border: 1px solid var(--border);
	}

	.stepper-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		border-radius: var(--radius-sm);
		color: var(--ink);
	}

	.stepper-btn:hover:not(:disabled) {
		background: var(--surface-subtle);
	}

	.stepper-value {
		min-width: 34px;
		text-align: center;
		font-size: 0.95rem;
		font-weight: 700;
	}

	.grams-input-wrap {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 0 12px;
		min-height: 48px;
		border-radius: var(--radius-md);
		background: var(--surface);
		border: 1px solid var(--border);
	}

	.grams-input-wrap:focus-within {
		border-color: var(--accent);
	}

	.grams-input-wrap input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		text-align: right;
		outline: none;
	}

	.grams-unit {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--muted);
	}

	.grams-slider {
		width: 100%;
		height: 28px;
		accent-color: var(--accent);
		cursor: pointer;
	}

	/* Spreads */
	.spreads-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.spread-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 38px;
		padding: 0 12px;
		border-radius: var(--radius-pill);
		background: var(--surface);
		border: 1px solid var(--border-strong);
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--ink);
	}

	.spread-chip:hover {
		border-color: var(--accent-border);
		background: var(--accent-soft);
		color: var(--accent);
	}

	.spread-meta {
		font-size: 0.78rem;
		color: var(--muted);
	}

	/* Actions */
	.confirm-actions {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 4px;
	}

	.full-btn {
		width: 100%;
	}

	.secondary-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.secondary-btn {
		min-height: 46px;
		font-size: 0.9rem;
	}
</style>
