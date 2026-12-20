import { useMemo, useState } from 'react';
import { ArrowLeft, Camera, Check, SlidersHorizontal } from 'lucide-react';
import type { FoodItem, MealEntry, UnitMode } from '../types/index.ts';
import {
  calculateBE,
  calculateCarbs,
  calculateKE,
  calculateUnits,
  formatDecimalDe,
} from '../lib/beCalculator.ts';
import { getFoodEmoji } from './foodMeta.ts';

export type ConfirmationSubject =
  | {
      kind: 'food';
      food: FoodItem;
      source: 'vision' | 'manual';
      confidence?: number;
    }
  | {
      kind: 'nutrition';
      name: string;
      source: 'barcode' | 'ocr';
      khPer100g: number;
      sugarPer100g?: number;
      servingGrams?: number;
      barcode?: string;
      imageUrl?: string;
    };

interface ConfirmationViewProps {
  subject: ConfirmationSubject;
  unitMode: UnitMode;
  canGoBackToSuggestions: boolean;
  onAddEntry: (entry: MealEntry) => void;
  onBackToSuggestions: () => void;
  onNewPhoto: () => void;
}

const SOURCE_LABELS: Record<MealEntry['source'], string> = {
  vision: 'Foto',
  manual: 'Auswahl',
  barcode: 'Barcode',
  ocr: 'Etikett',
};

interface SpreadAddon {
  id: string;
  label: string;
  carbsGrams: number;
  note: string;
}

const SPREAD_ADDONS: SpreadAddon[] = [
  { id: 'marmelade', label: 'Marmelade', carbsGrams: 10, note: '1 EL' },
  { id: 'honig', label: 'Honig', carbsGrams: 12, note: '1 EL' },
  { id: 'nutella', label: 'Nutella', carbsGrams: 11, note: '1 EL' },
];

const SPREAD_ELIGIBLE_IDS = new Set([
  'broetchen',
  'scheibe-brot',
  'croissant',
  'laugenbrezel',
  'waffel',
  'pfannkuchen',
  'franzbroetchen',
  'borodinski-brot',
  'bliny',
]);

function createMealEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ConfirmationView({
  subject,
  unitMode,
  canGoBackToSuggestions,
  onAddEntry,
  onBackToSuggestions,
  onNewPhoto,
}: ConfirmationViewProps) {
  const isFood = subject.kind === 'food';
  const food = isFood ? subject.food : null;
  const isLiquid = Boolean(food?.isLiquid);
  const measureUnit = isLiquid ? 'ml' : 'g';
  const supportsSpreads = Boolean(
    food && (food.category === 'backwaren' || SPREAD_ELIGIBLE_IDS.has(food.id))
  );

  // Default variant: first variant if available
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(() =>
    food?.variants?.[0]?.id
  );
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);

  // Default portion: "Mittel" (index 1) for foods, servingGrams or 100 g for nutrition labels
  const defaultSingleGrams = useMemo(() => {
    if (food) {
      return food.portions[1]?.grams ?? food.portions[0]?.grams ?? 100;
    }
    if (subject.kind === 'nutrition' && subject.servingGrams && subject.servingGrams > 0) {
      return Math.round(subject.servingGrams);
    }
    return 100;
  }, [food, subject]);

  const [selectedPortionLabel, setSelectedPortionLabel] = useState<string>(() => {
    if (food) {
      return food.portions[1]?.label ?? food.portions[0]?.label ?? 'Mittel';
    }
    if (subject.kind === 'nutrition' && subject.servingGrams && subject.servingGrams > 0) {
      return '1 Portion';
    }
    return '100 g';
  });

  const [singleGrams, setSingleGrams] = useState<number>(defaultSingleGrams);
  const [quantity, setQuantity] = useState<number>(1);
  const [customTotalGrams, setCustomTotalGrams] = useState<number | null>(null);
  const [gramsInputText, setGramsInputText] = useState<string>(() => String(defaultSingleGrams));
  const [showKhAdjust, setShowKhAdjust] = useState(false);
  const [nutritionKh, setNutritionKh] = useState<string>(() =>
    subject.kind === 'nutrition' ? String(subject.khPer100g) : ''
  );

  const selectedVariant = useMemo(() => {
    if (!food?.variants || !selectedVariantId) return undefined;
    return food.variants.find((v) => v.id === selectedVariantId) ?? food.variants[0];
  }, [food, selectedVariantId]);

  const effectiveKhPer100g = useMemo(() => {
    if (food) {
      return selectedVariant ? selectedVariant.khPer100g : food.khPer100g;
    }
    const parsed = Number(nutritionKh.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      return Math.round(parsed * 10) / 10;
    }
    return subject.kind === 'nutrition' ? subject.khPer100g : 0;
  }, [food, selectedVariant, nutritionKh, subject]);

  const effectiveSugarPer100g = useMemo(() => {
    if (food) {
      return selectedVariant?.sugarPer100g ?? food.sugarPer100g;
    }
    return subject.kind === 'nutrition' ? subject.sugarPer100g : undefined;
  }, [food, selectedVariant, subject]);

  const totalGrams = customTotalGrams ?? Math.round(singleGrams * quantity);

  const selectedAddons = useMemo(
    () =>
      supportsSpreads
        ? SPREAD_ADDONS.filter((addon) => selectedAddonIds.includes(addon.id))
        : [],
    [supportsSpreads, selectedAddonIds]
  );
  const addonCarbsGrams = selectedAddons.reduce((sum, addon) => sum + addon.carbsGrams, 0);

  // Deterministic BE/KE calculation via src/lib/beCalculator.ts
  const baseCarbsGrams = calculateCarbs(totalGrams, effectiveKhPer100g);
  const carbsGrams = Math.round((baseCarbsGrams + addonCarbsGrams) * 10) / 10;
  const be = calculateBE(carbsGrams);
  const ke = calculateKE(carbsGrams);
  const primaryValue = calculateUnits(carbsGrams, unitMode);
  const secondaryValue = unitMode === 'BE' ? ke : be;
  const secondaryUnit = unitMode === 'BE' ? 'KE' : 'BE';

  // Smart slider bounds based on food portion scale
  const sliderBounds = useMemo(() => {
    const baseMax = food
      ? Math.max(...food.portions.map((p) => p.grams), 60) * 3
      : Math.max(singleGrams * 3, 250);
    const max = Math.max(baseMax, totalGrams, 30);
    const step = max <= 80 ? 1 : 5;
    return { min: 1, max: Math.ceil(max / step) * step, step };
  }, [food, singleGrams, totalGrams]);

  // Preset buttons for barcode / OCR items
  const nutritionPresets = useMemo(() => {
    if (subject.kind !== 'nutrition') return [];
    const list: { label: string; grams: number; sub?: string }[] = [];
    if (subject.servingGrams && subject.servingGrams > 0) {
      const sg = Math.round(subject.servingGrams);
      list.push({ label: '1 Portion', grams: sg, sub: `${sg} g` });
    }
    for (const g of [30, 50, 100]) {
      if (!list.some((item) => item.grams === g)) {
        list.push({ label: `${g} g`, grams: g });
      }
    }
    return list;
  }, [subject]);

  const subjectName = subject.kind === 'food' ? subject.food.nameDe : subject.name;
  const subjectEmoji =
    subject.kind === 'food'
      ? getFoodEmoji(subject.food.id, subject.food.category)
      : '📦';

  const portionSummaryText =
    customTotalGrams !== null
      ? `${totalGrams} ${measureUnit}`
      : quantity > 1
        ? `${quantity} × ${selectedPortionLabel} (${totalGrams} ${measureUnit})`
        : `${selectedPortionLabel} (${totalGrams} ${measureUnit})`;

  const handleToggleAddon = (addonId: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(addonId) ? prev.filter((id) => id !== addonId) : [...prev, addonId]
    );
  };

  const handleSelectPortion = (label: string, grams: number) => {
    setSelectedPortionLabel(label);
    setSingleGrams(grams);
    setCustomTotalGrams(null);
    setGramsInputText(String(Math.round(grams * quantity)));
  };

  const handleQuantityChange = (delta: number) => {
    const nextQty = Math.max(1, Math.min(20, quantity + delta));
    setQuantity(nextQty);
    setCustomTotalGrams(null);
    setGramsInputText(String(Math.round(singleGrams * nextQty)));
  };

  const handleAdd = () => {
    if (totalGrams <= 0) return;
    const addonSuffix =
      selectedAddons.length > 0
        ? ` + ${selectedAddons.map((a) => a.label).join(' + ')}`
        : '';
    const entry: MealEntry = {
      id: createMealEntryId(),
      timestamp: new Date().toISOString(),
      name: `${subjectName}${addonSuffix}`,
      source: subject.source,
      grams: totalGrams,
      khPer100g: effectiveKhPer100g,
      sugarPer100g: effectiveSugarPer100g,
      carbsGrams,
      be,
      ke,
      foodId: food?.id,
      variantId: selectedVariant?.id,
      variantLabel: selectedVariant?.label,
      portionLabel: customTotalGrams !== null ? undefined : `${quantity} × ${selectedPortionLabel}`,
      barcode: subject.kind === 'nutrition' ? subject.barcode : undefined,
      confidence: subject.kind === 'food' ? subject.confidence : undefined,
    };
    onAddEntry(entry);
  };

  return (
    <section className="view-stack" aria-label="Schritt 3: Ergebnis bestätigen">
      {/* Hero Card: Giant BE / KE Result */}
      <div className="hero-be-card">
        <div className="hero-be-subject">
          <span aria-hidden="true">{subjectEmoji}</span>
          <span className="hero-be-subject-text">
            {subjectName}
            {selectedVariant ? ` · ${selectedVariant.label}` : ''}
          </span>
        </div>

        <div className="hero-be-number-row" aria-live="polite">
          <span className="hero-be-value">{formatDecimalDe(primaryValue)}</span>
          <span className="hero-be-unit">{unitMode}</span>
        </div>

        <div className="hero-be-sub">
          {formatDecimalDe(carbsGrams)} g Kohlenhydrate
          {addonCarbsGrams > 0 && ` (inkl. +${formatDecimalDe(addonCarbsGrams)} g Aufstrich)`}
        </div>

        <div className="hero-be-meta">
          <span>{portionSummaryText}</span>
          <span className="hero-be-dot">•</span>
          <span>
            {formatDecimalDe(secondaryValue)} {secondaryUnit}
          </span>
          <span className="hero-be-dot">•</span>
          <span>{SOURCE_LABELS[subject.source]}</span>
        </div>
      </div>

      {/* Targeted 1-tap follow-up question for ambiguous foods */}
      {food?.variants && food.variants.length > 0 && (
        <div className="card">
          <h2 className="control-section-title">
            <span>{food.variantPromptDe ?? 'Welche Variante?'}</span>
            <span className="badge badge-teal">
              {formatDecimalDe(effectiveKhPer100g)} g / 100 {measureUnit}
            </span>
          </h2>
          <div className="variant-pills" role="radiogroup" aria-label={food.variantPromptDe ?? 'Variante'}>
            {food.variants.map((variant) => {
              const isSelected = selectedVariant?.id === variant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`variant-pill ${isSelected ? 'active' : ''}`}
                  onClick={() => setSelectedVariantId(variant.id)}
                >
                  <span className="variant-pill-label">{variant.label}</span>
                  {variant.note && <span className="variant-pill-note">{variant.note}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Portion selection + Quantity + Fine gram slider */}
      <div className="card">
        <h2 className="control-section-title">
          <span>Portionsgröße</span>
          {!isFood && (
            <button
              type="button"
              className="btn-ghost"
              style={{ minHeight: 32, padding: '2px 8px', fontSize: 12.5 }}
              onClick={() => setShowKhAdjust((prev) => !prev)}
            >
              <SlidersHorizontal size={13} />
              {formatDecimalDe(effectiveKhPer100g)} g KH/100g
            </button>
          )}
        </h2>

        {!isFood && showKhAdjust && (
          <div className="fine-tune-row" style={{ marginBottom: 12 }}>
            <span className="fine-tune-label">KH pro 100 g</span>
            <div className="stepper-control">
              <button
                type="button"
                className="stepper-btn"
                aria-label="KH um 1 g verringern"
                onClick={() =>
                  setNutritionKh(String(Math.max(0, Math.round((effectiveKhPer100g - 1) * 10) / 10)))
                }
              >
                −
              </button>
              <input
                type="text"
                inputMode="decimal"
                className="stepper-input"
                value={nutritionKh}
                onChange={(e) => setNutritionKh(e.target.value)}
                aria-label="KH pro 100 g"
              />
              <button
                type="button"
                className="stepper-btn"
                aria-label="KH um 1 g erhöhen"
                onClick={() =>
                  setNutritionKh(
                    String(Math.min(100, Math.round((effectiveKhPer100g + 1) * 10) / 10))
                  )
                }
              >
                +
              </button>
            </div>
          </div>
        )}

        {food ? (
          <div className="portion-grid" role="radiogroup" aria-label="Portionsgröße">
            {food.portions.map((portion) => {
              const isSelected =
                customTotalGrams === null && selectedPortionLabel === portion.label;
              return (
                <button
                  key={portion.label}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`portion-btn ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelectPortion(portion.label, portion.grams)}
                >
                  <span className="portion-btn-label">{portion.label}</span>
                  <span className="portion-btn-grams">
                    {portion.grams} {measureUnit}
                  </span>
                  {portion.description && (
                    <span className="portion-btn-desc">{portion.description}</span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="preset-chips" role="radiogroup" aria-label="Portions-Presets">
            {nutritionPresets.map((preset) => {
              const isSelected =
                customTotalGrams === null && selectedPortionLabel === preset.label;
              return (
                <button
                  key={preset.label}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`preset-chip ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelectPortion(preset.label, preset.grams)}
                >
                  <span>{preset.label}</span>
                  {preset.sub && <span className="preset-chip-sub">{preset.sub}</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Quantity stepper */}
        <div className="quantity-row">
          <div>
            <div className="quantity-label">Anzahl</div>
            <div className="quantity-sub">
              {quantity} × {singleGrams} {measureUnit} = {Math.round(singleGrams * quantity)}{' '}
              {measureUnit}
            </div>
          </div>
          <div className="stepper-control">
            <button
              type="button"
              className="stepper-btn"
              disabled={quantity <= 1 && customTotalGrams === null}
              aria-label="Anzahl verringern"
              onClick={() => handleQuantityChange(-1)}
            >
              −
            </button>
            <span
              className="stepper-input"
              style={{ display: 'grid', placeItems: 'center', width: 52 }}
              aria-live="polite"
            >
              {quantity}
            </span>
            <button
              type="button"
              className="stepper-btn"
              aria-label="Anzahl erhöhen"
              onClick={() => handleQuantityChange(1)}
            >
              +
            </button>
          </div>
        </div>

        {/* Fine gram slider */}
        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="grams-slider" className="slider-label">
              {isLiquid ? 'Fein einstellen (Gesamtmenge)' : 'Fein einstellen (Gesamtgewicht)'}
            </label>
            <span className="grams-inline-input">
              <input
                type="number"
                min={1}
                max={2000}
                inputMode="numeric"
                aria-label={isLiquid ? 'Milliliter eingeben' : 'Gramm eingeben'}
                value={gramsInputText}
                onChange={(e) => {
                  const raw = e.target.value;
                  setGramsInputText(raw);
                  if (raw.trim() === '') {
                    setCustomTotalGrams(0);
                    return;
                  }
                  const val = Number(raw);
                  if (Number.isFinite(val) && val >= 0) {
                    setCustomTotalGrams(Math.min(2000, Math.round(val)));
                  }
                }}
              />
              <span>{measureUnit}</span>
            </span>
          </div>
          <input
            id="grams-slider"
            type="range"
            className="range-slider"
            min={sliderBounds.min}
            max={sliderBounds.max}
            step={sliderBounds.step}
            value={Math.min(sliderBounds.max, Math.max(sliderBounds.min, totalGrams))}
            onChange={(e) => {
              const nextGrams = Number(e.target.value);
              setCustomTotalGrams(nextGrams);
              setGramsInputText(String(nextGrams));
            }}
          />
        </div>
      </div>

      {/* Optional 1-tap Aufstrich add-ons for bread / baked goods */}
      {supportsSpreads && (
        <div className="card addon-section">
          <h2 className="control-section-title" style={{ marginBottom: 0 }}>
            <span>Dazu gegessen?</span>
            {addonCarbsGrams > 0 && (
              <span className="badge badge-teal">
                +{formatDecimalDe(calculateUnits(addonCarbsGrams, unitMode))} {unitMode}
              </span>
            )}
          </h2>
          <div className="addon-chips-row" role="group" aria-label="Optionale Aufstriche">
            {SPREAD_ADDONS.map((addon) => {
              const active = selectedAddonIds.includes(addon.id);
              const delta = calculateUnits(addon.carbsGrams, unitMode);
              return (
                <button
                  key={addon.id}
                  type="button"
                  aria-pressed={active}
                  className={`addon-chip ${active ? 'active' : ''}`}
                  onClick={() => handleToggleAddon(addon.id)}
                >
                  <span>+ {addon.label}</span>
                  <span className="addon-chip-delta">
                    +{formatDecimalDe(delta)} {unitMode}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Actions */}
      <button
        type="button"
        className="btn btn-primary btn-lg btn-block"
        disabled={totalGrams <= 0}
        onClick={handleAdd}
      >
        <Check size={22} />
        Zur Mahlzeit hinzufügen
      </button>

      <div className="secondary-actions-row">
        {canGoBackToSuggestions && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onBackToSuggestions}
          >
            <ArrowLeft size={16} />
            Zurück zu Vorschlägen
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={onNewPhoto}>
          <Camera size={16} />
          Neues Foto
        </button>
      </div>

      <p className="disclaimer">
        Richtwert zur Orientierung – ersetzt keine medizinische Beratung.
      </p>
    </section>
  );
}
