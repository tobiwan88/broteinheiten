<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { t, decimal } from '#lib/state/i18n.ts';
	import Plus from 'lucide-svelte/icons/plus';
	import Search from 'lucide-svelte/icons/search';
	import DeletableRow from './DeletableRow.svelte';
	import X from 'lucide-svelte/icons/x';
	import {
		calculateCarbs,
		calculateUnits,
		estimateFoodUnits,
	} from '#lib/core/be/calculator.ts';
	import {
		blsEntryToFoodItem,
		loadBlsCatalog,
		searchBlsCatalog,
	} from '#lib/core/catalog/bls.ts';
	import { FOOD_MAP, getFoodsByPacks } from '#lib/core/catalog/foods.ts';
	import { normalizeSearchText, scoreFuzzyMatch } from '#lib/core/catalog/fuzzy.ts';
	import {
		customFoodsStore,
		customFoodToFoodItem,
		type CustomFoodEntry,
	} from '#lib/state/customFoods.svelte.ts';
	import { favoritesStore, type FavoriteEntry } from '#lib/state/favorites.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { BlsEntry, FoodCategory, FoodItem } from '#lib/types/index.ts';
	import BottomSheet from './BottomSheet.svelte';
	import CustomFoodForm from './CustomFoodForm.svelte';
	import FoodIcon from './FoodIcon.svelte';

	export type BrowseTab = 'all' | FoodCategory | 'bls';

	interface Props {
		open: boolean;
		initialTab?: BrowseTab;
		onClose: () => void;
		onPickFood: (food: FoodItem) => void;
		savedMeals?: Snippet;
	}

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
		{ id: 'bls', label: 'BLS 4.0' },
	];

	interface DisplayRow {
		key: string;
		food: FoodItem;
		isBls: boolean;
	}

	let { open, initialTab = 'all', onClose, onPickFood, savedMeals }: Props = $props();

	let activeTab = $state<BrowseTab>('all');
	let query = $state('');
	let showCustomForm = $state(false);
	let blsEntries = $state<BlsEntry[]>([]);
	let blsLoading = $state(false);
	let blsAttempted = $state(false);

	let unitMode = $derived(settingsStore.unitMode);
	let dialogTitle = $derived(activeTab === 'getraenke' ? t('Getränk wählen') : t('Kategorien & BLS 4.0'));

	$effect(() => {
		if (!open) {
			showCustomForm = false;
			return;
		}
		activeTab = initialTab;
		query = '';
		showCustomForm = false;
	});

	// Separate and untracked: a finished or failed load must neither reset the
	// sheet (losing form input) nor retry until the sheet is opened again.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			if (blsAttempted || blsLoading) return;
			blsLoading = true;
			void loadBlsCatalog()
				.then((entries) => {
					blsEntries = entries;
					if (entries.length > 0) {
						blsAttempted = true;
					}
				})
				.finally(() => {
					blsLoading = false;
				});
		});
	});

	let searchableBls = $derived(blsEntries.map((entry) => ({
		...entry,
		aliases: [...(entry.aliases ?? []), t(entry.nameDe)],
	})));

	let curatedFoods = $derived(getFoodsByPacks(settingsStore.enabledPacks));

	let rows = $derived.by<DisplayRow[]>(() => {
		const normQ = normalizeSearchText(query);
		const result: DisplayRow[] = [];
		const seenNames: Record<string, boolean> = Object.create(null);

		if (activeTab !== 'bls') {
			const categoryPool =
				activeTab === 'all'
					? curatedFoods
					: curatedFoods.filter((food) => food.category === activeTab);

			const matched = !normQ
				? categoryPool
				: categoryPool
						.map((food) => ({
							food,
							score: scoreFuzzyMatch(query, food.nameDe, [...(food.aliasesDe ?? []), t(food.nameDe)]),
						}))
						.filter((item) => item.score > 0)
						.sort((a, b) => b.score - a.score)
						.map((item) => item.food);

			for (const food of matched) {
				seenNames[normalizeSearchText(food.nameDe)] = true;
				result.push({ key: `curated-${food.id}`, food, isBls: false });
			}
		}

		const shouldIncludeBls = activeTab === 'bls' || (normQ.length >= 2 && blsEntries.length > 0);
		if (shouldIncludeBls) {
			const blsCategory: FoodCategory | 'all' =
				activeTab === 'all' || activeTab === 'bls' ? 'all' : activeTab;
			const limit = activeTab === 'bls' ? (normQ ? 50 : 40) : 25;
			const hits = searchBlsCatalog(searchableBls, query, blsCategory, limit);
			for (const entry of hits) {
				const keyName = normalizeSearchText(entry.nameDe);
				if (activeTab !== 'bls' && seenNames[keyName]) continue;
				seenNames[keyName] = true;
				result.push({
					key: `bls-${entry.code}`,
					food: blsEntryToFoodItem(entry),
					isBls: true,
				});
			}
		}

		return result;
	});

	let displayRows = $derived(
		rows.map((row) => ({
			...row,
			meta: estimateFoodUnits(row.food, unitMode),
		}))
	);

	let customRows = $derived.by(() => {
		if (activeTab !== 'all') return [];
		const normQ = normalizeSearchText(query);
		const matched = !normQ
			? customFoodsStore.entries
			: customFoodsStore.entries
					.map((entry) => ({
						entry,
						score: scoreFuzzyMatch(query, entry.name),
					}))
					.filter((item) => item.score > 0)
					.sort((a, b) => b.score - a.score || b.entry.createdAt - a.entry.createdAt)
					.map((item) => item.entry);

		return matched.map((entry) => {
			const food = customFoodToFoodItem(entry);
			return {
				entry,
				food,
				meta: estimateFoodUnits(food, unitMode),
			};
		});
	});

	let showSavedMeals = $derived(
		Boolean(savedMeals) && activeTab === 'all' && query.trim() === '' && !showCustomForm
	);

	let showCustomSectionHeading = $derived(query.trim() === '' && customRows.length > 0);

	let showFavorites = $derived(
		query.trim() === '' && activeTab !== 'bls' && favoritesStore.top.length > 0
	);

	let favoriteRows = $derived(
		favoritesStore.top.map((favorite) => {
			const carbsGrams = calculateCarbs(favorite.defaultGrams, favorite.carbsPer100g);
			return {
				favorite,
				units: calculateUnits(carbsGrams, unitMode),
				unitText: favorite.isLiquid ? ('ml' as const) : ('g' as const),
			};
		})
	);

	function favoriteToFoodItem(favorite: FavoriteEntry): FoodItem {
		const catalogFood = FOOD_MAP[favorite.id];
		if (catalogFood) return catalogFood;

		if (favorite.source === 'bls') {
			const code = favorite.id.replace(/^bls-/i, '').toLowerCase();
			const blsEntry = blsEntries.find((entry) => entry.code.toLowerCase() === code);
			if (blsEntry) return blsEntryToFoodItem(blsEntry);
		}

		return {
			id: favorite.id,
			nameDe: favorite.name,
			pack: 'de-core',
			category: favorite.category,
			khPer100g: favorite.carbsPer100g,
			promptsEn: [],
			portions: [{ label: 'Mittel', grams: favorite.defaultGrams }],
			visionEnabled: false,
			...(favorite.isLiquid !== undefined ? { isLiquid: favorite.isLiquid } : {}),
		};
	}

	function handleSelectFavorite(favorite: FavoriteEntry) {
		handleSelect(favoriteToFoodItem(favorite));
	}

	function handleSaveCustomFood(entry: CustomFoodEntry) {
		showCustomForm = false;
		handleSelect(customFoodToFoodItem(entry));
	}

	function handleSelect(food: FoodItem) {
		onPickFood(food);
		onClose();
	}
</script>

<BottomSheet
	{open}
	variant="modal"
	label={dialogTitle}
	title={showCustomForm ? t('Eigenes Lebensmittel') : dialogTitle}
	closeLabel={t('Suche schließen')}
	height={showCustomForm ? undefined : 'min(64dvh, 560px)'}
	{onClose}
>
	{#if showCustomForm}
		<CustomFoodForm
			initialName={query.trim()}
			onSave={handleSaveCustomFood}
			onCancel={() => (showCustomForm = false)}
		/>
	{:else}
		{#if showSavedMeals && savedMeals}
			{@render savedMeals()}
		{/if}
		{#if activeTab === 'bls' && blsLoading}
			<p class="status-note">{t('BLS 4.0 wird geladen…')}</p>
		{:else if customRows.length === 0 && displayRows.length === 0}
			<p class="status-note">
				{t('Keine Treffer')}{#if query} {t('für')} „{query}“{/if}.
			</p>
		{:else}
			{#if showFavorites}
				<div class="fav-section">
					<p class="fav-heading">{t('Oft gegessen')}</p>
					<div class="browse-list">
						{#each favoriteRows as row (row.favorite.id)}
							<button
								type="button"
								class="browse-row"
								onclick={() => handleSelectFavorite(row.favorite)}
							>
								<FoodIcon category={row.favorite.category} size={20} slot={true} />
								<div class="row-main">
									<div class="row-title-line">
										<span class="row-name">
											{t(row.favorite.name)}
										</span>
										{#if row.favorite.source === 'bls'}
											<span class="row-badge">BLS 4.0</span>
										{/if}
									</div>
									<div class="row-sub tabular">
										{row.favorite.defaultGrams} {row.unitText} · {decimal(row.favorite.carbsPer100g)} g {t('KH')}/100 {row.unitText}
									</div>
								</div>
								<span class="row-be tabular">~{decimal(row.units)} {unitMode}</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}
			{#if customRows.length > 0}
				<div class={showCustomSectionHeading ? 'fav-section' : undefined} data-testid="custom-food-list">
					{#if showCustomSectionHeading}
						<p class="fav-heading">{t('Eigene Lebensmittel')}</p>
					{/if}
					<div class="browse-list">
						{#each customRows as row (row.entry.id)}
							<div class="browse-row-wrap" data-custom-food-id={row.entry.id}>
								<DeletableRow
									name={row.entry.name}
									label={t('Eigenes Lebensmittel löschen')}
									onDelete={() => customFoodsStore.remove(row.entry.id)}
								>
									<button
										type="button"
										class="browse-row browse-row-select"
										onclick={() => handleSelect(row.food)}
									>
										<FoodIcon kind="food" size={20} slot={true} />
										<div class="row-main">
											<div class="row-title-line">
												<span class="row-name">{row.entry.name}</span>
												<span class="row-badge">{t('Eigenes')}</span>
											</div>
											<div class="row-sub tabular">
												{row.meta.portion.grams} {row.meta.unitText} · {decimal(row.entry.khPer100g)} g {t('KH')}/100 {row.meta.unitText}
											</div>
										</div>
										<span class="row-be tabular">~{decimal(row.meta.units)} {unitMode}</span>
									</button>
								</DeletableRow>
							</div>
						{/each}
					</div>
				</div>
			{/if}
			{#if displayRows.length > 0}
				<div class="browse-list">
					{#each displayRows as row (row.key)}
						<button type="button" class="browse-row" onclick={() => handleSelect(row.food)}>
							<FoodIcon category={row.food.category} size={20} slot={true} />
							<div class="row-main">
								<div class="row-title-line">
									<span class="row-name">{t(row.food.nameDe)}</span>
									{#if row.isBls}
										<span class="row-badge">BLS 4.0</span>
									{/if}
								</div>
								<div class="row-sub tabular">
									{row.meta.portion.grams} {row.meta.unitText} · {decimal(row.food.khPer100g)} g {t('KH')}/100 {row.meta.unitText}
								</div>
							</div>
							<span class="row-be tabular">~{decimal(row.meta.units)} {unitMode}</span>
						</button>
					{/each}
				</div>
			{/if}
		{/if}
	{/if}

	{#snippet footer()}
		{#if !showCustomForm}
			<div class="tabs-scroll" role="tablist" aria-label={t('Kategorien')}>
				{#each TABS as tab (tab.id)}
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === tab.id}
						class="tab-pill"
						onclick={() => (activeTab = tab.id)}
					>
						{t(tab.label)}
					</button>
				{/each}
			</div>

			<div class="search-field">
				<Search size={16} />
				<input
					type="search"
					aria-label={t('Lebensmittel oder Getränke suchen')}
					placeholder={t('Suchen (z. B. Apfelschorle, Pumpernickel)…')}
					bind:value={query}
				/>
				{#if query}
					<button
						type="button"
						class="search-clear"
						aria-label={t('Suche leeren')}
						onclick={() => (query = '')}
					>
						<X size={14} />
					</button>
				{/if}
			</div>

			<button
				type="button"
				class="custom-food-trigger"
				data-testid="custom-food-open-btn"
				onclick={() => (showCustomForm = true)}
			>
				<Plus size={14} />
				<span>{t('Eigenes Lebensmittel')}</span>
			</button>
		{/if}
	{/snippet}
</BottomSheet>

<style>
	.search-field {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 12px;
		min-height: 44px;
		border-radius: 14px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text-muted);
	}

	.search-field:focus-within {
		border-color: var(--accent);
		background: #ffffff;
	}

	.search-field input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
		color: var(--sheet-text);
		outline: none;
	}

	.search-field input::placeholder {
		color: var(--sheet-text-muted);
	}

	.search-field input::-webkit-search-cancel-button {
		display: none;
	}

	.search-clear {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border-radius: var(--radius-pill);
		background: rgba(27, 35, 38, 0.12);
		color: var(--sheet-text);
	}

	.tabs-scroll {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		scrollbar-width: none;
		padding-bottom: 2px;
	}

	.tabs-scroll::-webkit-scrollbar {
		display: none;
	}

	.tab-pill {
		flex-shrink: 0;
		min-height: 34px;
		padding: 0 12px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		color: var(--sheet-text-muted);
		font-size: 0.82rem;
		font-weight: 500;
		white-space: nowrap;
		transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
	}

	.tab-pill[aria-selected='true'] {
		background: var(--sheet-text);
		border-color: var(--sheet-text);
		color: #ffffff;
		font-weight: 600;
	}

	.status-note {
		padding: 36px 0;
		text-align: center;
		color: var(--sheet-text-muted);
		font-size: 0.92rem;
	}

	.fav-section {
		margin-bottom: 10px;
	}

	.fav-heading {
		padding: 4px 4px 2px;
		font-size: 0.82rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--sheet-text-muted);
	}

	.browse-list {
		display: flex;
		flex-direction: column;
	}

	.browse-row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 60px;
		padding: 10px 4px;
		border-bottom: 1px solid var(--sheet-hairline);
		text-align: left;
		transition: background-color 100ms ease;
	}

	.browse-row:hover {
		background: rgba(27, 35, 38, 0.03);
	}

	.row-main {
		flex: 1;
		min-width: 0;
	}

	.row-title-line {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.row-name {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--sheet-text);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row-badge {
		padding: 2px 6px;
		border-radius: var(--radius-pill);
		background: var(--sheet-surface);
		color: var(--sheet-text-muted);
		font-size: 0.68rem;
		font-weight: 600;
		flex-shrink: 0;
	}

	.row-sub {
		margin-top: 2px;
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
	}

	.row-be {
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--sheet-text);
		white-space: nowrap;
		flex-shrink: 0;
	}

	.browse-row-wrap {
		display: flex;
		align-items: center;
		gap: 4px;
		border-bottom: 1px solid var(--sheet-hairline);
	}

	.browse-row-select {
		flex: 1;
		min-width: 0;
		border-bottom: 0;
	}

	.custom-food-trigger {
		display: inline-flex;
		align-items: center;
		align-self: flex-start;
		gap: 6px;
		min-height: 32px;
		padding: 0 6px;
		border-radius: 10px;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--sheet-text-muted);
		transition: background-color 120ms ease, color 120ms ease;
	}

	.custom-food-trigger:hover {
		background: rgba(27, 35, 38, 0.05);
		color: var(--sheet-text);
	}
</style>
