import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Barcode,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileText,
  ScanText,
  Search,
  Sparkles,
} from 'lucide-react';
import { FOOD_CATEGORY_LABELS, FOOD_MAP } from '../data/foods.ts';
import type {
  AnalysisMode,
  BarcodeResult,
  FoodCategory,
  FoodItem,
  OcrNutritionResult,
  UnitMode,
  VisionCandidate,
} from '../types/index.ts';
import type { AnalysisProgress, AnalysisResult } from '../lib/pipeline.ts';
import { formatDecimalDe } from '../lib/beCalculator.ts';
import { getFoodEmoji } from './foodMeta.ts';

interface SuggestionsViewProps {
  imageUrl: string | null;
  imageLabel: string;
  isAnalyzing: boolean;
  progress: AnalysisProgress | null;
  result: AnalysisResult | null;
  error: string | null;
  unitMode: UnitMode;
  onSelectFood: (food: FoodItem, source: 'vision' | 'manual', confidence?: number) => void;
  onOpenBrowse: (initialCategory: FoodCategory | 'all' | 'bls') => void;
  onConfirmNutrition: (payload: {
    name: string;
    source: 'barcode' | 'ocr';
    khPer100g: number;
    sugarPer100g?: number;
    servingGrams?: number;
    barcode?: string;
    imageUrl?: string;
  }) => void;
  onSwitchMode: (mode: AnalysisMode) => void;
  onNewPhoto: () => void;
}

const STAGE_LABELS: Record<AnalysisProgress['stage'], string> = {
  barcode: 'Barcode-Scan',
  precheck: 'Bild wird geprüft',
  download: 'Modell wird geladen',
  ocr: 'Etikett wird gelesen',
  vision: 'Essen wird erkannt',
  done: 'Fast fertig',
};

export function SuggestionsView({
  imageUrl,
  imageLabel,
  isAnalyzing,
  progress,
  result,
  error,
  unitMode,
  onSelectFood,
  onOpenBrowse,
  onConfirmNutrition,
  onSwitchMode,
  onNewPhoto,
}: SuggestionsViewProps) {
  const [showMoreCandidates, setShowMoreCandidates] = useState(false);
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [editedKh, setEditedKh] = useState<string>(() => {
    const detectedKh =
      result?.route === 'barcode'
        ? result.barcode?.khPer100g
        : result?.route === 'label'
          ? result.ocr?.khPer100g
          : undefined;
    return detectedKh !== undefined && Number.isFinite(detectedKh) ? String(detectedKh) : '';
  });

  const parsedEditedKh = useMemo(() => {
    const normalized = editedKh.replace(',', '.').trim();
    if (!normalized) return undefined;
    const num = Number(normalized);
    if (!Number.isFinite(num) || num < 0 || num > 100) return undefined;
    return Math.round(num * 10) / 10;
  }, [editedKh]);

  const adjustKh = (delta: number) => {
    const current = parsedEditedKh ?? 0;
    const next = Math.max(0, Math.min(100, Math.round((current + delta) * 10) / 10));
    setEditedKh(String(next));
  };

  const renderVisionResult = (candidates: VisionCandidate[]) => {
    const visibleCandidates = showMoreCandidates
      ? candidates.slice(0, 5)
      : candidates.slice(0, 3);
    const hasMore = candidates.length > 3 && !showMoreCandidates;
    const topCategory = candidates[0]?.category;

    return (
      <div className="view-stack">
        <div>
          <h2 className="section-heading">Was ist das?</h2>
          <p className="section-sub">Tippe das passende Lebensmittel an.</p>
        </div>

        {visibleCandidates.length === 0 ? (
          <div className="card empty-state">
            Leider kein eindeutiger Vorschlag. Bitte kurz suchen oder ein neues Foto
            machen.
          </div>
        ) : (
          <div className="candidate-list">
            {visibleCandidates.map((cand, index) => {
              const food = FOOD_MAP[cand.foodId];
              const pct = Math.round(Math.max(0, Math.min(1, cand.confidence)) * 100);
              return (
                <button
                  key={cand.foodId}
                  type="button"
                  className={`candidate-card ${index === 0 ? 'top-match' : ''}`}
                  onClick={() => {
                    if (food) onSelectFood(food, 'vision', cand.confidence);
                  }}
                >
                  <span className="candidate-emoji" aria-hidden="true">
                    {getFoodEmoji(cand.foodId, cand.category)}
                  </span>
                  <div className="candidate-body">
                    <div className="candidate-name">{cand.nameDe}</div>
                    <div className="candidate-meta">
                      <span className={`badge ${index === 0 ? 'badge-teal' : 'badge-neutral'}`}>
                        {pct} %
                      </span>
                      <span>ca. {formatDecimalDe(cand.khPer100g)} g KH / 100 g</span>
                    </div>
                  </div>
                  <ChevronRight size={20} className="candidate-chevron" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        <div className="more-browse-stack">
          {topCategory && (
            <button
              type="button"
              className="more-category-btn"
              onClick={() => onOpenBrowse(topCategory)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span>Mehr aus {FOOD_CATEGORY_LABELS[topCategory]}</span>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          )}

          <div className="secondary-actions-row">
            {hasMore && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowMoreCandidates(true)}
              >
                2 weitere Vorschläge
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onOpenBrowse('all')}
            >
              <Search size={16} />
              Alle Kategorien &amp; BLS 4.0 durchsuchen
            </button>
          </div>
        </div>

        <button
          type="button"
          className="switch-route-btn"
          onClick={() => onSwitchMode('label')}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <ScanText size={18} />
            Doch ein Etikett? Text scannen
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const renderBarcodeResult = (barcode: BarcodeResult) => {
    const found = barcode.source === 'openfoodfacts';
    const hasKh = parsedEditedKh !== undefined;
    const safeProductImageUrl =
      barcode.imageUrl && barcode.imageUrl.startsWith('https://')
        ? barcode.imageUrl
        : undefined;

    return (
      <div className="view-stack">
        <div>
          <h2 className="section-heading">
            {found ? 'Produkt erkannt' : 'Barcode gescannt'}
          </h2>
          <p className="section-sub">
            {found
              ? 'Prüfe kurz die Kohlenhydrate pro 100 g.'
              : barcode.source === 'offline'
                ? 'Keine Internetverbindung für die Produktabfrage.'
                : 'Kein passender Eintrag in Open Food Facts gefunden.'}
          </p>
        </div>

        <div className="card">
          <div className="nutrition-header">
            {safeProductImageUrl ? (
              <img
                src={safeProductImageUrl}
                alt={barcode.productName ?? 'Produktbild'}
                className="product-thumb"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="candidate-emoji" style={{ width: 52, height: 52 }}>
                <Barcode size={24} color="var(--primary)" />
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 17, fontWeight: 750, color: 'var(--text)' }}>
                {barcode.productName ?? `Barcode ${barcode.barcode}`}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                {barcode.brands ? `${barcode.brands} · ` : ''}
                {barcode.barcode}
              </div>
              <div style={{ marginTop: 6 }}>
                <span
                  className={`badge ${
                    found
                      ? 'badge-teal'
                      : barcode.source === 'error'
                        ? 'badge-danger'
                        : 'badge-warn'
                  }`}
                >
                  {found
                    ? 'Open Food Facts'
                    : barcode.source === 'offline'
                      ? 'Offline'
                      : barcode.source === 'not-found'
                        ? 'Nicht gefunden'
                        : 'Fehler'}
                </span>
              </div>
            </div>
          </div>

          {(barcode.khPer100g !== undefined ||
            barcode.sugarPer100g !== undefined ||
            barcode.servingGrams !== undefined) && (
            <div className="nutrition-grid">
              <div className="stat-tile highlight">
                <div className="stat-tile-label">KH / 100 g</div>
                <div className="stat-tile-value">
                  {barcode.khPer100g !== undefined
                    ? `${formatDecimalDe(barcode.khPer100g)} g`
                    : '–'}
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile-label">Zucker / 100 g</div>
                <div className="stat-tile-value">
                  {barcode.sugarPer100g !== undefined
                    ? `${formatDecimalDe(barcode.sugarPer100g)} g`
                    : '–'}
                </div>
              </div>
              {barcode.servingGrams !== undefined && (
                <div className="stat-tile" style={{ gridColumn: '1 / -1' }}>
                  <div className="stat-tile-label">Portionsgröße laut Packung</div>
                  <div className="stat-tile-value" style={{ fontSize: 17 }}>
                    {barcode.servingSizeText ?? `${barcode.servingGrams} g`}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="fine-tune-row">
            <div>
              <div className="fine-tune-label">KH pro 100 g (anpassen)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Bei Bedarf direkt korrigieren
              </div>
            </div>
            <div className="stepper-control">
              <button
                type="button"
                className="stepper-btn"
                aria-label="KH um 1 g verringern"
                onClick={() => adjustKh(-1)}
              >
                −
              </button>
              <input
                type="text"
                inputMode="decimal"
                className="stepper-input"
                value={editedKh}
                placeholder="z. B. 45"
                aria-label="Kohlenhydrate pro 100 g"
                onChange={(e) => setEditedKh(e.target.value)}
              />
              <button
                type="button"
                className="stepper-btn"
                aria-label="KH um 1 g erhöhen"
                onClick={() => adjustKh(1)}
              >
                +
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            style={{ marginTop: 14 }}
            disabled={!hasKh}
            onClick={() => {
              if (parsedEditedKh === undefined) return;
              onConfirmNutrition({
                name: barcode.productName ?? `Produkt (${barcode.barcode})`,
                source: 'barcode',
                khPer100g: parsedEditedKh,
                sugarPer100g: barcode.sugarPer100g,
                servingGrams: barcode.servingGrams,
                barcode: barcode.barcode,
                imageUrl: barcode.imageUrl,
              });
            }}
          >
            Portion &amp; {unitMode} bestätigen
            <ArrowRight size={18} />
          </button>
        </div>

        <button
          type="button"
          className="switch-route-btn"
          onClick={() => onSwitchMode('label')}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <ScanText size={18} />
            Stattdessen Nährwerttabelle scannen
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="switch-route-btn"
          onClick={() => onSwitchMode('food')}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} />
            Doch loses Essen? Objekt erkennen
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const renderOcrResult = (ocr: OcrNutritionResult) => {
    const hasKh = parsedEditedKh !== undefined;
    const detected = ocr.khPer100g !== undefined;

    return (
      <div className="view-stack">
        <div>
          <h2 className="section-heading">
            {detected ? 'Nährwerte erkannt' : 'Tabelle nicht eindeutig'}
          </h2>
          <p className="section-sub">
            {detected
              ? 'Bitte prüfe den erkannten Kohlenhydratwert kurz gegen das Etikett.'
              : 'Du kannst den Wert direkt eintragen oder es noch einmal probieren.'}
          </p>
        </div>

        <div className="card">
          <div className="nutrition-header">
            <div className="candidate-emoji" style={{ width: 48, height: 48 }}>
              <FileText size={22} color="var(--primary)" />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 750 }}>Nährwerttabelle</div>
              <div style={{ marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="badge badge-neutral">OCR lokal</span>
                {ocr.confidence !== undefined && (
                  <span className="badge badge-teal">
                    {Math.round(ocr.confidence)} % Sicherheit
                  </span>
                )}
              </div>
            </div>
          </div>

          {ocr.warnings.length > 0 && (
            <div className="banner banner-warn" style={{ marginBottom: 12 }}>
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="banner-content">
                {ocr.warnings.map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
              </div>
            </div>
          )}

          <div className="nutrition-grid">
            <div className="stat-tile highlight">
              <div className="stat-tile-label">KH / 100 g</div>
              <div className="stat-tile-value">
                {ocr.khPer100g !== undefined ? `${formatDecimalDe(ocr.khPer100g)} g` : '–'}
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">davon Zucker</div>
              <div className="stat-tile-value">
                {ocr.sugarPer100g !== undefined
                  ? `${formatDecimalDe(ocr.sugarPer100g)} g`
                  : '–'}
              </div>
            </div>
            {(ocr.fiberPer100g !== undefined || ocr.kcalPer100g !== undefined) && (
              <>
                <div className="stat-tile">
                  <div className="stat-tile-label">Ballaststoffe</div>
                  <div className="stat-tile-value" style={{ fontSize: 17 }}>
                    {ocr.fiberPer100g !== undefined
                      ? `${formatDecimalDe(ocr.fiberPer100g)} g`
                      : '–'}
                  </div>
                </div>
                <div className="stat-tile">
                  <div className="stat-tile-label">Energie</div>
                  <div className="stat-tile-value" style={{ fontSize: 17 }}>
                    {ocr.kcalPer100g !== undefined ? `${Math.round(ocr.kcalPer100g)} kcal` : '–'}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="fine-tune-row">
            <div>
              <div className="fine-tune-label">KH pro 100 g (anpassen)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Mit 1 Tap feinjustieren
              </div>
            </div>
            <div className="stepper-control">
              <button
                type="button"
                className="stepper-btn"
                aria-label="KH um 1 g verringern"
                onClick={() => adjustKh(-1)}
              >
                −
              </button>
              <input
                type="text"
                inputMode="decimal"
                className="stepper-input"
                value={editedKh}
                placeholder="z. B. 52"
                aria-label="Kohlenhydrate pro 100 g"
                onChange={(e) => setEditedKh(e.target.value)}
              />
              <button
                type="button"
                className="stepper-btn"
                aria-label="KH um 1 g erhöhen"
                onClick={() => adjustKh(1)}
              >
                +
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            style={{ marginTop: 14 }}
            disabled={!hasKh}
            onClick={() => {
              if (parsedEditedKh === undefined) return;
              onConfirmNutrition({
                name: 'Verpacktes Produkt (Etikett)',
                source: 'ocr',
                khPer100g: parsedEditedKh,
                sugarPer100g: ocr.sugarPer100g,
                servingGrams: ocr.servingGrams,
              });
            }}
          >
            Portion &amp; {unitMode} bestätigen
            <ArrowRight size={18} />
          </button>

          {ocr.rawText.trim().length > 0 && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="raw-text-toggle"
                aria-expanded={showRawOcr}
                onClick={() => setShowRawOcr((prev) => !prev)}
              >
                {showRawOcr ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                {showRawOcr ? 'Rohtext ausblenden' : 'Erkannten Text anzeigen'}
              </button>
              {showRawOcr && <pre className="raw-text-box">{ocr.rawText}</pre>}
            </div>
          )}
        </div>

        <button
          type="button"
          className="switch-route-btn"
          onClick={() => onSwitchMode('food')}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} />
            Doch loses Essen? Objekt erkennen
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <section className="view-stack" aria-label="Schritt 2: Vorschläge">
      {/* Compact photo preview bar */}
      <div className="photo-preview-bar">
        {imageUrl && <img src={imageUrl} alt="Aufgenommenes Foto" className="photo-thumb" />}
        <div className="photo-preview-meta">
          <div className="photo-preview-title">{imageLabel || 'Dein Foto'}</div>
          <div className="photo-preview-sub">
            {isAnalyzing
              ? 'Analyse läuft lokal…'
              : result
                ? `${Math.round(result.benchmark.totalMs)} ms · ${
                    result.route === 'barcode'
                      ? 'Barcode'
                      : result.route === 'label'
                        ? 'Etikett'
                        : 'Loses Essen'
                  }`
                : error
                  ? 'Analyse fehlgeschlagen'
                  : 'Bereit'}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onNewPhoto}
          style={{ flexShrink: 0 }}
        >
          <Camera size={16} />
          Neu
        </button>
      </div>

      {/* Loading / progress state */}
      {isAnalyzing && (
        <div className="card progress-card" role="status" aria-live="polite">
          <div className="progress-spinner" aria-hidden="true" />
          <div className="progress-stage-label">
            {progress ? STAGE_LABELS[progress.stage] : 'Starte Analyse'}
          </div>
          <p className="progress-message">
            {progress?.message ?? 'Bild wird vorbereitet…'}
          </p>
          <div className="progress-track">
            {progress?.progress !== undefined ? (
              <div
                className="progress-fill"
                style={{
                  width: `${Math.max(4, Math.min(100, Math.round(progress.progress * 100)))}%`,
                }}
              />
            ) : (
              <div className="progress-fill indeterminate" />
            )}
          </div>
          {progress?.stage === 'download' && (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Einmaliger Download – danach funktioniert die Erkennung offline.
            </div>
          )}
        </div>
      )}

      {/* Error state */}
      {!isAnalyzing && error && (
        <div className="view-stack">
          <div className="banner banner-danger" role="alert">
            <AlertCircle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="banner-content">
              <div className="banner-title">Das hat leider nicht geklappt</div>
              <div>{error}</div>
            </div>
          </div>

          <div className="secondary-actions-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onSwitchMode('food')}
            >
              Loses Essen versuchen
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onSwitchMode('label')}
            >
              Etikett scannen
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => onOpenBrowse('all')}
          >
            <Search size={18} />
            Alle Kategorien &amp; BLS 4.0 durchsuchen
          </button>
        </div>
      )}

      {/* Results */}
      {!isAnalyzing && !error && result && (
        <>
          {result.route === 'food' && renderVisionResult(result.vision ?? [])}
          {result.route === 'barcode' && result.barcode && renderBarcodeResult(result.barcode)}
          {result.route === 'label' && result.ocr && renderOcrResult(result.ocr)}
        </>
      )}
    </section>
  );
}
