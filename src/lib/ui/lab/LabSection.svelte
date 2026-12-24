<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		actionLabel?: string;
		onAction?: () => void;
		children: Snippet;
	}

	let { title, actionLabel, onAction, children }: Props = $props();
</script>

<section>
	<div class="section-head">
		<h3>{title}</h3>
		{#if actionLabel}
			<button type="button" onclick={onAction}>{actionLabel}</button>
		{/if}
	</div>
	{@render children()}
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 8px;
	}

	h3 {
		font-size: 0.76rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--sheet-text-muted);
	}

	button {
		min-height: 44px;
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--accent-strong);
	}
</style>
