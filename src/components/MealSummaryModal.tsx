import { useEffect } from 'react';
import { Trash2, Utensils, X } from 'lucide-react';
import type { MealEntry, UnitMode } from '../types/index.ts';
import { calculateBE, calculateKE, formatDecimalDe } from '../lib/beCalculator.ts';
import { getFoodEmoji } from './foodMeta.ts';

interface MealSummaryModalProps {
  entries: MealEntry[];
  unitMode: UnitMode;
  onRemoveEntry: (id: string) => void;
  onClearMeal: () => void;
  onClose: () => void;
}

const SOURCE_LABELS: Record<MealEntry['source'], string> = {
  barcode: 'Barcode',
  ocr: 'Etikett',
  vision: 'Foto',
  manual: 'Beispiel',
};

export function MealSummaryModal({
  entries,
  unitMode,
  onRemoveEntry,
  onClearMeal,
  onClose,
}: MealSummaryModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const totalCarbs = entries.reduce((sum, entry) => sum + entry.carbsGrams, 0);
  const totalBE = calculateBE(totalCarbs);
  const totalKE = calculateKE(totalCarbs);
  const primaryTotal = unitMode === 'BE' ? totalBE : totalKE;
  const secondaryTotal = unitMode === 'BE' ? totalKE : totalBE;
  const secondaryLabel = unitMode === 'BE' ? 'KE' : 'BE';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 id="meal-modal-title" className="modal-title">
            <Utensils size={20} color="var(--primary)" />
            Deine Mahlzeit
          </h2>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {entries.length === 0 ? (
            <div className="empty-state">
              Noch keine Einträge hinzugefügt.
            </div>
          ) : (
            <>
              <div className="meal-total-card">
                <div>
                  <div className="meal-total-primary">
                    {formatDecimalDe(primaryTotal)} {unitMode}
                  </div>
                  <div className="meal-total-secondary">
                    {formatDecimalDe(totalCarbs)} g KH · {formatDecimalDe(secondaryTotal)}{' '}
                    {secondaryLabel}
                  </div>
                </div>
                <span className="badge badge-teal">
                  {entries.length} {entries.length === 1 ? 'Teil' : 'Teile'}
                </span>
              </div>

              <div className="candidate-list">
                {entries.map((entry) => {
                  const unitVal = unitMode === 'BE' ? entry.be : entry.ke;
                  return (
                    <div key={entry.id} className="meal-entry">
                      <span
                        style={{ fontSize: 24, lineHeight: 1, flexShrink: 0 }}
                        aria-hidden="true"
                      >
                        {entry.foodId ? getFoodEmoji(entry.foodId) : '📦'}
                      </span>
                      <div className="meal-entry-info">
                        <div className="meal-entry-name">
                          {entry.name}
                          {entry.variantLabel ? ` · ${entry.variantLabel}` : ''}
                        </div>
                        <div className="meal-entry-meta">
                          {entry.grams} g · {formatDecimalDe(entry.carbsGrams)} g KH ·{' '}
                          {SOURCE_LABELS[entry.source]}
                        </div>
                      </div>
                      <div className="meal-entry-be">
                        {formatDecimalDe(unitVal)} {unitMode}
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`${entry.name} entfernen`}
                        onClick={() => onRemoveEntry(entry.id)}
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  );
                })}
              </div>

              <p className="disclaimer">
                Richtwert zur Orientierung – ersetzt keine medizinische Beratung.
              </p>
            </>
          )}
        </div>

        <div className="modal-footer">
          {entries.length > 0 && (
            <button
              type="button"
              className="btn btn-danger-soft"
              onClick={onClearMeal}
            >
              <Trash2 size={16} />
              Leeren
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={onClose}
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
}
