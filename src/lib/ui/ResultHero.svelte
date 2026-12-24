<script lang="ts">
	import { round1 } from '#lib/core/be/calculator.ts';
	import type { AmountOrigin } from '#lib/core/be/portion.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import type { UnitMode } from '#lib/types/index.ts';

	interface Props {
		/** Null until the user has chosen an amount */
		units: number | null;
		unitMode: UnitMode;
		carbsGrams: number;
		toppingCarbsGrams: number;
		amountLabel: string;
		origin: AmountOrigin;
		/** Based on a portion size instead of a measured amount */
		estimated: boolean;
		/** The value depends on a variant the user has to choose first */
		needsVariant: boolean;
		/** Shown once the amount needs no check any more */
		variantNote?: string;
	}

	let {
		units,
		unitMode,
		carbsGrams,
		toppingCarbsGrams,
		amountLabel,
		origin,
		estimated,
		needsVariant,
		variantNote,
	}: Props = $props();

	const ORIGIN_NOTES: Record<Exclude<AmountOrigin, 'user'>, string> = {
		standard: 'Standardportion. Bitte Menge prüfen.',
		typical: 'Geschätzte Portion. Bitte Menge prüfen.',
		own: 'Deine übliche Portion. Bitte Menge prüfen.',
		label: 'Portion vom Etikett. Bitte Menge prüfen.',
		barcode: 'Portion aus Open Food Facts. Bitte Menge prüfen.',
		none: 'Bitte Menge wählen.',
	};

	let hint = $derived(
		needsVariant ? 'Bitte Sorte wählen.' : origin === 'user' ? variantNote : ORIGIN_NOTES[origin]
	);
</script>

<div class="hero">
	<p class="hero-readout" aria-live="polite" aria-atomic="true">
		{#if estimated}
			<span class="hero-estimate"><span aria-hidden="true">~</span><span class="sr-only">{t('Geschätzt')}</span></span>
		{/if}
		<span class="hero-be-value tabular">{units === null ? '–' : decimal(round1(units))}</span>
		<span class="hero-be-unit">{unitMode}</span>
	</p>
	{#if units !== null}
		<p class="hero-be-sub tabular">
			{estimated ? '~' : ''}{decimal(round1(carbsGrams))} {t('g')} {t('Kohlenhydrate')} · {amountLabel}
			{#if toppingCarbsGrams > 0}({t('inkl.')} +{toppingCarbsGrams} {t('g')} {t('KH')}){/if}
		</p>
	{/if}
	{#if hint}<p class="hero-origin">{t(hint)}</p>{/if}
</div>

<style>
	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		text-align: center;
		color: var(--sheet-text-muted);
	}

	.hero-readout {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: center;
		column-gap: 6px;
		color: var(--sheet-text);
		font-weight: 700;
	}

	.hero-estimate {
		font-size: clamp(1.8rem, 7vw, 2.4rem);
		font-weight: 500;
		color: var(--sheet-text-muted);
	}

	.hero-be-value {
		font-size: clamp(3.2rem, 12vw, 4.5rem);
		letter-spacing: -0.04em;
		line-height: 1;
	}

	.hero-be-unit {
		font-size: clamp(1.35rem, 4.5vw, 1.75rem);
	}

	.hero-be-sub {
		font-size: 0.92rem;
		font-weight: 500;
	}

	.hero-origin {
		font-size: 0.84rem;
	}

	/* Small phones: the amount control stays above the footer */
	@media (max-height: 640px) {
		.hero {
			gap: 0;
		}

		.hero-be-value {
			font-size: 2.4rem;
		}

		.hero-be-sub {
			font-size: 0.84rem;
		}
	}
</style>
