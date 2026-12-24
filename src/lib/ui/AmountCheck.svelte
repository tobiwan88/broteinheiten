<script lang="ts">
	import { t } from '#lib/state/i18n.ts';

	interface Props {
		/** The amount and what it adds up to */
		amount: string;
		onChange: () => void;
		onKeep: () => void;
	}

	let { amount, onChange, onKeep }: Props = $props();

	const id = $props.id();

	function focus(node: HTMLElement) {
		node.focus({ preventScroll: true });
	}
</script>

<div class="check" role="alertdialog" aria-labelledby="{id}-text">
	<p id="{id}-text">
		{t('Ungewöhnlich große Menge')}: <strong class="tabular">{amount}</strong>. {t('Stimmt das?')}
	</p>
	<div class="actions">
		<button type="button" class="keep" onclick={onKeep}>{t('Ja, stimmt')}</button>
		<!-- Where the confirm button was, so a double tap changes nothing -->
		<button type="button" class="change" onclick={onChange} {@attach focus}>{t('Menge ändern')}</button>
	</div>
</div>

<style>
	.check {
		display: flex;
		flex-direction: column;
		gap: 10px;
		font-size: 0.92rem;
	}

	strong {
		font-weight: 700;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	button {
		flex: 1 1 auto;
		min-height: 48px;
		padding: 8px 16px;
		border-radius: 14px;
		font-weight: 600;
	}

	.keep {
		border: 1px solid var(--sheet-hairline);
		background: var(--sheet-surface);
	}

	.change {
		background: var(--accent);
		color: var(--accent-text);
	}
</style>
