<script module lang="ts">
	export type { BrowseTab } from './BrowseFilter.svelte';
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import Plus from 'lucide-svelte/icons/plus';
	import {
		blsEntryToFoodItem,
		findBlsEntryById,
		loadBlsCatalog,
		type BlsCatalogEntry,
	} from '#lib/core/catalog/bls.ts';
	import { needsRawLabel } from '#lib/core/catalog/everyday.ts';
	import { FOOD_MAP, getFoodsByPacks } from '#lib/core/catalog/foods.ts';
	import { scoreFuzzyMatch } from '#lib/core/catalog/fuzzy.ts';
	import { searchFoods, warmUpSearch } from '#lib/core/catalog/search.ts';
	import {
		customFoodsStore,
		customFoodToFoodItem,
		type CustomFoodEntry,
	} from '#lib/state/customFoods.svelte.ts';
	import { favoritesStore, type FavoriteEntry } from '#lib/state/favorites.svelte.ts';
	import { t } from '#lib/state/i18n.ts';
	import { savedMealsStore } from '#lib/state/savedMeals.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { FoodItem } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import BrowseFilter, { type BrowseTab } from './BrowseFilter.svelte';
	import CarbsForm from './CarbsForm.svelte';
	import CustomFoodForm from './CustomFoodForm.svelte';
	import DeletableRow from './DeletableRow.svelte';
	import BrowseRow from './BrowseRow.svelte';
	import StorageNotice from './StorageNotice.svelte';

	interface Props {
		open: boolean;
		initialTab?: BrowseTab;
		/** Keeps tab and query of the last visit */
		resume?: boolean;
		onClose: () => void;
		onPickFood: (food: FoodItem, variantId?: string | null) => void;
		/** Called after carbs were added to the meal without a food */
		onOpenMeal?: () => void;
		savedMeals?: Snippet;
	}

	type Form = { kind: 'carbs' } | { kind: 'food'; food: CustomFoodEntry | null };

	const BLS_SOURCE = 'Max Rubner-Institut, BLS 4.0, CC BY 4.0';
	const SEARCH_DELAY_MS = 100;

	let { open, initialTab = 'all', resume = false, onClose, onPickFood, onOpenMeal, savedMeals }: Props = $props();

	let activeTab = $state<BrowseTab>('all');
	let input = $state('');
	/** Follows `input` with a short delay, so fast typing is not slowed down by searching. */
	let query = $state('');
	let form = $state.raw<Form | null>(null);
	let blsEntries = $state.raw<BlsCatalogEntry[]>([]);
	let blsLoading = $state(false);

	let dialogTitle = $derived(
		activeTab === 'getraenke' ? t('Getränk wählen') : t('Lebensmittel suchen')
	);
	let title = $derived(
		form === null
			? dialogTitle
			: t(form.kind === 'carbs' ? 'KH direkt eingeben' : 'Eigenes Lebensmittel')
	);

	$effect(() => {
		form = null;
		if (!open || untrack(() => resume)) return;
		activeTab = initialTab;
		input = '';
	});

	$effect(() => {
		const next = input.trim();
		const timer = setTimeout(() => (query = next), next ? SEARCH_DELAY_MS : 0);
		return () => clearTimeout(timer);
	});

	// Separate and untracked: a finished or failed load must neither reset the
	// sheet (losing form input) nor retry until the sheet is opened again.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			if (blsEntries.length > 0 || blsLoading) return;
			blsLoading = true;
			void loadBlsCatalog()
				.then((entries) => {
					blsEntries = entries;
					void warmUpSearch(entries);
				})
				.finally(() => (blsLoading = false));
		});
	});

	let hits = $derived.by(() => {
		const onlyBls = activeTab === 'bls';
		return searchFoods({
			query,
			curated: onlyBls ? [] : getFoodsByPacks(settingsStore.enabledPacks),
			bls: onlyBls || query.length >= 2 ? blsEntries : [],
			category: activeTab === 'bls' ? 'all' : activeTab,
			blsLimit: onlyBls ? 50 : 25,
			translate: t,
			english: settingsStore.language === 'en',
		});
	});

	let customFoods = $derived.by(() => {
		if (activeTab !== 'all') return [];
		return customFoodsStore.entries
			.map((entry) => ({ entry, score: scoreFuzzyMatch(query, entry.name) }))
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score)
			.map(({ entry }) => entry);
	});

	let favorites = $derived.by(() => {
		if (query || activeTab === 'bls') return [];
		return favoritesStore.top.filter(({ category }) => activeTab === 'all' || category === activeTab);
	});
	let unreadable = $derived(
		[customFoodsStore, savedMealsStore, favoritesStore].some((store) => store.persistError === 'load')
	);

	function favoriteToFoodItem(favorite: FavoriteEntry): FoodItem {
		const curated = FOOD_MAP[favorite.id];
		if (curated) return curated;
		const entry = findBlsEntryById(blsEntries, favorite.id);
		if (entry) return blsEntryToFoodItem(entry);
		return {
			id: favorite.id,
			nameDe: favorite.name,
			nameEn: favorite.nameEn,
			pack: 'de-core',
			category: favorite.category,
			khPer100g: favorite.carbsPer100g,
			promptsEn: [],
			portions: [{ label: 'Mittel', grams: favorite.defaultGrams }],
			visionEnabled: false,
			isLiquid: favorite.isLiquid,
		};
	}

	function handleSaved(entry: CustomFoodEntry) {
		const isNew = form?.kind === 'food' && form.food === null;
		form = null;
		if (isNew) onPickFood(customFoodToFoodItem(entry));
	}
</script>

<BottomSheet
	{open}
	variant="modal"
	label={dialogTitle}
	{title}
	closeLabel={t('Suche schließen')}
	height={form ? undefined : query ? 'min(92dvh, 660px)' : 'min(80dvh, 660px)'}
	compactTitle={form === null && query !== ''}
	{onClose}
	footer={form ? undefined : footer}
>
	{#if form?.kind === 'carbs'}
		<CarbsForm
			onAdded={() => {
				onClose();
				onOpenMeal?.();
			}}
			onCancel={() => (form = null)}
		/>
	{:else if form}
		<CustomFoodForm
			food={form.food}
			initialName={input.trim()}
			onSave={handleSaved}
			onCancel={() => (form = null)}
		/>
	{:else}
		{#if !query}{@render quickActions()}{/if}
		<StorageNotice error={unreadable ? 'load' : null} />
		{#if favoritesStore.droppedLegacy}
			<div class="dropped" role="note">
				<span>{t('Einige ältere Favoriten wurden entfernt, weil ihre Daten veraltet sind.')}</span>
				<button type="button" onclick={() => favoritesStore.acknowledgeDropped()}>{t('Verstanden')}</button>
			</div>
		{/if}
		{#if activeTab === 'all' && !query}
			{@render savedMeals?.()}
		{/if}
		{#if favorites.length > 0}
			<section>
				<h3>{t('Oft gegessen')}</h3>
				{#each favorites as favorite (favorite.id)}
					<div class="row">
						<BrowseRow
							food={favoriteToFoodItem(favorite)}
							onPick={onPickFood}
						/>
					</div>
				{/each}
			</section>
		{/if}
		{#if customFoods.length > 0}
			<section data-testid="custom-food-list">
				{#if !query}<h3>{t('Eigene Lebensmittel')}</h3>{/if}
				{#each customFoods as entry (entry.id)}
					<div class="row">
						<DeletableRow
							name={entry.name}
							label={t('Eigenes Lebensmittel löschen')}
							onEdit={() => (form = { kind: 'food', food: entry })}
							onDelete={() => customFoodsStore.remove(entry.id)}
						>
							<BrowseRow food={customFoodToFoodItem(entry)} badge={t('Eigenes')} custom onPick={onPickFood} />
						</DeletableRow>
					</div>
				{/each}
			</section>
		{/if}
		{#if hits.length > 0}
			<section>
				{#if hits[0]?.isSimilarName}
					<p class="similar" role="status">{t('Kein genauer Treffer. Ähnliche Namen:')}</p>
				{/if}
				{#each hits as { food, variantId } (food.id)}
					<div class="row">
						<BrowseRow
							{food}
							{variantId}
							badge={needsRawLabel(food) ? t('Roh / trocken') : undefined}
							onPick={onPickFood}
						/>
					</div>
				{/each}
			</section>
		{:else if customFoods.length === 0 && !blsLoading && blsEntries.length > 0}
			<p class="status-note" role="status">
				{t('Keine Treffer')}{#if query}{` ${t('für')} „${query}“`}{/if}.
			</p>
		{/if}
		{#if blsEntries.length === 0 && (activeTab === 'bls' || query)}
			<p class="status-note" role="status">
				{t(blsLoading ? 'Weitere Lebensmittel werden geladen…' : 'Weitere Lebensmittel konnten nicht geladen werden.')}
			</p>
		{/if}
		{#if query}
			{@render quickActions()}
			{@render source()}
		{/if}
	{/if}
</BottomSheet>

{#snippet quickActions()}
	<div class="triggers">
		<button
			type="button"
			data-testid="custom-food-open-btn"
			onclick={() => (form = { kind: 'food', food: null })}
		>
			<Plus size={16} aria-hidden="true" />
			{t('Eigenes Lebensmittel')}
		</button>
		<button type="button" data-testid="carbs-open-btn" onclick={() => (form = { kind: 'carbs' })}>
			<Plus size={16} aria-hidden="true" />
			{t('KH direkt eingeben')}
		</button>
	</div>
{/snippet}

{#snippet source()}
	<p class="source">{t('Daten')}: {BLS_SOURCE}</p>
{/snippet}

{#snippet footer()}
	<BrowseFilter bind:tab={activeTab} bind:query={input} />
	{#if !query}{@render source()}{/if}
{/snippet}

<style>
	h3 {
		padding: 4px 4px 2px;
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.row {
		container-type: inline-size;
		display: flex;
		align-items: center;
		border-bottom: 1px solid var(--sheet-hairline);
	}

	.source {
		font-size: 0.72rem;
		color: var(--sheet-text-muted);
	}

	.dropped {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 12px;
		padding: 6px 14px;
		border-radius: 14px;
		background: var(--sheet-surface);
		font-size: 0.84rem;
	}

	.dropped span {
		flex: 1 1 10rem;
	}

	.dropped button {
		min-height: 44px;
		font-weight: 600;
		color: var(--accent-strong);
	}

	.similar {
		padding: 4px;
		font-size: 0.88rem;
		color: var(--sheet-text-muted);
	}

	.status-note {
		padding: 24px 0;
		text-align: center;
		color: var(--sheet-text-muted);
		font-size: 0.92rem;
	}

	.triggers {
		display: flex;
		flex-wrap: wrap;
		gap: 0 14px;
	}

	.triggers button {
		text-align: left;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 4px;
		font-size: 0.86rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
	}
</style>
