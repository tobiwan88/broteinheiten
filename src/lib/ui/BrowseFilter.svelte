<script module lang="ts">
	import type { FoodCategory } from '#lib/types/index.ts';

	export type BrowseTab = 'all' | FoodCategory | 'bls';
</script>

<script lang="ts">
	import Search from 'lucide-svelte/icons/search';
	import X from 'lucide-svelte/icons/x';
	import { t } from '#lib/state/i18n.ts';

	let { tab = $bindable(), query = $bindable() }: { tab: BrowseTab; query: string } = $props();

	const TABS: { id: BrowseTab; label: string }[] = [
		{ id: 'all', label: 'Alle' },
		{ id: 'getraenke', label: 'Getränke' },
		{ id: 'kuchen', label: 'Kaffee & Kuchen' },
		{ id: 'auswaerts', label: 'Auswärts' },
		{ id: 'backwaren', label: 'Backwaren' },
		{ id: 'obst', label: 'Obst' },
		{ id: 'gemuese', label: 'Gemüse' },
		{ id: 'suessigkeiten', label: 'Süßes & Snacks' },
		{ id: 'herzhaft', label: 'Herzhaft' },
		{ id: 'bls', label: 'Datenbank' },
	];
</script>

<div class={['tabs', query && tab === 'all' && 'tabs-idle']} role="tablist" aria-label={t('Kategorien')}>
	{#each TABS as { id, label } (id)}
		<button type="button" role="tab" aria-selected={tab === id} onclick={() => (tab = id)}>
			{t(label)}
		</button>
	{/each}
</div>

<div class="search">
	<Search size={16} aria-hidden="true" />
	<input
		type="search"
		aria-label={t('Lebensmittel oder Getränke suchen')}
		placeholder={t('Suchen…')}
		bind:value={query}
	/>
	{#if query}
		<button type="button" aria-label={t('Suche leeren')} onclick={() => (query = '')}>
			<X size={16} aria-hidden="true" />
		</button>
	{/if}
</div>

<style>
	.tabs {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		scrollbar-width: none;
	}

	/* Small phones: room for the results. A chosen category stays visible. */
	@media (max-height: 640px) {
		.tabs-idle {
			display: none;
		}
	}

	.tabs::-webkit-scrollbar {
		display: none;
	}

	.tabs button {
		flex-shrink: 0;
		min-height: 44px;
		padding: 0 14px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text-muted);
		font-size: 0.84rem;
		font-weight: 500;
		white-space: nowrap;
	}

	.tabs button:focus-visible {
		outline-offset: -3px;
	}

	.tabs [aria-selected='true'] {
		background: var(--sheet-text);
		border-color: var(--sheet-text);
		color: #ffffff;
		font-weight: 600;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 46px;
		padding-left: 12px;
		border-radius: 14px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text-muted);
	}

	.search:focus-within {
		border-color: var(--accent);
		background: #ffffff;
	}

	input {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		border: 0;
		background: transparent;
		font-size: max(16px, 1rem);
		color: var(--sheet-text);
		outline: none;
	}

	input::placeholder {
		color: var(--sheet-text-muted);
	}

	input::-webkit-search-cancel-button {
		display: none;
	}

	.search button {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		color: var(--sheet-text);
	}
</style>
