<script lang="ts">
	import { entryName, formatEntryAmount } from '#lib/state/mealFormat.ts';
	import type { MealEntry } from '#lib/types/index.ts';

	let { entries }: { entries: readonly MealEntry[] } = $props();
</script>

<ul>
	{#each entries as entry (entry.id)}
		<li>
			<span>{entryName(entry)}</span>
			<span class="amount tabular">{formatEntryAmount(entry)}</span>
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 12px;
		padding: 4px 0;
		font-size: 0.88rem;
		overflow-wrap: anywhere;
	}

	.amount {
		color: var(--sheet-text-muted);
	}
</style>
