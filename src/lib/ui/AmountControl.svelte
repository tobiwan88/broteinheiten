<script lang="ts">
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import { stepAmount, type AmountScale } from '#lib/core/be/portion.ts';
	import { t } from '#lib/state/i18n.ts';
	import type { AmountUnit } from '#lib/types/index.ts';

	interface Props {
		/** What the user typed; `amount` is its parsed value, null if empty or invalid */
		text: string;
		amount: number | null;
		unit: AmountUnit;
		scale: AmountScale;
		onText: (text: string) => void;
		onAmount: (amount: number) => void;
	}

	let { text, amount, unit, scale, onText, onAmount }: Props = $props();

	const id = $props.id();

	let invalid = $derived(amount === null && text.trim() !== '');
	let sliderValue = $derived(Math.min(scale.max, Math.max(scale.step, amount ?? 0)));
	let fill = $derived(((sliderValue - scale.step) / (scale.max - scale.step)) * 100);
</script>

<div class="amount-control">
	<div class="amount-row">
		<button
			type="button"
			class="step-circle"
			aria-label={t('Menge verringern')}
			disabled={amount === null || amount <= scale.step}
			onclick={() => onAmount(stepAmount(amount, -scale.step))}
		>
			<Minus size={18} />
		</button>
		<label class="amount-field">
			<span class="sr-only">{t('Menge in')} {t(unit)}</span>
			<input
				type="text"
				class="amount-input tabular"
				inputmode="decimal"
				enterkeyhint="done"
				autocomplete="off"
				placeholder="–"
				value={text}
				aria-invalid={invalid}
				aria-describedby={invalid ? `${id}-error` : undefined}
				oninput={(event) => onText(event.currentTarget.value)}
				onfocus={(event) => event.currentTarget.select()}
				onkeydown={(event) => {
					if (event.key === 'Enter') event.currentTarget.blur();
				}}
			/>
			<span aria-hidden="true">{t(unit)}</span>
		</label>
		<button
			type="button"
			class="step-circle"
			aria-label={t('Menge erhöhen')}
			onclick={() => onAmount(stepAmount(amount, scale.step))}
		>
			<Plus size={18} />
		</button>
	</div>

	{#if invalid}
		<p id="{id}-error" class="amount-error" role="alert">
			{t('Bitte eine Menge bis 5000 eingeben, z. B. 125 oder 12,5.')}
		</p>
	{/if}

	<input
		type="range"
		class="fine-slider"
		aria-label={t('Menge fein einstellen')}
		aria-valuetext={amount === null ? '–' : `${text} ${t(unit)}`}
		min={scale.step}
		max={scale.max}
		step={scale.step}
		value={sliderValue}
		style:--fill="{fill}%"
		oninput={(event) => onAmount(event.currentTarget.valueAsNumber)}
	/>
</div>

<style>
	.amount-control {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.amount-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
	}

	.step-circle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 44px;
		height: 44px;
		border: 1px solid var(--sheet-hairline);
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
	}

	.amount-field {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 0;
		min-height: 44px;
		padding: 0 14px;
		border: 1px solid rgba(27, 35, 38, 0.16);
		border-radius: 14px;
		background: #ffffff;
		font-weight: 600;
		cursor: text;
	}

	.amount-field:focus-within {
		border-color: var(--accent);
		outline: 1px solid var(--accent);
	}

	.amount-field:has([aria-invalid='true']) {
		border-color: var(--danger);
		outline-color: var(--danger);
	}

	.amount-input {
		width: 4.5rem;
		min-width: 0;
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 1.12rem;
		font-weight: 700;
		text-align: right;
		outline: none;
	}

	.amount-error {
		font-size: 0.84rem;
		color: var(--danger);
		text-align: center;
	}

	.fine-slider {
		width: 100%;
		height: 44px;
		margin: 0;
		background: transparent;
		-webkit-appearance: none;
		appearance: none;
		cursor: pointer;
	}

	.fine-slider::-webkit-slider-runnable-track {
		height: 6px;
		border-radius: var(--radius-pill);
		background: linear-gradient(
			to right,
			var(--accent) var(--fill),
			var(--sheet-surface) var(--fill)
		);
	}

	.fine-slider::-webkit-slider-thumb {
		-webkit-appearance: none;
		appearance: none;
		width: 28px;
		height: 28px;
		margin-top: -11px;
		border: 1.5px solid rgba(27, 35, 38, 0.16);
		border-radius: 50%;
		background: #ffffff;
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
		width: 28px;
		height: 28px;
		border: 1.5px solid rgba(27, 35, 38, 0.16);
		border-radius: 50%;
		background: #ffffff;
		box-shadow: 0 2px 6px rgba(27, 35, 38, 0.14);
	}
</style>
