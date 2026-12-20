import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, FlaskConical } from 'lucide-react';
import type {
  AnalysisMode,
  ExecutionBackend,
  FoodCategory,
  FoodItem,
  FoodPackId,
  MealEntry,
  UnitMode,
  VisionModelVariant,
} from './types/index.ts';
import { DEFAULT_ENABLED_PACKS, normalizeEnabledPacks } from './data/foods.ts';
import { analyzeImage, type AnalysisProgress, type AnalysisResult } from './lib/pipeline.ts';
import { clearCrashMarker, getDeviceDiagnostics } from './lib/diagnostics.ts';
import { calculateBE, calculateKE, formatDecimalDe } from './lib/beCalculator.ts';
import { CameraCapture } from './components/CameraCapture.tsx';
import { SuggestionsView } from './components/SuggestionsView.tsx';
import {
  ConfirmationView,
  type ConfirmationSubject,
} from './components/ConfirmationView.tsx';
import { CategoryBrowseModal } from './components/CategoryBrowseModal.tsx';
import { MealSummaryModal } from './components/MealSummaryModal.tsx';
import { DiagnosticsPanel } from './components/DiagnosticsPanel.tsx';

type AppStep = 'capture' | 'suggestions' | 'confirm';
type BrowseCategory = FoodCategory | 'all' | 'bls';

const STORAGE_KEYS = {
  unitMode: 'be_unit_mode',
  visionVariant: 'be_vision_variant',
  backend: 'be_execution_backend',
  enabledPacks: 'be_enabled_packs',
  ocrRussian: 'be_ocr_russian',
  meal: 'be_meal_entries',
} as const;

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw && (allowed as readonly string[]).includes(raw)) {
      return raw as T;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function isValidMealEntry(value: unknown): value is MealEntry {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.name === 'string' &&
    item.name.length > 0 &&
    typeof item.grams === 'number' &&
    Number.isFinite(item.grams) &&
    typeof item.khPer100g === 'number' &&
    Number.isFinite(item.khPer100g) &&
    typeof item.carbsGrams === 'number' &&
    Number.isFinite(item.carbsGrams) &&
    typeof item.be === 'number' &&
    Number.isFinite(item.be) &&
    typeof item.ke === 'number' &&
    Number.isFinite(item.ke)
  );
}

function readStoredMeal(): MealEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.meal);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidMealEntry);
  } catch {
    return [];
  }
}

function readStoredEnabledPacks(): FoodPackId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.enabledPacks);
    if (!raw) return DEFAULT_ENABLED_PACKS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ENABLED_PACKS;
    return normalizeEnabledPacks(parsed as FoodPackId[]);
  } catch {
    return DEFAULT_ENABLED_PACKS;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export default function App() {
  const [step, setStep] = useState<AppStep>('capture');
  const [unitMode, setUnitMode] = useState<UnitMode>(() =>
    readStored(STORAGE_KEYS.unitMode, ['BE', 'KE'] as const, 'BE')
  );
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('auto');
  const [visionVariant, setVisionVariant] = useState<VisionModelVariant>(() =>
    readStored(STORAGE_KEYS.visionVariant, ['fp32', 'int8'] as const, 'fp32')
  );
  const [backend, setBackend] = useState<ExecutionBackend>(() =>
    readStored(STORAGE_KEYS.backend, ['wasm', 'webgpu'] as const, 'wasm')
  );
  const [enabledPacks, setEnabledPacks] = useState<FoodPackId[]>(readStoredEnabledPacks);
  const [ocrRussian, setOcrRussian] = useState<boolean>(() =>
    readStoredBool(STORAGE_KEYS.ocrRussian, false)
  );

  // Current image & analysis state
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const analysisSeqRef = useRef(0);
  const prevImageUrlRef = useRef<string | null>(null);

  // Step 3 subject
  const [selectedSubject, setSelectedSubject] = useState<ConfirmationSubject | null>(null);

  // Meal & UI overlays
  const [mealEntries, setMealEntries] = useState<MealEntry[]>(readStoredMeal);
  const [showMealModal, setShowMealModal] = useState(false);
  const [showDiagModal, setShowDiagModal] = useState(false);
  const [browseModal, setBrowseModal] = useState<{
    open: boolean;
    initialCategory: BrowseCategory;
  }>({ open: false, initialCategory: 'all' });
  const [crashMarker, setCrashMarker] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Persist user preferences & meal
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.unitMode, unitMode);
    } catch {
      // ignore
    }
  }, [unitMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.visionVariant, visionVariant);
    } catch {
      // ignore
    }
  }, [visionVariant]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.backend, backend);
    } catch {
      // ignore
    }
  }, [backend]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.enabledPacks, JSON.stringify(enabledPacks));
    } catch {
      // ignore
    }
  }, [enabledPacks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ocrRussian, String(ocrRussian));
    } catch {
      // ignore
    }
  }, [ocrRussian]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.meal, JSON.stringify(mealEntries));
    } catch {
      // ignore
    }
  }, [mealEntries]);

  // Check for previous crash marker (e.g. iOS Jetsam) once on startup
  useEffect(() => {
    let active = true;
    void getDeviceDiagnostics()
      .then((diag) => {
        if (active && diag.lastCrashMarker) {
          setCrashMarker(diag.lastCrashMarker);
        }
      })
      .catch(() => {
        // Diagnostics should never block app startup
      });
    return () => {
      active = false;
    };
  }, []);

  // Revoke object URL on unmount (switches revoke immediately in handlers)
  useEffect(() => {
    return () => {
      if (prevImageUrlRef.current) {
        URL.revokeObjectURL(prevImageUrlRef.current);
        prevImageUrlRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const runAnalysis = useCallback(
    async (file: File, requestedMode: AnalysisMode) => {
      const seq = ++analysisSeqRef.current;
      setIsAnalyzing(true);
      setAnalysisError(null);
      setAnalysisResult(null);
      setProgress({ stage: 'precheck', message: 'Bild wird geprüft…' });
      setStep('suggestions');

      try {
        const result = await analyzeImage(
          file,
          { mode: requestedMode, visionVariant, backend, enabledPacks, ocrRussian },
          (nextProgress) => {
            if (analysisSeqRef.current !== seq) return;
            setProgress(nextProgress);
          }
        );
        if (analysisSeqRef.current !== seq) return;
        setAnalysisResult(result);
      } catch (err) {
        if (analysisSeqRef.current !== seq) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Die Bildanalyse konnte nicht abgeschlossen werden.';
        setAnalysisError(message);
      } finally {
        if (analysisSeqRef.current === seq) {
          setIsAnalyzing(false);
        }
      }
    },
    [visionVariant, backend, enabledPacks, ocrRussian]
  );

  const handleImageSelected = useCallback(
    (file: File) => {
      const nextUrl = URL.createObjectURL(file);
      if (prevImageUrlRef.current) {
        URL.revokeObjectURL(prevImageUrlRef.current);
      }
      prevImageUrlRef.current = nextUrl;
      setCurrentFile(file);
      setImageUrl(nextUrl);
      setSelectedSubject(null);
      void runAnalysis(file, analysisMode);
    },
    [analysisMode, runAnalysis]
  );

  const handleSwitchMode = useCallback(
    (nextMode: AnalysisMode) => {
      setAnalysisMode(nextMode);
      if (currentFile) {
        void runAnalysis(currentFile, nextMode);
      }
    },
    [currentFile, runAnalysis]
  );

  const handleQuickPickFood = useCallback((food: FoodItem) => {
    setBrowseModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setSelectedSubject({ kind: 'food', food, source: 'manual' });
    setStep('confirm');
  }, []);

  const handleOpenBrowse = useCallback((initialCategory: BrowseCategory = 'all') => {
    setBrowseModal({ open: true, initialCategory });
  }, []);

  const handleCloseBrowse = useCallback(() => {
    setBrowseModal((prev) => ({ ...prev, open: false }));
  }, []);

  const handleSelectFoodFromSuggestions = useCallback(
    (food: FoodItem, source: 'vision' | 'manual', confidence?: number) => {
      setSelectedSubject({ kind: 'food', food, source, confidence });
      setStep('confirm');
    },
    []
  );

  const handleConfirmNutrition = useCallback(
    (payload: {
      name: string;
      source: 'barcode' | 'ocr';
      khPer100g: number;
      sugarPer100g?: number;
      servingGrams?: number;
      barcode?: string;
      imageUrl?: string;
    }) => {
      setSelectedSubject({ kind: 'nutrition', ...payload });
      setStep('confirm');
    },
    []
  );

  const handleNewPhoto = useCallback(() => {
    analysisSeqRef.current += 1;
    if (prevImageUrlRef.current) {
      URL.revokeObjectURL(prevImageUrlRef.current);
      prevImageUrlRef.current = null;
    }
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisResult(null);
    setAnalysisError(null);
    setSelectedSubject(null);
    setCurrentFile(null);
    setImageUrl(null);
    setStep('capture');
  }, []);

  const handleAddMealEntry = useCallback(
    (entry: MealEntry) => {
      setMealEntries((prev) => [...prev, entry]);
      const unitValue = unitMode === 'BE' ? entry.be : entry.ke;
      showToast(`Hinzugefügt: +${formatDecimalDe(unitValue)} ${unitMode}`);
      handleNewPhoto();
    },
    [unitMode, showToast, handleNewPhoto]
  );

  const handleRemoveMealEntry = useCallback((id: string) => {
    setMealEntries((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleClearMeal = useCallback(() => {
    setMealEntries([]);
  }, []);

  const handleTogglePack = useCallback((packId: FoodPackId) => {
    if (packId === 'de-core') return;
    setEnabledPacks((prev) => {
      const next = prev.includes(packId)
        ? prev.filter((id) => id !== packId)
        : [...prev, packId];
      return normalizeEnabledPacks(next);
    });
  }, []);

  const handleDismissCrashMarker = useCallback(() => {
    clearCrashMarker();
    setCrashMarker(null);
  }, []);

  const totalCarbs = mealEntries.reduce((sum, entry) => sum + entry.carbsGrams, 0);
  const totalUnitValue = unitMode === 'BE' ? calculateBE(totalCarbs) : calculateKE(totalCarbs);
  const hasMealBar = mealEntries.length > 0;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <button
            type="button"
            className="brand-button"
            onClick={handleNewPhoto}
            aria-label="Broteinheiten – Startseite"
          >
            <span className="brand-mark" aria-hidden="true">
              BE
            </span>
            <span className="brand-title">Broteinheiten</span>
          </button>

          <div className="header-controls">
            <div className="unit-toggle" role="group" aria-label="Einheit wählen">
              <button
                type="button"
                className={`unit-toggle-btn ${unitMode === 'BE' ? 'active' : ''}`}
                aria-pressed={unitMode === 'BE'}
                onClick={() => setUnitMode('BE')}
              >
                BE
              </button>
              <button
                type="button"
                className={`unit-toggle-btn ${unitMode === 'KE' ? 'active' : ''}`}
                aria-pressed={unitMode === 'KE'}
                onClick={() => setUnitMode('KE')}
              >
                KE
              </button>
            </div>

            <button
              type="button"
              className="lab-button"
              aria-label="Labor und Diagnose öffnen"
              onClick={() => setShowDiagModal(true)}
            >
              <FlaskConical size={16} />
              <span className="lab-button-label">Labor</span>
            </button>
          </div>
        </div>
      </header>

      <main className={`app-main ${hasMealBar ? 'has-meal-bar' : ''}`}>
        {step !== 'capture' && (
          <nav className="stepper" aria-label="Fortschritt">
            <button
              type="button"
              className="stepper-item done"
              onClick={handleNewPhoto}
            >
              <span className="stepper-dot">1</span>
              <span>Bild</span>
            </button>
            <span className="stepper-sep" aria-hidden="true" />
            <span
              className={`stepper-item ${
                step === 'suggestions' ? 'active' : analysisResult ? 'done' : ''
              }`}
            >
              <span className="stepper-dot">2</span>
              <span>Auswahl</span>
            </span>
            <span className="stepper-sep" aria-hidden="true" />
            <span className={`stepper-item ${step === 'confirm' ? 'active' : ''}`}>
              <span className="stepper-dot">3</span>
              <span>Ergebnis</span>
            </span>
          </nav>
        )}

        {step === 'capture' && (
          <CameraCapture
            mode={analysisMode}
            visionVariant={visionVariant}
            backend={backend}
            enabledPacks={enabledPacks}
            onModeChange={setAnalysisMode}
            onTogglePack={handleTogglePack}
            onImageSelected={handleImageSelected}
            onQuickPickFood={handleQuickPickFood}
            onOpenBrowse={handleOpenBrowse}
            crashMarker={crashMarker}
            onDismissCrashMarker={handleDismissCrashMarker}
          />
        )}

        {step === 'suggestions' && (
          <SuggestionsView
            key={analysisResult?.benchmark.id ?? 'loading'}
            imageUrl={imageUrl}
            imageLabel={currentFile?.name ?? 'Dein Foto'}
            isAnalyzing={isAnalyzing}
            progress={progress}
            result={analysisResult}
            error={analysisError}
            unitMode={unitMode}
            onSelectFood={handleSelectFoodFromSuggestions}
            onOpenBrowse={handleOpenBrowse}
            onConfirmNutrition={handleConfirmNutrition}
            onSwitchMode={handleSwitchMode}
            onNewPhoto={handleNewPhoto}
          />
        )}

        {step === 'confirm' && selectedSubject && (
          <ConfirmationView
            key={
              selectedSubject.kind === 'food'
                ? `food:${selectedSubject.food.id}`
                : `nutrition:${selectedSubject.source}:${selectedSubject.barcode ?? selectedSubject.name}`
            }
            subject={selectedSubject}
            unitMode={unitMode}
            canGoBackToSuggestions={Boolean(analysisResult)}
            onAddEntry={handleAddMealEntry}
            onBackToSuggestions={() => setStep('suggestions')}
            onNewPhoto={handleNewPhoto}
          />
        )}
      </main>

      {hasMealBar && (
        <div className="meal-bar-wrap">
          <button
            type="button"
            className="meal-bar"
            onClick={() => setShowMealModal(true)}
            aria-label={`Mahlzeit anzeigen: ${formatDecimalDe(totalUnitValue)} ${unitMode}`}
          >
            <div className="meal-bar-left">
              <span className="meal-bar-count">{mealEntries.length}</span>
              <span className="meal-bar-text">
                Mahlzeit: <strong>{formatDecimalDe(totalUnitValue)} {unitMode}</strong>
                {' '}({mealEntries.length} {mealEntries.length === 1 ? 'Teil' : 'Teile'})
              </span>
            </div>
            <span className="meal-bar-action">
              Anzeigen
              <ChevronRight size={16} />
            </span>
          </button>
        </div>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={16} color="#5eead4" />
          <span>{toast}</span>
        </div>
      )}

      {browseModal.open && (
        <CategoryBrowseModal
          key={browseModal.initialCategory}
          open={browseModal.open}
          initialCategory={browseModal.initialCategory}
          enabledPacks={enabledPacks}
          unitMode={unitMode}
          onSelectFood={handleQuickPickFood}
          onClose={handleCloseBrowse}
        />
      )}

      {showMealModal && (
        <MealSummaryModal
          entries={mealEntries}
          unitMode={unitMode}
          onRemoveEntry={handleRemoveMealEntry}
          onClearMeal={handleClearMeal}
          onClose={() => setShowMealModal(false)}
        />
      )}

      {showDiagModal && (
        <DiagnosticsPanel
          visionVariant={visionVariant}
          backend={backend}
          enabledPacks={enabledPacks}
          ocrRussian={ocrRussian}
          onVisionVariantChange={setVisionVariant}
          onBackendChange={setBackend}
          onTogglePack={handleTogglePack}
          onOcrRussianChange={setOcrRussian}
          onClose={() => setShowDiagModal(false)}
        />
      )}
    </div>
  );
}
