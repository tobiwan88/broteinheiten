<script lang="ts" module>
	export interface RadioOption {
		id: string;
		label: string;
		detail?: string;
	}
</script>

<script lang="ts">
	interface Props {
		label: string;
		options: RadioOption[];
		selectedId: string | null;
		/** 'chips' become one scrollable row on short screens */
		layout?: 'segments' | 'chips';
		onSelect: (id: string) => void;
	}

	let { label, options, selectedId, layout = 'chips', onSelect }: Props = $props();

	const name = $props.id();

	/** Keeps a preselected chip in view when the row scrolls. */
	function revealSelected(node: HTMLElement) {
		if (!selectedId) return;
		const selected = node.querySelector<HTMLElement>('.selected');
		if (selected) node.scrollLeft = selected.offsetLeft - (node.clientWidth - selected.offsetWidth) / 2;
	}
</script>

<!-- Native radios bring arrow keys and one tab stop per group -->
<div class={['options', layout]} role="radiogroup" aria-label={label} {@attach revealSelected}>
	{#each options as option (option.id)}
		<label class={['option', option.id === selectedId && 'selected']}>
			<input
				type="radio"
				{name}
				value={option.id}
				checked={option.id === selectedId}
				onchange={() => onSelect(option.id)}
			/>
			<span class="option-label">{option.label}</span>
			{#if option.detail}<span class="option-detail tabular">{option.detail}</span>{/if}
		</label>
	{/each}
</div>

<style>
	.options {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.segments {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(5rem, 100%), 1fr));
		gap: 4px;
		padding: 4px;
		border: 1px solid var(--sheet-hairline);
		border-radius: 16px;
		background: var(--sheet-surface);
	}

	.option {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 6px 14px;
		border: 1px solid var(--sheet-hairline);
		border-radius: 22px;
		background: var(--sheet-surface);
		font-size: 0.88rem;
		font-weight: 500;
		line-height: 1.25;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.segments .option {
		min-height: 48px;
		padding: 6px 4px;
		border-color: transparent;
		border-radius: 12px;
		background: transparent;
	}

	.option.selected {
		border-color: var(--accent);
		background: #ffffff;
		color: var(--accent);
		font-weight: 600;
	}

	.option:has(:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	@media (max-height: 640px) {
		.chips {
			position: relative;
			flex-wrap: nowrap;
			/* To the sheet's edge, so a cut-off chip shows that the row scrolls */
			margin: 0 -20px;
			padding: 2px 20px;
			overflow-x: auto;
			scrollbar-width: none;
		}

		.chips .option {
			flex-shrink: 0;
			max-width: 80vw;
		}
	}

	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.option-detail {
		font-size: 0.78rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}
</style>
