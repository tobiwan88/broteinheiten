<script lang="ts">
	import { t, decimal, itemCount } from '#lib/state/i18n.ts';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import CircleCheck from 'lucide-svelte/icons/circle-check';
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import {
		calculateBE,
		calculateCarbs,
		calculateKE,
		calculateUnits,
		getDefaultPortion,
	} from '#lib/core/be/calculator.ts';
	import { createMealEntryId, mealStore } from '#lib/state/meal.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { ConfirmationSubject, MealEntry } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		subject: ConfirmationSubject;
		onConfirm: (entry: MealEntry) => void;
		onAddMore: () => void;
		onOpenMeal: () => void;
		onBack?: () => void;
	}

	interface BakeryModifier {
		id: string;
		label: string;
		shortName: string;
		extraKhGrams: number;
		hint: string;
		fatNote?: boolean;
	}

	const BAKERY_MODIFIER_IDS = new Set([
		'broetchen',
		'scheibe-brot',
		'croissant',
		'laugenbrezel',
		'waffel',
		'pfannkuchen',
		'borodinski-brot',
	]);

	const BAKERY_MODIFIERS: BakeryModifier[] = [
		{
			id: 'mod-butter',
			label: '+ Butter',
			shortName: 'Butter',
			extraKhGrams: 0,
			hint: '0 g KH',
			fatNote: true,
		},
		{
			id: 'mod-marmelade',
			label: '+ Marmelade / Honig',
			shortName: 'Marmelade / Honig',
			extraKhGrams: 10,
			hint: '+10 g KH',
		},
		{
			id: 'mod-nutella',
			label: '+ Nutella',
			shortName: 'Nutella',
			extraKhGrams: 11,
			hint: '+11 g KH',
		},
	];

	const SLIDER_TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

	let { subject, onConfirm, onAddMore, onOpenMeal, onBack }: Props = $props();

	let unitMode = $derived(settingsStore.unitMode);
	let isFood = $derived(subject.kind === 'food');
	let isLiquid = $derived(
		subject.kind === 'food' ? Boolean(subject.food.isLiquid) : Boolean(subject.isLiquid)
	);
	let amountUnit = $derived(isLiquid ? 'ml' : 'g');
	let title = $derived(subject.kind === 'food' ? subject.food.nameDe : subject.name);
	let displayTitle = $derived(
		subject.source === 'barcode' || (subject.kind === 'food' && subject.food.id.startsWith('custom-'))
			? title
			: t(title)
	);

	let variants = $derived(subject.kind === 'food' ? (subject.food.variants ?? []) : []);
	let selectedVariantId = $state<string | null>(null);
	let selectedPortionLabel = $state<string>('Mittel');
	let baseGrams = $state<number>(100);
	let customGramsInput = $state<string>('100');
	let selectedModifierIds = $state<string[]>([]);
	let editingGrams = $state<boolean>(false);

	let portions = $derived.by(() => {
		if (subject.kind === 'food') {
			return subject.food.portions;
		}
		const base =
			subject.servingGrams && subject.servingGrams > 0 ? Math.round(subject.servingGrams) : 100;
		return [
			{ label: 'Klein', grams: Math.max(10, Math.round(base * 0.5)) },
			{ label: 'Mittel', grams: base },
			{ label: 'Groß', grams: Math.round(base * 1.5) },
		];
	});

	$effect(() => {
		if (subject.kind === 'food') {
			const defaultPortion = getDefaultPortion(subject.food);
			selectedVariantId = null;
			selectedPortionLabel = defaultPortion.label;
			baseGrams = defaultPortion.grams;
			customGramsInput = String(defaultPortion.grams);
		} else {
			const defaultGrams =
				subject.servingGrams && subject.servingGrams > 0 ? Math.round(subject.servingGrams) : 100;
			selectedVariantId = null;
			selectedPortionLabel = 'Mittel';
			baseGrams = defaultGrams;
			customGramsInput = String(defaultGrams);
		}
		selectedModifierIds = [];
		editingGrams = false;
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

	let showBakeryModifiers = $derived(
		subject.kind === 'food' &&
			(BAKERY_MODIFIER_IDS.has(subject.food.id) || subject.food.category === 'backwaren')
	);

	let activeModifiers = $derived(
		showBakeryModifiers
			? BAKERY_MODIFIERS.filter((mod) => selectedModifierIds.includes(mod.id))
			: []
	);

	let hasButterModifier = $derived(activeModifiers.some((mod) => mod.fatNote));

	let baseCarbsGrams = $derived(calculateCarbs(parsedTotalGrams, activeKhPer100g));
	let modifierCarbsGrams = $derived(
		activeModifiers.reduce((sum, mod) => sum + mod.extraKhGrams, 0)
	);
	let totalCarbsGrams = $derived(Math.round((baseCarbsGrams + modifierCarbsGrams) * 10) / 10);
	let beValue = $derived(calculateBE(totalCarbsGrams));
	let keValue = $derived(calculateKE(totalCarbsGrams));
	let displayUnits = $derived(calculateUnits(totalCarbsGrams, unitMode));
	let canSubmit = $derived(parsedTotalGrams > 0);

	let maxPortionGrams = $derived(Math.max(...portions.map((p) => p.grams), 10));
	let sliderStep = $derived(isLiquid ? 10 : baseGrams < 30 ? 1 : 5);
	let sliderMax = $derived.by(() => {
		const raw = isLiquid
			? Math.max(500, Math.round((maxPortionGrams * 2) / 10) * 10)
			: maxPortionGrams <= 30
				? Math.max(60, Math.ceil((maxPortionGrams * 3) / 5) * 5)
				: maxPortionGrams <= 100
					? Math.max(200, Math.round((maxPortionGrams * 2.5) / 10) * 10)
					: Math.max(400, Math.round((maxPortionGrams * 2.2) / 10) * 10);
		return Math.max(raw, Math.ceil(parsedTotalGrams / sliderStep) * sliderStep);
	});
	let sliderValue = $derived(Math.min(sliderMax, Math.max(0, parsedTotalGrams)));
	let sliderPct = $derived(sliderMax > 0 ? Math.min(100, Math.max(0, (sliderValue / sliderMax) * 100)) : 0);
	let badgePct = $derived(Math.min(88, Math.max(12, sliderPct)));

	let mealTotalUnits = $derived(unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe);
	let mealCountLabel = $derived(itemCount(mealStore.count));

	function syncLabelForGrams(grams: number) {
		const exact = portions.find((p) => p.grams === grams);
		selectedPortionLabel = exact ? exact.label : '';
	}

	function selectPortion(label: string, grams: number) {
		selectedPortionLabel = label;
		baseGrams = grams;
		customGramsInput = String(grams);
		editingGrams = false;
	}

	function stepGrams(delta: number) {
		const next = Math.min(Math.max(sliderMax, 2000), Math.max(0, parsedTotalGrams + delta));
		customGramsInput = String(Math.round(next));
		syncLabelForGrams(Math.round(next));
		editingGrams = false;
	}

	function handleSliderInput(event: Event) {
		const value = Number((event.currentTarget as HTMLInputElement).value);
		if (!Number.isFinite(value)) return;
		const rounded = Math.round(value);
		customGramsInput = String(rounded);
		syncLabelForGrams(rounded);
	}

	function handleDirectGramsInput(event: Event) {
		const raw = (event.currentTarget as HTMLInputElement).value;
		customGramsInput = raw;
		const cleaned = raw.trim().replace(',', '.');
		const num = Number(cleaned);
		if (Number.isFinite(num) && num > 0) {
			syncLabelForGrams(Math.round(num));
		} else {
			selectedPortionLabel = '';
		}
	}

	function toggleModifier(id: string) {
		if (selectedModifierIds.includes(id)) {
			selectedModifierIds = selectedModifierIds.filter((item) => item !== id);
		} else {
			selectedModifierIds = [...selectedModifierIds, id];
		}
	}

	let inlineInputEl = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (editingGrams && inlineInputEl) {
			inlineInputEl.focus();
			inlineInputEl.select();
		}
	});

	function handleConfirm() {
		if (!canSubmit) return;
		const labelParts: string[] = [];
		if (activeVariant) labelParts.push(activeVariant.label);
		if (activeModifiers.length > 0) {
			labelParts.push(...activeModifiers.map((m) => `+ ${m.shortName}`));
		}
		const combinedVariantLabel = labelParts.length > 0 ? labelParts.join(' · ') : undefined;

		const entry: MealEntry = {
			id: createMealEntryId(),
			timestamp: new Date().toISOString(),
			name: title,
			source: subject.source,
			grams: parsedTotalGrams,
			khPer100g: activeKhPer100g,
			sugarPer100g: activeSugarPer100g,
			carbsGrams: totalCarbsGrams,
			be: beValue,
			ke: keValue,
			...(subject.kind === 'food' ? { foodId: subject.food.id } : {}),
			...(activeVariant ? { variantId: activeVariant.id } : {}),
			...(combinedVariantLabel ? { variantLabel: combinedVariantLabel } : {}),
			...(selectedPortionLabel ? { portionLabel: selectedPortionLabel } : {}),
			...(subject.kind === 'nutrition' && subject.barcode ? { barcode: subject.barcode } : {}),
			...(subject.kind === 'food' && subject.confidence !== undefined
				? { confidence: subject.confidence }
				: {}),
		};
		onConfirm(entry);
	}
</script>

<BottomSheet
	variant="docked"
	label={t('Schritt 3: Ergebnis bestätigen')}
	maxHeight="min(76dvh, 660px)"
	onClose={onAddMore}
>
	{#snippet header()}
		<div class="title-cluster">
			{#if onBack}
				<button type="button" class="back-btn" aria-label={t('Zurück')} onclick={onBack}>
					<ArrowLeft size={17} />
				</button>
			{/if}
			<span class="title-icon" aria-hidden="true">
				{#if subject.kind === 'food'}
					<FoodIcon category={subject.food.category} size={18} />
				{:else}
					<FoodIcon kind={subject.source === 'barcode' ? 'barcode' : 'label'} size={18} />
				{/if}
			</span>
			<h2 class="food-title">{displayTitle}</h2>
		</div>
		<span class="kh-meta tabular">{decimal(activeKhPer100g)} g / 100 {amountUnit}</span>
	{/snippet}

	<!-- Hero BE / KE -->
	<div class="hero-block">
		<div class="hero-row">
			<div class="hero-readout">
				<span class="hero-be-value tabular">{decimal(displayUnits)}</span>
				<span class="hero-be-unit">{unitMode}</span>
			</div>

			<div class="unit-switch" role="radiogroup" aria-label={t('Einheit wählen')}>
				<button
					type="button"
					role="radio"
					class="unit-pill"
					aria-checked={unitMode === 'BE'}
					onclick={() => settingsStore.setUnitMode('BE')}
				>
					BE
				</button>
				<button
					type="button"
					role="radio"
					class="unit-pill"
					aria-checked={unitMode === 'KE'}
					onclick={() => settingsStore.setUnitMode('KE')}
				>
					KE
				</button>
			</div>
		</div>

		<p class="hero-be-sub tabular">
			{decimal(totalCarbsGrams)} g {t('Kohlenhydrate')} · ~{parsedTotalGrams} {amountUnit}{#if modifierCarbsGrams > 0} <span>({t('inkl.')} +{modifierCarbsGrams} g {t('KH')})</span>{/if}
		</p>
	</div>

	<!-- Portions Segmented Control -->
	<div class="control-block">
		<div class="portion-segmented" role="radiogroup" aria-label={t('Portionsgröße')}>
			{#each portions as portion (portion.label)}
				<button
					type="button"
					role="radio"
					class="portion-seg"
					aria-checked={selectedPortionLabel === portion.label}
					onclick={() => selectPortion(portion.label, portion.grams)}
				>
					<span class="seg-label">{t(portion.label)}</span>
					<span class="seg-grams tabular">({portion.grams} {amountUnit})</span>
				</button>
			{/each}
		</div>
	</div>

	<!-- Fine Slider with badge, ticks & steppers -->
	<div class="control-block slider-block">
		<div class="badge-lane">
			{#if editingGrams}
				<div class="inline-edit-wrap" style:left={`${badgePct}%`}>
					<input
						type="text"
						inputmode="decimal"
						class="inline-grams-input tabular"
						aria-label={`${t('Menge in')} ${amountUnit}`}
						value={customGramsInput}
						bind:this={inlineInputEl}
						oninput={handleDirectGramsInput}
						onblur={() => (editingGrams = false)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === 'Escape') {
								e.stopPropagation();
								editingGrams = false;
							}
						}}
					/>
					<span class="inline-grams-unit">{amountUnit}</span>
				</div>
			{:else}
				<button
					type="button"
					class="thumb-badge tabular"
					style:left={`${badgePct}%`}
					aria-label={settingsStore.language === 'de' ? `Menge ${parsedTotalGrams} ${amountUnit} direkt eingeben` : `${t('Menge direkt eingeben')} (${parsedTotalGrams} ${amountUnit})`}
					onclick={() => (editingGrams = true)}
				>
					{parsedTotalGrams} {amountUnit}
				</button>
			{/if}
		</div>

		<div class="slider-row">
			<button
				type="button"
				class="step-circle"
				aria-label={t('Menge verringern')}
				disabled={parsedTotalGrams <= 0}
				onclick={() => stepGrams(-sliderStep)}
			>
				<Minus size={18} />
			</button>

			<div class="slider-track-shell">
				<div class="slider-ticks" aria-hidden="true">
					{#each SLIDER_TICKS as tick (tick)}
						<span class={['tick', tick % 5 === 0 && 'major']}></span>
					{/each}
				</div>
				<input
					type="range"
					class="fine-slider"
					aria-label={t('Menge fein einstellen')}
					min="0"
					max={sliderMax}
					step={sliderStep}
					value={sliderValue}
					style:--fill={`${sliderPct}%`}
					oninput={handleSliderInput}
				/>
			</div>

			<button
				type="button"
				class="step-circle"
				aria-label={t('Menge erhöhen')}
				onclick={() => stepGrams(sliderStep)}
			>
				<Plus size={18} />
			</button>
		</div>
	</div>

	<!-- Context chips: Variants -->
	{#if isFood && variants.length > 0}
		<div class="control-block">
			<h3 class="block-label">
				{subject.kind === 'food' && subject.food.variantPromptDe
					? t(subject.food.variantPromptDe)
					: t('Variante')}
			</h3>
			<div class="chip-row" role="radiogroup" aria-label={t('Variante wählen')}>
				{#each variants as variant (variant.id)}
					<button
						type="button"
						role="radio"
						class="context-chip"
						aria-checked={selectedVariantId === variant.id}
						onclick={() => (selectedVariantId = variant.id)}
					>
						<span>{t(variant.label)}</span>
					</button>
				{/each}
			</div>
			{#if activeVariant?.note}
				<p class="context-note">{t(activeVariant.note)}</p>
			{/if}
		</div>
	{/if}

	<!-- Context chips: Bakery modifiers -->
	{#if showBakeryModifiers}
		<div class="control-block">
			<h3 class="block-label">{t('Belag / dazu')}</h3>
			<div class="chip-row" role="group" aria-label={t('Belag hinzufügen')}>
				{#each BAKERY_MODIFIERS as mod (mod.id)}
					<button
						type="button"
						class="context-chip modifier-chip"
						aria-pressed={selectedModifierIds.includes(mod.id)}
						onclick={() => toggleModifier(mod.id)}
					>
						<span>{t(mod.label)}</span>
						<span class="chip-hint tabular">{mod.hint.replace('KH', t('KH'))}</span>
					</button>
				{/each}
			</div>
			{#if hasButterModifier}
				<p class="context-note">{t('Butter hat 0 g KH, Fett verzögert den Anstieg leicht.')}</p>
			{/if}
		</div>
	{/if}

	{#snippet footer()}
		<button
			type="button"
			class="confirm-cta tabular"
			disabled={!canSubmit}
			onclick={handleConfirm}
		>
			<CircleCheck size={19} />
			<span>{t('Bestätigen')} · {decimal(displayUnits)} {unitMode}</span>
		</button>

		<div class="footer-links">
			<button type="button" class="footer-link tabular" onclick={onOpenMeal}>
				{t('Mahlzeit')}: {decimal(mealTotalUnits)} {unitMode} ({mealCountLabel})
			</button>
			<button type="button" class="footer-link cancel-link" onclick={onAddMore}>
				Abbrechen
			</button>
		</div>
	{/snippet}
</BottomSheet>

<style>
	.title-cluster {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		flex: 1;
	}

	.back-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		margin-left: -6px;
		border-radius: var(--radius-pill);
		color: var(--sheet-text-muted);
		flex-shrink: 0;
	}

	.back-btn:hover {
		background: var(--sheet-surface);
		color: var(--sheet-text);
	}

	.title-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--sheet-text-muted);
		flex-shrink: 0;
	}

	.food-title {
		font-size: 1.06rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--sheet-text);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.kh-meta {
		font-size: 0.78rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
		background: var(--sheet-surface);
		padding: 4px 9px;
		border-radius: var(--radius-pill);
		white-space: nowrap;
		flex-shrink: 0;
	}

	/* Hero block */
	.hero-block {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 6px;
		padding: 2px 0;
	}

	.hero-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 14px;
		flex-wrap: wrap;
	}

	.hero-readout {
		display: inline-flex;
		align-items: baseline;
		gap: 7px;
		color: var(--sheet-text);
	}

	.hero-be-value {
		font-size: clamp(3.2rem, 12vw, 4.5rem);
		font-weight: 700;
		letter-spacing: -0.04em;
		line-height: 0.96;
		color: var(--sheet-text);
	}

	.hero-be-unit {
		font-size: clamp(1.35rem, 4.5vw, 1.75rem);
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--sheet-text);
	}

	.unit-switch {
		display: inline-flex;
		align-items: center;
		padding: 3px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		gap: 2px;
	}

	.unit-pill {
		min-height: 30px;
		padding: 0 10px;
		border-radius: var(--radius-pill);
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
		transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
	}

	.unit-pill[aria-checked='true'] {
		background: #ffffff;
		color: var(--sheet-text);
		box-shadow: 0 1px 3px rgba(27, 35, 38, 0.09);
	}

	.hero-be-sub {
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.control-block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.block-label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
		letter-spacing: 0.01em;
	}

	/* Portions Segmented Control */
	.portion-segmented {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		padding: 4px;
		gap: 4px;
		border-radius: 16px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
	}

	.portion-seg {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		min-height: 48px;
		padding: 6px 4px;
		border-radius: 12px;
		color: var(--sheet-text-muted);
		transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
		gap: 1px;
	}

	.portion-seg[aria-checked='true'] {
		background: #ffffff;
		color: var(--sheet-text);
		box-shadow: 0 1px 3px rgba(27, 35, 38, 0.08);
	}

	.seg-label {
		font-size: 0.88rem;
		font-weight: 600;
		line-height: 1.2;
	}

	.seg-grams {
		font-size: 0.74rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	/* Slider + floating badge + steppers */
	.slider-block {
		gap: 6px;
	}

	.badge-lane {
		position: relative;
		height: 30px;
		margin: 0 54px;
	}

	.thumb-badge {
		position: absolute;
		top: 50%;
		transform: translate(-50%, -50%);
		padding: 3px 10px;
		border-radius: var(--radius-pill);
		background: #ffffff;
		border: 1px solid rgba(27, 35, 38, 0.1);
		box-shadow: 0 1px 3px rgba(27, 35, 38, 0.07);
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--sheet-text);
		white-space: nowrap;
	}

	.inline-edit-wrap {
		position: absolute;
		top: 50%;
		transform: translate(-50%, -50%);
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 0 8px;
		height: 32px;
		border-radius: var(--radius-pill);
		background: #ffffff;
		border: 1.5px solid var(--accent);
		box-shadow: 0 2px 8px rgba(27, 35, 38, 0.1);
		z-index: 2;
	}

	.inline-grams-input {
		width: 56px;
		border: 0;
		background: transparent;
		font-size: 16px;
		font-weight: 700;
		color: var(--sheet-text);
		text-align: right;
		outline: none;
	}

	.inline-grams-unit {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.slider-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.step-circle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text);
		flex-shrink: 0;
		transition: background-color 120ms ease, transform 90ms ease;
	}

	.step-circle:active:not(:disabled) {
		transform: scale(0.95);
	}

	.slider-track-shell {
		position: relative;
		flex: 1;
		height: 44px;
		display: flex;
		align-items: center;
	}

	.slider-ticks {
		position: absolute;
		inset: 0 11px;
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		padding-bottom: 3px;
		pointer-events: none;
	}

	.tick {
		width: 1px;
		height: 5px;
		background: rgba(27, 35, 38, 0.16);
		border-radius: 1px;
	}

	.tick.major {
		height: 8px;
		background: rgba(27, 35, 38, 0.28);
	}

	.fine-slider {
		position: relative;
		z-index: 1;
		width: 100%;
		height: 36px;
		margin: 0;
		background: transparent;
		-webkit-appearance: none;
		appearance: none;
		cursor: pointer;
	}

	.fine-slider:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
		border-radius: 8px;
	}

	.fine-slider::-webkit-slider-runnable-track {
		height: 6px;
		border-radius: var(--radius-pill);
		background: linear-gradient(
			to right,
			var(--accent) 0%,
			var(--accent) var(--fill, 50%),
			var(--sheet-surface) var(--fill, 50%),
			var(--sheet-surface) 100%
		);
	}

	.fine-slider::-webkit-slider-thumb {
		-webkit-appearance: none;
		appearance: none;
		width: 26px;
		height: 26px;
		margin-top: -10px;
		border-radius: 50%;
		background: #ffffff;
		border: 1.5px solid rgba(27, 35, 38, 0.16);
		box-shadow: 0 2px 6px rgba(27, 35, 38, 0.14);
	}

	.fine-slider::-moz-range-track {
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
	}

	.fine-slider::-moz-range-progress {
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--accent);
	}

	.fine-slider::-moz-range-thumb {
		width: 26px;
		height: 26px;
		border-radius: 50%;
		background: #ffffff;
		border: 1.5px solid rgba(27, 35, 38, 0.16);
		box-shadow: 0 2px 6px rgba(27, 35, 38, 0.14);
	}

	/* Context chips (variants & bakery modifiers) */
	.chip-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.context-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 38px;
		padding: 0 13px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		font-size: 0.84rem;
		font-weight: 500;
		color: var(--sheet-text);
		transition: background-color 130ms ease, border-color 130ms ease, color 130ms ease;
	}

	.context-chip[aria-checked='true'],
	.context-chip[aria-pressed='true'] {
		background: #ffffff;
		border-color: var(--accent);
		color: var(--accent);
		font-weight: 600;
		box-shadow: 0 1px 2px rgba(27, 35, 38, 0.06);
	}

	.chip-hint {
		font-size: 0.74rem;
		color: var(--sheet-text-muted);
	}

	.context-chip[aria-pressed='true'] .chip-hint {
		color: var(--accent);
	}

	.context-note {
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
	}

	/* Footer controls */
	.confirm-cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		width: 100%;
		min-height: 54px;
		padding: 0 20px;
		border-radius: 16px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 1rem;
		font-weight: 600;
		letter-spacing: -0.01em;
		transition: opacity 120ms ease, transform 90ms ease;
	}

	.confirm-cta:active:not(:disabled) {
		transform: scale(0.985);
	}

	.footer-links {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.footer-link {
		min-height: 32px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
		white-space: nowrap;
	}

	.footer-link:hover {
		color: var(--sheet-text);
	}

	.cancel-link {
		font-weight: 600;
		color: var(--sheet-text);
	}

	@media (prefers-reduced-motion: reduce) {
		.unit-pill,
		.portion-seg,
		.step-circle,
		.context-chip,
		.confirm-cta {
			transition: none;
		}
	}
</style>
