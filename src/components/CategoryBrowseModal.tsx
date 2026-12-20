import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { FOOD_CATEGORY_LABELS, getFoodsByPacks } from '../data/foods.ts';
import type { FoodCategory, FoodItem, FoodPackId, UnitMode } from '../types/index.ts';
import {
  blsEntryToFoodItem,
  loadBlsCatalog,
  searchBlsCatalog,
} from '../lib/blsCatalog.ts';
import { calculateCarbs, calculateUnits, formatDecimalDe } from '../lib/beCalculator.ts';
import { getFoodEmoji } from './foodMeta.ts';

export type BrowseCategory = FoodCategory | 'all' | 'bls';

interface CategoryBrowseModalProps {
  open: boolean;
  initialCategory?: BrowseCategory;
  enabledPacks: FoodPackId[];
  unitMode: UnitMode;
  onSelectFood: (food: FoodItem) => void;
  onClose: () => void;
}

interface BrowsePill {
  id: BrowseCategory;
  label: string;
  emoji: string;
}

const BROWSE_PILLS: BrowsePill[] = [
  { id: 'all', label: 'Alle', emoji: '✨' },
  { id: 'getraenke', label: 'Getränke', emoji: '🥤' },
  { id: 'kuchen', label: 'Kaffee & Kuchen', emoji: '🍰' },
  { id: 'auswaerts', label: 'Auswärts', emoji: '🍽️' },
  { id: 'backwaren', label: 'Backwaren', emoji: '🥖' },
  { id: 'obst', label: 'Obst', emoji: '🍎' },
  { id: 'gemuese', label: 'Gemüse', emoji: '🥦' },
  { id: 'suessigkeiten', label: 'Süßes & Snacks', emoji: '🍫' },
  { id: 'herzhaft', label: 'Herzhaft', emoji: '🥣' },
  { id: 'bls', label: 'BLS 4.0', emoji: '📚' },
];

type BlsEntries = Awaited<ReturnType<typeof loadBlsCatalog>>;

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[/,·–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getMediumPortionGrams(food: FoodItem): number {
  return food.portions[1]?.grams ?? food.portions[0]?.grams ?? (food.isLiquid ? 250 : 100);
}

interface DisplayRow {
  key: string;
  food: FoodItem;
  isBls: boolean;
  hasVariants: boolean;
  approxUnits: number;
}

export function CategoryBrowseModal({
  open,
  initialCategory = 'all',
  enabledPacks,
  unitMode,
  onSelectFood,
  onClose,
}: CategoryBrowseModalProps) {
  const [activeCategory, setActiveCategory] = useState<BrowseCategory>(initialCategory);
  const [query, setQuery] = useState('');
  const [blsEntries, setBlsEntries] = useState<BlsEntries>([]);
  const [blsStatus, setBlsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Lazy-load BLS 4.0 background catalog without ever blocking curated items
  useEffect(() => {
    if (!open) return;
    let active = true;

    loadBlsCatalog()
      .then((entries) => {
        if (!active) return;
        setBlsEntries(entries);
        setBlsStatus(entries.length > 0 ? 'ready' : 'error');
      })
      .catch(() => {
        if (!active) return;
        setBlsStatus('error');
      });

    return () => {
      active = false;
    };
  }, [open]);

  // Close cleanly on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const curatedFoods = useMemo(() => getFoodsByPacks(enabledPacks), [enabledPacks]);

  const curatedNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of curatedFoods) {
      set.add(normalizeSearch(item.nameDe));
      if (item.aliasesDe) {
        for (const alias of item.aliasesDe) {
          set.add(normalizeSearch(alias));
        }
      }
    }
    return set;
  }, [curatedFoods]);

  const trimmedQuery = query.trim();

  const { curatedRows, blsRows } = useMemo(() => {
    const qNorm = normalizeSearch(trimmedQuery);

    const curatedMatches: FoodItem[] =
      activeCategory === 'bls'
        ? []
        : curatedFoods.filter((item) => {
            if (activeCategory !== 'all' && item.category !== activeCategory) {
              return false;
            }
            if (!qNorm) return true;
            return (
              normalizeSearch(item.nameDe).includes(qNorm) ||
              normalizeSearch(FOOD_CATEGORY_LABELS[item.category]).includes(qNorm) ||
              (item.aliasesDe?.some((alias) => normalizeSearch(alias).includes(qNorm)) ?? false)
            );
          });

    const blsCategoryFilter: FoodCategory | undefined =
      activeCategory === 'all' || activeCategory === 'bls' ? undefined : activeCategory;

    const blsLimit = activeCategory === 'bls' ? 80 : trimmedQuery ? 60 : 35;

    const rawBlsMatches =
      blsEntries.length > 0
        ? searchBlsCatalog(blsEntries, trimmedQuery, blsCategoryFilter, blsLimit)
        : [];

    const seenNames = new Set<string>(activeCategory === 'bls' ? [] : curatedNameSet);
    const blsItems: FoodItem[] = [];
    for (const entry of rawBlsMatches) {
      const food = blsEntryToFoodItem(entry);
      const norm = normalizeSearch(food.nameDe);
      if (activeCategory !== 'bls' && seenNames.has(norm)) {
        continue;
      }
      seenNames.add(norm);
      blsItems.push(food);
    }

    const toRow = (food: FoodItem, isBls: boolean): DisplayRow => {
      const grams = getMediumPortionGrams(food);
      const carbs = calculateCarbs(grams, food.khPer100g);
      return {
        key: `${isBls ? 'bls' : 'cur'}:${food.id}`,
        food,
        isBls,
        hasVariants: Boolean(food.variants && food.variants.length > 0),
        approxUnits: calculateUnits(carbs, unitMode),
      };
    };

    return {
      curatedRows: curatedMatches.map((food) => toRow(food, false)),
      blsRows: blsItems.map((food) => toRow(food, true)),
    };
  }, [activeCategory, blsEntries, curatedFoods, curatedNameSet, trimmedQuery, unitMode]);

  if (!open) return null;

  const isLoadingBls = blsStatus === 'idle' || blsStatus === 'loading';
  const title = activeCategory === 'getraenke' ? 'Getränk wählen' : 'Kategorien & BLS 4.0';
  const totalCount = curatedRows.length + blsRows.length;

  const renderRow = (row: DisplayRow) => {
    const { food, isBls, hasVariants, approxUnits } = row;
    const perUnit = food.isLiquid ? 'ml' : 'g';
    return (
      <button
        key={row.key}
        type="button"
        className="browse-row"
        onClick={() => onSelectFood(food)}
      >
        <span className="browse-row-emoji" aria-hidden="true">
          {getFoodEmoji(food.id, food.category)}
        </span>
        <div className="browse-row-body">
          <div className="browse-row-title">
            <span>{food.nameDe}</span>
            {hasVariants && (
              <span className="browse-chip browse-chip-variant">Varianten</span>
            )}
            {isBls && <span className="browse-chip browse-chip-bls">BLS 4.0</span>}
          </div>
          <div className="browse-row-sub">
            {FOOD_CATEGORY_LABELS[food.category]} · {formatDecimalDe(food.khPer100g)} g KH / 100{' '}
            {perUnit}
          </div>
        </div>
        <div className="browse-row-right">
          <span className="browse-be-pill">
            ≈ {formatDecimalDe(approxUnits)} {unitMode}
          </span>
          <ChevronRight size={16} color="var(--text-muted)" aria-hidden="true" />
        </div>
      </button>
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="browse-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet browse-sheet">
        <div className="modal-header">
          <h2 id="browse-modal-title" className="modal-title">
            {activeCategory === 'getraenke' && <span aria-hidden="true">🥤</span>}
            {title}
          </h2>
          <button
            type="button"
            className="modal-close"
            aria-label="Auswahl schließen"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>

        <div className="browse-controls">
          <div className="browse-search-wrap">
            <Search size={17} className="browse-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              className="browse-search-input"
              placeholder="Suchen, z. B. Käsekuchen, Schnitzel, Apfelschorle…"
              aria-label="Lebensmittel oder Getränke suchen"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.length > 0 && (
              <button
                type="button"
                className="browse-clear-btn"
                aria-label="Suche löschen"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div
            className="category-pills-scroll"
            role="tablist"
            aria-label="Kategorien filtern"
          >
            {BROWSE_PILLS.map((pill) => {
              const selected = activeCategory === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`category-pill ${selected ? 'active' : ''}`}
                  onClick={() => setActiveCategory(pill.id)}
                >
                  <span aria-hidden="true">{pill.emoji}</span>
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="browse-body">
          {curatedRows.length > 0 && (
            <>
              <div className="browse-section-meta">
                <span>
                  {activeCategory === 'getraenke'
                    ? 'Häufige Getränke'
                    : 'Mit Portionen & Varianten'}
                </span>
                <span>{curatedRows.length}</span>
              </div>
              <div className="browse-group">{curatedRows.map(renderRow)}</div>
            </>
          )}

          {(blsRows.length > 0 || isLoadingBls || blsStatus === 'error') && (
            <>
              <div className="browse-section-meta" style={{ marginTop: curatedRows.length > 0 ? 4 : 0 }}>
                <span>BLS 4.0 Richtwerte</span>
                {isLoadingBls ? (
                  <span className="browse-loading-pill">
                    <span className="browse-mini-spinner" aria-hidden="true" />
                    lädt…
                  </span>
                ) : blsStatus === 'error' ? (
                  <span>Offline nicht verfügbar</span>
                ) : (
                  <span>{blsRows.length} Treffer</span>
                )}
              </div>

              {blsRows.length > 0 && (
                <div className="browse-group">{blsRows.map(renderRow)}</div>
              )}
            </>
          )}

          {totalCount === 0 && !isLoadingBls && (
            <div className="empty-state">
              {trimmedQuery
                ? `Kein Treffer für „${trimmedQuery}“. Versuch es mit einem kürzeren Begriff.`
                : 'In dieser Kategorie sind gerade keine Einträge sichtbar.'}
            </div>
          )}

          <p className="browse-footnote">
            Hintergrund-Datenbank: BLS 4.0 Richtwerte (MRI, CC BY 4.0)
          </p>
        </div>
      </div>
    </div>
  );
}
