<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		variant?: 'pill' | 'wide' | 'primary';
		disabled?: boolean;
		onclick: () => void;
		children: Snippet;
	}

	let { variant = 'pill', disabled = false, onclick, children }: Props = $props();
</script>

<button type="button" class={['action', variant]} {disabled} {onclick}>
	{@render children()}
</button>

<style>
	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		max-width: 100%;
		padding: 8px 14px;
		border-radius: 22px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text);
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.25;
		overflow-wrap: anywhere;
		transition: background-color 120ms ease;
	}

	.action:hover {
		background: rgba(27, 35, 38, 0.07);
	}

	.action :global(svg) {
		flex-shrink: 0;
	}

	.wide,
	.primary {
		width: 100%;
		border-radius: 14px;
	}

	.primary,
	.primary:hover {
		min-height: 52px;
		padding: 10px 20px;
		border-radius: 16px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 0.98rem;
		font-weight: 600;
	}

	@media (prefers-reduced-motion: reduce) {
		.action {
			transition: none;
		}
	}
</style>
