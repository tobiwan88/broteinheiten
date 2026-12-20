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
	import { getFoodEmoji } from '#lib/core/catalog/meta.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { BlsEntry, FoodCategory, FoodItem } from '#lib/types/index.ts';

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
			<div class="sheet-handle" aria-hidden="true"></div>
			<header class="sheet-header">
				<h2 class="sheet-title">{dialogTitle}</h2>
				<button type="button" class="sheet-close" aria-label="Suche schließen" onclick={onClose}>
					<X size={18} />
				</button>
			</header>

			<div class="browse-controls">
				<div class="search-field">
					<Search size={16} class="search-icon" />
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
			</div>

			<div class="sheet-body browse-body">
				{#if activeTab === 'bls' && blsLoading}
					<p class="status-note">BLS 4.0 wird geladen…</p>
				{:else if rows.length === 0}
					<p class="status-note">
						Keine Treffer{#if query} für „{query}“{/if}.
					</p>
				{:else}
					<div class="browse-list">
						{#each rows as row (row.key)}
							<button type="button" class="browse-row" onclick={() => handleSelect(row.food)}>
								<span class="row-emoji" aria-hidden="true">
									{getFoodEmoji(row.food.id, row.food.category)}
								</span>
								<div class="row-main">
									<div class="row-title-line">
										<span class="row-name">{row.food.nameDe}</span>
										{#if row.isBls}
											<span class="badge-muted row-badge">BLS 4.0</span>
										{/if}
									</div>
									<div class="row-sub tabular">
										{getRowDisplay(row).portion.grams} {getRowDisplay(row).unitText} · {formatDecimalDe(row.food.khPer100g)} g KH/100 {getRowDisplay(row).unitText}
									</div>
								</div>
								<span class="row-be tabular">{formatDecimalDe(getRowDisplay(row).units)} {unitMode}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.browse-sheet {
		height: min(86dvh, 760px);
	}

	.browse-controls {
		padding: 12px 20px 10px;
		border-bottom: 1px solid var(--border);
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
		border-radius: var(--radius-md);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		color: var(--muted);
	}

	.search-field:focus-within {
		border-color: var(--accent-border);
		background: var(--surface);
	}

	.search-field input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		font-size: 16px;
		color: var(--ink);
		outline: none;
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
		background: var(--border-strong);
		color: var(--ink);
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
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		color: var(--muted);
		font-size: 0.82rem;
		font-weight: 600;
		white-space: nowrap;
		transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
	}

	.tab-pill[aria-selected='true'] {
		background: var(--accent);
		border-color: var(--accent);
		color: #ffffff;
	}

	.browse-body {
		padding: 8px 20px 20px;
	}

	.status-note {
		padding: 36px 0;
		text-align: center;
		color: var(--muted);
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
		min-height: 56px;
		padding: 10px 4px;
		border-bottom: 1px solid var(--border);
		text-align: left;
		transition: background-color 100ms ease;
	}

	.browse-row:hover {
		background: var(--bg);
	}

	.row-emoji {
		width: 28px;
		text-align: center;
		font-size: 1.35rem;
		line-height: 1;
		flex-shrink: 0;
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
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row-badge {
		padding: 1px 6px;
		font-size: 0.68rem;
		flex-shrink: 0;
	}

	.row-sub {
		margin-top: 2px;
		font-size: 0.79rem;
		color: var(--muted);
	}

	.row-be {
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--accent);
		white-space: nowrap;
		flex-shrink: 0;
	}
</style>
