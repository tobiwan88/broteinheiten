import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FlaskConical,
  Globe,
  HardDrive,
  RefreshCw,
  Share,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { FOOD_PACKS } from '../data/foods.ts';
import type {
  BenchmarkRun,
  DeviceDiagnostics,
  ExecutionBackend,
  FoodPackId,
  VisionModelVariant,
} from '../types/index.ts';
import {
  clearBenchmarkHistory,
  exportDiagnosticsJson,
  getBenchmarkHistory,
  getDeviceDiagnostics,
} from '../lib/diagnostics.ts';
import { clearModelCache, getModelCacheStatus, type CacheStatus } from '../lib/cache.ts';
import { releaseMlResources } from '../lib/pipeline.ts';
import { formatBytes } from './foodMeta.ts';

interface DiagnosticsPanelProps {
  visionVariant: VisionModelVariant;
  backend: ExecutionBackend;
  enabledPacks: FoodPackId[];
  ocrRussian: boolean;
  onVisionVariantChange: (variant: VisionModelVariant) => void;
  onBackendChange: (backend: ExecutionBackend) => void;
  onTogglePack: (packId: FoodPackId) => void;
  onOcrRussianChange: (enabled: boolean) => void;
  onClose: () => void;
}

const ROUTE_LABELS: Record<BenchmarkRun['route'], string> = {
  barcode: 'Barcode',
  label: 'Etikett (OCR)',
  food: 'Loses Essen',
  anchor: 'Anker-Check',
};

const CACHE_BACKEND_LABELS: Record<CacheStatus['backend'], string> = {
  opfs: 'OPFS',
  'cache-api': 'Cache API',
  none: 'Keiner',
};

export function DiagnosticsPanel({
  visionVariant,
  backend,
  enabledPacks,
  ocrRussian,
  onVisionVariantChange,
  onBackendChange,
  onTogglePack,
  onOcrRussianChange,
  onClose,
}: DiagnosticsPanelProps) {
  const [diag, setDiag] = useState<DeviceDiagnostics | null>(null);
  const [cacheStatus, setCacheStatus] = useState<CacheStatus | null>(null);
  const [runs, setRuns] = useState<BenchmarkRun[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const loadData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [nextDiag, nextCache] = await Promise.all([
        getDeviceDiagnostics(),
        getModelCacheStatus(),
      ]);
      setDiag(nextDiag);
      setCacheStatus(nextCache);
      setRuns(getBenchmarkHistory());
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchAll() {
      const [nextDiag, nextCache] = await Promise.all([
        getDeviceDiagnostics(),
        getModelCacheStatus(),
      ]);
      if (!active) return;
      setDiag(nextDiag);
      setCacheStatus(nextCache);
      setRuns(getBenchmarkHistory());
    }
    void fetchAll();
    return () => {
      active = false;
    };
  }, []);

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

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const showNotice = (msg: string) => {
    setActionMessage(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setActionMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const handleClearCache = async () => {
    await clearModelCache();
    await loadData();
    showNotice('Modell-Cache geleert.');
  };

  const handleReleaseRam = async () => {
    await releaseMlResources();
    showNotice('Worker gestoppt und RAM freigegeben.');
  };

  const handleClearHistory = () => {
    clearBenchmarkHistory();
    setRuns([]);
    showNotice('Benchmark-Historie geleert.');
  };

  const handleCopyJson = async () => {
    if (!diag) return;
    const json = exportDiagnosticsJson(diag, runs);
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      showNotice('JSON in Zwischenablage kopiert.');
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopied(false);
      }, 2000);
    } catch {
      showNotice('Kopieren nicht möglich – bitte Download nutzen.');
    }
  };

  const handleDownloadJson = () => {
    if (!diag) return;
    const json = exportDiagnosticsJson(diag, runs);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `broteinheiten-diagnose-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice('JSON-Datei heruntergeladen.');
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="diag-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 id="diag-modal-title" className="modal-title">
            <FlaskConical size={20} color="var(--primary)" />
            Labor &amp; Diagnose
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
          {actionMessage && (
            <div className="banner banner-info" role="status">
              <div className="banner-content">{actionMessage}</div>
            </div>
          )}

          {/* Regional Food Packs & Cyrillic OCR */}
          <div>
            <h3 className="diag-section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Globe size={14} />
              Regionale Pakete &amp; OCR
            </h3>
            <div className="diag-option-list">
              {FOOD_PACKS.map((pack) => {
                const isActive = pack.required || enabledPacks.includes(pack.id);
                return (
                  <button
                    key={pack.id}
                    type="button"
                    className={`diag-option ${isActive ? 'active' : ''}`}
                    aria-pressed={isActive}
                    disabled={Boolean(pack.required)}
                    style={pack.required ? { cursor: 'default' } : undefined}
                    onClick={() => {
                      if (!pack.required) onTogglePack(pack.id);
                    }}
                  >
                    <div>
                      <div className="diag-option-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{pack.nameDe}</span>
                        <span className={`badge ${isActive ? 'badge-teal' : 'badge-neutral'}`}>
                          {pack.badge}
                        </span>
                      </div>
                      <div className="diag-option-sub">
                        {pack.descriptionDe}
                        {pack.required ? ' · immer aktiv' : ''}
                      </div>
                    </div>
                    {isActive && <Check size={18} color="var(--primary)" />}
                  </button>
                );
              })}

              <button
                type="button"
                className={`diag-option ${ocrRussian ? 'active' : ''}`}
                aria-pressed={ocrRussian}
                onClick={() => onOcrRussianChange(!ocrRussian)}
              >
                <div>
                  <div className="diag-option-title">Kyrillische Etiketten (RU)</div>
                  <div className="diag-option-sub">
                    Lädt OCR für deu+eng+rus (+1,6 MB Download beim nächsten Etiketten-Scan)
                  </div>
                </div>
                {ocrRussian && <Check size={18} color="var(--primary)" />}
              </button>
            </div>
          </div>

          {/* Vision Model A/B */}
          <div>
            <h3 className="diag-section-title">Vision-Modell (A/B)</h3>
            <div className="diag-option-list">
              <button
                type="button"
                className={`diag-option ${visionVariant === 'fp32' ? 'active' : ''}`}
                onClick={() => onVisionVariantChange('fp32')}
              >
                <div>
                  <div className="diag-option-title">FP32 (43,4 MB · schnell auf CPU)</div>
                  <div className="diag-option-sub">
                    Höhere Genauigkeit &amp; meist schnelleres WASM auf Apple Silicon
                  </div>
                </div>
                {visionVariant === 'fp32' && <Check size={18} color="var(--primary)" />}
              </button>

              <button
                type="button"
                className={`diag-option ${visionVariant === 'int8' ? 'active' : ''}`}
                onClick={() => onVisionVariantChange('int8')}
              >
                <div>
                  <div className="diag-option-title">INT8 (11,3 MB · kompakter Download)</div>
                  <div className="diag-option-sub">
                    Kleinerer Cache &amp; weniger RAM-Bedarf bei langsamer Mobilverbindung
                  </div>
                </div>
                {visionVariant === 'int8' && <Check size={18} color="var(--primary)" />}
              </button>
            </div>
          </div>

          {/* Backend A/B */}
          <div>
            <h3 className="diag-section-title">Rechen-Backend (A/B)</h3>
            <div className="diag-option-list">
              <button
                type="button"
                className={`diag-option ${backend === 'wasm' ? 'active' : ''}`}
                onClick={() => onBackendChange('wasm')}
              >
                <div>
                  <div className="diag-option-title">WASM (iOS-Standard)</div>
                  <div className="diag-option-sub">Stabilste Ausführung in Safari &amp; iOS PWA</div>
                </div>
                {backend === 'wasm' && <Check size={18} color="var(--primary)" />}
              </button>

              <button
                type="button"
                className={`diag-option ${backend === 'webgpu' ? 'active' : ''}`}
                onClick={() => onBackendChange('webgpu')}
              >
                <div>
                  <div className="diag-option-title">WebGPU (iOS 26+ A/B)</div>
                  <div className="diag-option-sub">
                    {diag && !diag.hasWebGpu
                      ? 'Auf diesem Gerät nicht verfügbar (fällt ggf. zurück)'
                      : 'Experimentelle GPU-Beschleunigung für Benchmarks'}
                  </div>
                </div>
                {backend === 'webgpu' && <Check size={18} color="var(--primary)" />}
              </button>
            </div>
          </div>

          {/* iOS PWA Tip */}
          {diag && diag.isIos && !diag.isStandalonePwa && (
            <div className="banner banner-info">
              <Share size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="banner-content">
                <div className="banner-title">Tipp für dauerhaften Offline-Speicher</div>
                <div>
                  Tippe in Safari auf <strong>Teilen</strong> →{' '}
                  <strong>„Zum Home-Bildschirm“</strong>. Sonst löscht iOS-ITP den
                  Modell-Cache nach 7 Tagen Inaktivität.
                </div>
              </div>
            </div>
          )}

          {/* Device & PWA Status */}
          <div className="card" style={{ padding: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <h3 className="diag-section-title" style={{ margin: 0 }}>
                Geräte- &amp; PWA-Status
              </h3>
              <button
                type="button"
                className="btn-ghost"
                style={{ minHeight: 32, padding: '4px 8px', fontSize: 12 }}
                onClick={() => void loadData()}
                disabled={isRefreshing}
              >
                <RefreshCw size={13} />
                Aktualisieren
              </button>
            </div>

            {!diag ? (
              <div className="empty-state" style={{ padding: 12 }}>
                Lade Gerätedaten…
              </div>
            ) : (
              <div className="diag-kv-list">
                <div className="diag-kv">
                  <span className="diag-kv-key">Plattform</span>
                  <span className="diag-kv-val">
                    {diag.isIos
                      ? `iOS ${diag.iosVersion ?? ''}`.trim()
                      : diag.platform || 'Unbekannt'}
                    {diag.isSafari ? ' · Safari' : ''}
                  </span>
                </div>
                <div className="diag-kv">
                  <span className="diag-kv-key">Standalone-PWA</span>
                  <span
                    className={`diag-kv-val ${
                      diag.isStandalonePwa ? 'diag-val-ok' : 'diag-val-warn'
                    }`}
                  >
                    {diag.isStandalonePwa ? 'Ja (installiert)' : 'Nein (Browser-Tab)'}
                  </span>
                </div>
                <div className="diag-kv">
                  <span className="diag-kv-key">WebGPU / SAB / COI</span>
                  <span className="diag-kv-val">
                    {diag.hasWebGpu ? 'Ja' : 'Nein'} ·{' '}
                    {diag.hasSharedArrayBuffer ? 'Ja' : 'Nein'} ·{' '}
                    {diag.crossOriginIsolated ? 'Ja' : 'Nein'}
                  </span>
                </div>
                <div className="diag-kv">
                  <span className="diag-kv-key">CPU-Kerne / RAM</span>
                  <span className="diag-kv-val">
                    {diag.hardwareConcurrency ?? '–'} ·{' '}
                    {diag.deviceMemoryGb ? `${diag.deviceMemoryGb} GB` : '–'}
                  </span>
                </div>
                <div className="diag-kv">
                  <span className="diag-kv-key">Speicher (belegt / Quota)</span>
                  <span className="diag-kv-val">
                    {formatBytes(diag.storageUsageBytes)} /{' '}
                    {formatBytes(diag.storageQuotaBytes)}
                  </span>
                </div>
                <div className="diag-kv">
                  <span className="diag-kv-key">Persistent Storage</span>
                  <span
                    className={`diag-kv-val ${
                      diag.storagePersisted ? 'diag-val-ok' : 'diag-val-warn'
                    }`}
                  >
                    {diag.storagePersisted === undefined
                      ? 'unbekannt'
                      : diag.storagePersisted
                        ? 'Geschützt'
                        : 'Nicht geschützt'}
                  </span>
                </div>
                <div className="diag-kv">
                  <span className="diag-kv-key">Modell-Cache</span>
                  <span className="diag-kv-val">
                    {cacheStatus
                      ? `${CACHE_BACKEND_LABELS[cacheStatus.backend]} · ${formatBytes(cacheStatus.totalBytes)}`
                      : 'Lade…'}
                  </span>
                </div>
              </div>
            )}

            {cacheStatus && cacheStatus.cachedModels.length > 0 && (
              <div
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                }}
              >
                {cacheStatus.cachedModels.map((m) => (
                  <div
                    key={m.name}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {m.name}
                    </span>
                    <span style={{ fontWeight: 650, flexShrink: 0 }}>
                      {formatBytes(m.bytes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Maintenance Actions */}
          <div className="diag-actions-grid">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleClearCache()}
            >
              <HardDrive size={15} />
              Cache leeren
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleReleaseRam()}
            >
              <Zap size={15} />
              RAM freigeben
            </button>
          </div>

          {/* Benchmark History */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <h3 className="diag-section-title" style={{ margin: 0 }}>
                Benchmark-Historie ({runs.length})
              </h3>
              {runs.length > 0 && (
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }}
                  onClick={handleClearHistory}
                >
                  <Trash2 size={13} />
                  Leeren
                </button>
              )}
            </div>

            {runs.length === 0 ? (
              <div className="card-subtle empty-state">
                Noch keine Läufe aufgezeichnet. Starte eine Bildanalyse, um Zeiten zu
                messen.
              </div>
            ) : (
              <div className="diag-option-list">
                {runs.slice(0, 15).map((run) => (
                  <div key={run.id} className="bench-card">
                    <div className="bench-top">
                      <span style={{ fontWeight: 750 }}>
                        {ROUTE_LABELS[run.route]}
                        {run.modelVariant ? ` · ${run.modelVariant.toUpperCase()}` : ''}
                      </span>
                      <span className="badge badge-neutral">
                        {run.backend.toUpperCase()}
                      </span>
                    </div>
                    <div className="bench-metrics">
                      <span>
                        Gesamt: <strong>{Math.round(run.totalMs)} ms</strong>
                      </span>
                      <span>
                        Inferenz: <strong>{Math.round(run.inferenceMs)} ms</strong>
                      </span>
                      <span>
                        Pre: <strong>{Math.round(run.preprocessMs)} ms</strong>
                      </span>
                      {run.coldStartMs !== undefined && (
                        <span>
                          Cold: <strong>{Math.round(run.coldStartMs)} ms</strong>
                        </span>
                      )}
                      {run.warmStartMs !== undefined && (
                        <span>
                          Warm: <strong>{Math.round(run.warmStartMs)} ms</strong>
                        </span>
                      )}
                      {run.modelDownloadMs !== undefined && run.modelDownloadMs > 0 && (
                        <span>
                          Download: <strong>{Math.round(run.modelDownloadMs)} ms</strong>
                        </span>
                      )}
                      <span>
                        {run.imageWidth}×{run.imageHeight}
                      </span>
                    </div>
                    {run.error && (
                      <div style={{ color: 'var(--danger)', marginTop: 4 }}>
                        Fehler: {run.error}
                      </div>
                    )}
                    {run.notes && (
                      <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>
                        {run.notes}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            style={{ flex: 1, fontSize: 14 }}
            disabled={!diag}
            onClick={() => void handleCopyJson()}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? 'Kopiert' : 'JSON kopieren'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1, fontSize: 14 }}
            disabled={!diag}
            onClick={handleDownloadJson}
          >
            <Download size={16} />
            JSON laden
          </button>
        </div>
      </div>
    </div>
  );
}
