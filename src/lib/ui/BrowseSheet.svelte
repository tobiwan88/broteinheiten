<script lang="ts">
	import Search from 'lucide-svelte/icons/search';
	import X from 'lucide-svelte/icons/x';
	import { calculateCarbs, calculateUnits, formatDecimalDe } from '#lib/core/be/calculator.ts';
	import {
		blsEntryToFoodItem,
		loadBlsCatalog,
		searchBlsCatalog,
	} from '#lib/core/catalog/bls.ts';
	import { getFoodsByPacks } from '#lib/core/catalog/foods.ts';
	import { normalizeSearchText, scoreFuzzyMatch } from '#lib/core/catalog/fuzzy.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { BlsEntry, FoodCategory, FoodItem } from '#lib/types/index.ts';
	import FoodIcon from './FoodIcon.svelte';

	export type BrowseTab = 'all' | FoodCategory | 'bls';

	interface Props {
		open: boolean;
		initialTab?: BrowseTab;
		onClose: () => void;
		onPickFood: (food: FoodItem) => void;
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

	let { open, initialTab = 'all', onClose, onPickFood }: Props = $props();

	let activeTab = $state<BrowseTab>('all');
	let query = $state('');
	let blsEntries = $state<BlsEntry[]>([]);
	let blsLoading = $state(false);
	let blsAttempted = $state(false);

	let unitMode = $derived(settingsStore.unitMode);
	let dialogTitle = $derived(activeTab === 'getraenke' ? 'Getränk wählen' : 'Kategorien & BLS 4.0');

	$effect(() => {
		if (!open) return;
		activeTab = initialTab;
		query = '';
		if (!blsAttempted) {
			blsAttempted = true;
			blsLoading = true;
			void loadBlsCatalog().then((entries) => {
				blsEntries = entries;
				blsLoading = false;
			});
		}
	});

	$effect(() => {
		if (!open) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				onClose();
			}
		}
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	});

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
							score: scoreFuzzyMatch(query, food.nameDe, food.aliasesDe ?? []),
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
			const hits = searchBlsCatalog(blsEntries, query, blsCategory, limit);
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

	function getDefaultPortion(food: FoodItem) {
		return (
			food.portions.find((p) => p.label === 'Mittel') ??
			food.portions[0] ?? { label: 'Mittel', grams: 100 }
		);
	}

	function getRowDisplay(row: DisplayRow) {
		const portion = getDefaultPortion(row.food);
		const carbs = calculateCarbs(portion.grams, row.food.khPer100g);
		const units = calculateUnits(carbs, unitMode);
		const unitText = row.food.isLiquid ? 'ml' : 'g';
		return { portion, units, unitText };
	}

	let displayRows = $derived(
		rows.map((row) => ({
			...row,
			meta: getRowDisplay(row),
		}))
	);

	function handleSelect(food: FoodItem) {
		onPickFood(food);
		onClose();
	}
</script>

{#if open}
	<div
		class="sheet-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div class="sheet browse-sheet" role="dialog" aria-modal="true" aria-label={dialogTitle}>
			<div class="sheet-handle browse-handle" aria-hidden="true"></div>
			<header class="sheet-header browse-header">
				<h2 class="sheet-title browse-title">{dialogTitle}</h2>
				<button type="button" class="sheet-close browse-close" aria-label="Suche schließen" onclick={onClose}>
					<X size={18} />
				</button>
			</header>

			<div class="sheet-body browse-body">
				{#if activeTab === 'bls' && blsLoading}
					<p class="status-note">BLS 4.0 wird geladen…</p>
				{:else if rows.length === 0}
					<p class="status-note">
						Keine Treffer{#if query} für „{query}“{/if}.
					</p>
				{:else}
					<div class="browse-list">
						{#each displayRows as row (row.key)}
							<button type="button" class="browse-row" onclick={() => handleSelect(row.food)}>
								<FoodIcon category={row.food.category} size={20} slot={true} />
								<div class="row-main">
									<div class="row-title-line">
										<span class="row-name">{row.food.nameDe}</span>
										{#if row.isBls}
											<span class="row-badge">BLS 4.0</span>
										{/if}
									</div>
									<div class="row-sub tabular">
										{row.meta.portion.grams} {row.meta.unitText} · {formatDecimalDe(row.food.khPer100g)} g KH/100 {row.meta.unitText}
									</div>
								</div>
								<span class="row-be tabular">~{formatDecimalDe(row.meta.units)} {unitMode}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<div class="browse-controls">
				<div class="tabs-scroll" role="tablist" aria-label="Kategorien">
					{#each TABS as tab (tab.id)}
						<button
							type="button"
							role="tab"
							aria-selected={activeTab === tab.id}
							class="tab-pill"
							onclick={() => (activeTab = tab.id)}
						>
							{tab.label}
						</button>
					{/each}
				</div>

				<div class="search-field">
					<Search size={16} />
					<input
						type="search"
						aria-label="Lebensmittel oder Getränke suchen"
						placeholder="Suchen (z. B. Apfelschorle, Pumpernickel)…"
						bind:value={query}
					/>
					{#if query}
						<button
							type="button"
							class="search-clear"
							aria-label="Suche leeren"
							onclick={() => (query = '')}
						>
							<X size={14} />
						</button>
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.browse-sheet {
		height: min(64dvh, 560px);
		background: var(--sheet-bg, #f6f5f1);
		color: var(--sheet-text, #1b2326);
		border-radius: var(--radius-sheet, 28px) var(--radius-sheet, 28px) 0 0;
	}

	@media (min-width: 640px) {
		.browse-sheet {
			border-radius: var(--radius-sheet, 28px);
		}
	}

	.browse-handle {
		background: rgba(27, 35, 38, 0.16);
	}

	.browse-header {
		border-bottom-color: var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.browse-title {
		color: var(--sheet-text, #1b2326);
	}

	.browse-close {
		background: var(--sheet-surface, #eceae4);
		color: var(--sheet-text, #1b2326);
	}

	.browse-controls {
		padding: 10px 20px calc(12px + env(safe-area-inset-bottom, 0px));
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		background: var(--sheet-bg, #f6f5f1);
		display: flex;
		flex-direction: column;
		gap: 10px;
		flex-shrink: 0;
	}

	.search-field {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 12px;
		min-height: 44px;
		border-radius: 14px;
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		color: var(--sheet-text-muted, #5c6669);
	}

	.search-field:focus-within {
		border-color: var(--accent, #3f7a5c);
		background: #ffffff;
	}

	.search-field input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
		color: var(--sheet-text, #1b2326);
		outline: none;
	}

	.search-field input::placeholder {
		color: var(--sheet-text-muted, #5c6669);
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
		border-radius: var(--radius-pill, 999px);
		background: rgba(27, 35, 38, 0.12);
		color: var(--sheet-text, #1b2326);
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
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		border: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		color: var(--sheet-text-muted, #5c6669);
		font-size: 0.82rem;
		font-weight: 500;
		white-space: nowrap;
		transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
	}

	.tab-pill[aria-selected='true'] {
		background: var(--sheet-text, #1b2326);
		border-color: var(--sheet-text, #1b2326);
		color: #ffffff;
		font-weight: 600;
	}

	.browse-body {
		padding: 6px 20px 22px;
	}

	.status-note {
		padding: 36px 0;
		text-align: center;
		color: var(--sheet-text-muted, #5c6669);
		font-size: 0.92rem;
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
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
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
		color: var(--sheet-text, #1b2326);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row-badge {
		padding: 2px 6px;
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		color: var(--sheet-text-muted, #5c6669);
		font-size: 0.68rem;
		font-weight: 600;
		flex-shrink: 0;
	}

	.row-sub {
		margin-top: 2px;
		font-size: 0.78rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.row-be {
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--sheet-text, #1b2326);
		white-space: nowrap;
		flex-shrink: 0;
	}
</style>
