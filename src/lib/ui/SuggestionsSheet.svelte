<script lang="ts">
	import type { ScanProblem } from '#lib/core/ml/scanProblem.ts';
	import { isLikelyFood } from '#lib/core/ml/vision.ts';
	import { progressText, t } from '#lib/state/i18n.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import type { FoodCategory, FoodItem } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import NutritionResult from './NutritionResult.svelte';
	import ScanProblemNotice from './ScanProblemNotice.svelte';
	import VisionSuggestions from './VisionSuggestions.svelte';

	interface Props {
		onPickFood: (food: FoodItem, source: 'vision' | 'manual', confidence?: number) => void;
		onOpenBrowse: (category: FoodCategory | 'all') => void;
		onClose: () => void;
	}

	let { onPickFood, onOpenBrowse, onClose }: Props = $props();

	const PROBLEM_TITLES: Record<ScanProblem, string> = {
		offline: 'Keine Verbindung',
		image: 'Bild nicht lesbar',
		failed: 'Nicht erkannt',
		'product-unknown': 'Produkt nicht gefunden',
		'product-incomplete': 'Keine Nährwerte vorhanden',
		'product-implausible': 'Nährwerte widersprüchlich',
		'product-unavailable': 'Produktdaten nicht erreichbar',
	};

	let result = $derived(sessionStore.result);
	let reading = $derived(sessionStore.nutrition);
	let problem = $derived(sessionStore.problem);
	let candidates = $derived(result?.vision ?? []);
	let isFoodLikely = $derived(isLikelyFood(candidates));
	let productName = $derived(result?.barcode?.productName);
	let progress = $derived(sessionStore.progress?.progress);

	let title = $derived.by(() => {
		if (sessionStore.analyzing) return t('Wird erkannt…');
		if (productName) return productName;
		if (problem) return t(PROBLEM_TITLES[problem]);
		if (!reading) return t(isFoodLikely ? 'Was ist das?' : 'Kein Lebensmittel erkannt');
		return t(reading.khPer100g !== undefined ? 'Nährwerte erkannt' : 'Tabelle nicht eindeutig');
	});
	let subtitle = $derived(
		productName && problem ? t(PROBLEM_TITLES[problem]) : result?.barcode?.brands
	);
</script>

<BottomSheet
	variant="docked"
	label={t('Schritt 2: Vorschläge')}
	{title}
	{subtitle}
	closeLabel={t('Vorschläge schließen')}
	maxHeight={sessionStore.labelPhoto ? 'min(92dvh, 820px)' : 'min(64dvh, 560px)'}
	{onClose}
>
	{#if sessionStore.analyzing}
		<div class="loading-box">
			<p class="loading-text tabular" role="status">
				{progressText(sessionStore.progress?.message ?? 'Bild wird analysiert…')}
			</p>
			<div class="progress-track" aria-hidden="true">
				<div
					class={['progress-fill', progress === undefined && 'indeterminate']}
					style:width={progress === undefined
						? '42%'
						: `${Math.min(100, Math.max(8, Math.round(progress * 100)))}%`}
				></div>
			</div>
		</div>
	{:else if sessionStore.error}
		<ScanProblemNotice
			problem={sessionStore.error}
			onRetry={() => void sessionStore.retry()}
			photoLabel={t('Neues Foto aufnehmen')}
			onPhoto={() => sessionStore.reset()}
			onSearch={() => onOpenBrowse('all')}
		/>
	{:else if reading}
		<NutritionResult
			{reading}
			ocr={result?.ocr}
			{onPickFood}
			onSearch={() => onOpenBrowse('all')}
		/>
	{:else if result}
		<VisionSuggestions
			{candidates}
			likely={isFoodLikely}
			{onPickFood}
			{onOpenBrowse}
			onScanLabel={() => void sessionStore.switchMode('label')}
		/>
	{/if}
</BottomSheet>

<style>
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

	@media (prefers-reduced-motion: reduce) {
		.progress-fill {
			transition: none;
		}

		.progress-fill.indeterminate {
			animation: none;
		}
	}
</style>
