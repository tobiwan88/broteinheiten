<script lang="ts">
	import type { FoodCategory } from '#lib/types/index.ts';

	export type FoodIconKind =
		| 'bakery'
		| 'dish'
		| 'drink'
		| 'fruit'
		| 'vegetable'
		| 'dairy'
		| 'sweet'
		| 'side'
		| 'snack'
		| 'barcode'
		| 'label'
		| 'food';

	interface Props {
		category?: FoodCategory;
		kind?: FoodIconKind;
		size?: number;
		slot?: boolean;
	}

	const CATEGORY_TO_KIND: Record<FoodCategory, FoodIconKind> = {
		backwaren: 'bakery',
		kuchen: 'bakery',
		auswaerts: 'dish',
		herzhaft: 'dish',
		getraenke: 'drink',
		obst: 'fruit',
		gemuese: 'vegetable',
		suessigkeiten: 'sweet',
	};

	let { category, kind, size, slot = false }: Props = $props();

	let resolvedKind = $derived<FoodIconKind>(
		kind ?? (category ? CATEGORY_TO_KIND[category] : 'food')
	);
	let iconSize = $derived(size ?? (slot ? 20 : 18));
</script>

{#snippet glyph(name: FoodIconKind, px: number)}
	<svg
		width={px}
		height={px}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="1.5"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
		class="food-icon-svg"
	>
		{#if name === 'bakery'}
			<path
				d="M4.5 15.5c0-4 3.4-7.5 7.5-7.5s7.5 3.5 7.5 7.5c0 1.4-1.1 2.5-2.5 2.5H7c-1.4 0-2.5-1.1-2.5-2.5Z"
			/>
			<path d="M9.5 8.6 8.2 13M14.5 8.6l1.3 4.4M12 8v3.2" />
		{:else if name === 'dish'}
			<path d="M3.5 16.5h17" />
			<path d="M5 16.5a7 7 0 0 1 14 0" />
			<path d="M12 9.5V7.5" />
			<circle cx="12" cy="6.5" r="1" />
		{:else if name === 'drink'}
			<path d="M7 6h10l-1.3 12.2a1.8 1.8 0 0 1-1.8 1.6h-3.8a1.8 1.8 0 0 1-1.8-1.6L7 6Z" />
			<path d="M7.6 11h8.8" />
			<path d="M14.5 3.5 12.5 11" />
		{:else if name === 'fruit'}
			<path
				d="M12 7.5c-1.4-1.1-3.8-1.1-5.2.8-1.7 2.2-1.4 6.6.6 9.2 1.2 1.6 2.8 2.2 4.6 1.5 1.8.7 3.4.1 4.6-1.5 2-2.6 2.3-7 .6-9.2-1.4-1.9-3.8-1.9-5.2-.8Z"
			/>
			<path d="M12 7.5c.1-1.7.8-2.9 2.2-3.5" />
			<path d="M12.3 5.2c1.4-.9 3-.8 4.2-.1-.9 1.2-2.4 1.6-3.9 1.1" />
		{:else if name === 'vegetable'}
			<path
				d="M14.8 9.2c-1.2-1.2-3.1-1.2-4.3 0L5.3 17.5a1.2 1.2 0 0 0 1.6 1.6l8.3-5.2c1.1-1.2 1-3.3-.4-4.7Z"
			/>
			<path d="M14.8 9.2 18.5 5.5" />
			<path d="M15.6 5.2c.2 1.6 0 2.8-.8 4M18.8 8.4c-1.6-.2-2.8 0-4 .8" />
			<path d="M9.6 12.8 11.4 14.6M7.6 15.6l1.2 1.2" />
		{:else if name === 'dairy'}
			<path d="M8 8.5h8v10.5a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V8.5Z" />
			<path d="M8 8.5 10 4.5h4l2 4" />
			<path d="M8 13.5h8" />
		{:else if name === 'sweet'}
			<circle cx="12" cy="12" r="3" />
			<path d="M9.4 10.6 5.8 8.5c-.6-.3-1.3.1-1.3.8v5.4c0 .7.7 1.1 1.3.8l3.6-2.1" />
			<path d="M14.6 10.6 18.2 8.5c.6-.3 1.3.1 1.3.8v5.4c0 .7-.7 1.1-1.3.8l-3.6-2.1" />
		{:else if name === 'side'}
			<path d="M4.5 12.5h15a7.5 7.5 0 0 1-15 0Z" />
			<path d="M9 20h6" />
			<path d="M7 12.5c0-2.1 2.2-3.5 5-3.5s5 1.4 5 3.5" />
			<path d="M9.5 6.2v1.2M12 5.3v1.2M14.5 6.2v1.2" />
		{:else if name === 'snack'}
			<path d="M18.8 12.2a6.8 6.8 0 1 1-7-7 2.6 2.6 0 0 0 3.2 3.3 2.6 2.6 0 0 0 3.8 3.7Z" />
			<path d="M9.5 10.8h.01M10.2 14.8h.01M14.2 14h.01" stroke-width="2" />
		{:else if name === 'barcode'}
			<path d="M4.5 6v12M8.2 6v12M11.8 6v9M15.2 6v12M19.5 6v12" />
			<path d="M11.8 17.8v.2" />
		{:else if name === 'label'}
			<rect x="5" y="4" width="14" height="16" rx="2.5" />
			<path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4.5" />
		{:else}
			<path d="M7.5 4.5v6a2 2 0 0 0 4 0v-6" />
			<path d="M9.5 4.5v15" />
			<path d="M16.5 4.5v15" />
			<path d="M16.5 4.5c2 1.2 2.5 4.2 2.5 6.5h-2.5" />
		{/if}
	</svg>
{/snippet}

{#if slot}
	<span class="food-icon-slot" aria-hidden="true">
		{@render glyph(resolvedKind, iconSize)}
	</span>
{:else}
	{@render glyph(resolvedKind, iconSize)}
{/if}

<style>
	.food-icon-slot {
		width: 40px;
		height: 40px;
		border-radius: var(--radius-slot, 10px);
		background: rgba(27, 35, 38, 0.06);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		color: inherit;
	}

	.food-icon-svg {
		display: block;
		flex-shrink: 0;
	}
</style>
