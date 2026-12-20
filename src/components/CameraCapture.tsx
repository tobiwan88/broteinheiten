import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  ImagePlus,
  ScanText,
  ShieldCheck,
  Sparkles,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderOpen,
  Globe,
  RefreshCw,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { FOOD_MAP } from '../data/foods.ts';
import type {
  AnalysisMode,
  ExecutionBackend,
  FoodCategory,
  FoodItem,
  FoodPackId,
  VisionModelVariant,
} from '../types/index.ts';
import { formatDecimalDe } from '../lib/beCalculator.ts';
import {
  resetLiveVisionCanvas,
  runLiveVisionFrame,
  type LiveVisionResult,
} from '../lib/vision.ts';
import { getFoodEmoji } from './foodMeta.ts';

interface CameraCaptureProps {
  mode: AnalysisMode;
  visionVariant: VisionModelVariant;
  backend: ExecutionBackend;
  enabledPacks: FoodPackId[];
  onModeChange: (mode: AnalysisMode) => void;
  onTogglePack: (packId: FoodPackId) => void;
  onImageSelected: (file: File) => void;
  onQuickPickFood: (food: FoodItem) => void;
  onOpenBrowse: (initialCategory: FoodCategory | 'all' | 'bls') => void;
  crashMarker?: string | null;
  onDismissCrashMarker: () => void;
}

const QUICK_PICK_IDS = ['apfel', 'mandarine', 'praline', 'broetchen'] as const;

const MODE_OPTIONS: { value: AnalysisMode; label: string }[] = [
  { value: 'auto', label: 'Automatisch' },
  { value: 'label', label: 'Etikett / Tabelle' },
  { value: 'food', label: 'Loses Essen' },
];

export function CameraCapture({
  mode,
  visionVariant,
  backend,
  enabledPacks,
  onModeChange,
  onTogglePack,
  onImageSelected,
  onQuickPickFood,
  onOpenBrowse,
  crashMarker,
  onDismissCrashMarker,
}: CameraCaptureProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const dragDepthRef = useRef(0);
  const cameraEpochRef = useRef(0);
  const mountedRef = useRef(true);
  const capturingRef = useRef(false);
  const liveTimerRef = useRef<number | null>(null);
  const liveLoopEpochRef = useRef(0);

  const [isDragging, setIsDragging] = useState(false);
  const [showQuickPick, setShowQuickPick] = useState(false);

  // Live webcam / camera viewfinder state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  // Opt-in live classification inside viewfinder
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [liveResult, setLiveResult] = useState<LiveVisionResult | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const quickPickFoods = QUICK_PICK_IDS.map((id) => FOOD_MAP[id]).filter(
    (item): item is FoodItem => Boolean(item)
  );

  const stopLiveLoop = useCallback(() => {
    liveLoopEpochRef.current += 1;
    if (liveTimerRef.current !== null) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    resetLiveVisionCanvas();
  }, []);

  const stopCamera = useCallback(() => {
    cameraEpochRef.current += 1;
    stopLiveLoop();
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraOpen(false);
    setLiveResult(null);
    setLiveLoading(false);
    setLiveError(null);
  }, [stopLiveLoop]);

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user' = facingMode) => {
      const epoch = ++cameraEpochRef.current;
      stopLiveLoop();
      setCameraError(null);
      setLiveResult(null);
      setLiveLoading(false);
      setLiveError(null);

      // On insecure LAN HTTP (non-localhost) or browsers without getUserMedia,
      // gracefully fall back to the native camera file picker.
      if (!navigator.mediaDevices?.getUserMedia) {
        cameraInputRef.current?.click();
        return;
      }

      // Stop any existing stream first
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      setCameraReady(false);
      setCameraOpen(true);

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch (innerErr) {
          const innerName = innerErr instanceof DOMException ? innerErr.name : '';
          if (innerName === 'NotAllowedError' || innerName === 'PermissionDeniedError') {
            throw innerErr;
          }
          // Fallback to any available webcam (e.g. desktop MacBook camera)
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (!mountedRef.current || cameraEpochRef.current !== epoch) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        const video = videoRef.current;
        if (!video) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();

        if (!mountedRef.current || cameraEpochRef.current !== epoch) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          if (streamRef.current === stream) {
            streamRef.current = null;
          }
          video.srcObject = null;
          return;
        }

        setCameraReady(true);
      } catch (err) {
        if (!mountedRef.current || cameraEpochRef.current !== epoch) {
          return;
        }
        stopCamera();
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Kamera-Zugriff wurde blockiert. Bitte erlaube die Kamera im Browser oder wähle ein Foto aus der Mediathek.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'Keine Kamera gefunden. Du kannst ein Foto aus der Mediathek wählen oder hierher ziehen.'
          );
        } else if (name === 'AbortError') {
          setCameraError(
            'Kamera-Start wurde abgebrochen. Bitte versuche es erneut oder wähle ein Foto aus der Mediathek.'
          );
        } else {
          setCameraError(
            'Kamera konnte nicht gestartet werden. Bitte wähle ein Foto aus der Mediathek oder ziehe es hierher.'
          );
        }
      }
    },
    [facingMode, stopCamera, stopLiveLoop]
  );

  const handleToggleFacing = () => {
    stopLiveLoop();
    setLiveResult(null);
    setLiveLoading(false);
    setLiveError(null);
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    void startCamera(next);
  };

  const handleToggleLive = () => {
    setLiveEnabled((prev) => {
      const next = !prev;
      if (!next) {
        stopLiveLoop();
        setLiveResult(null);
        setLiveLoading(false);
        setLiveError(null);
      } else {
        setLiveError(null);
        setLiveLoading(true);
      }
      return next;
    });
  };

  const handleLiveQuickPick = (foodId: string) => {
    const food = FOOD_MAP[foodId];
    if (!food) return;
    stopCamera();
    onQuickPickFood(food);
  };

  const handleCaptureFrame = useCallback(() => {
    if (capturingRef.current) return;
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    capturingRef.current = true;
    stopLiveLoop();

    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.width = 0;
      canvas.height = 0;
      capturingRef.current = false;
      setCameraError('Foto konnte nicht erstellt werden. Bitte erneut versuchen.');
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);

    try {
      canvas.toBlob(
        (blob) => {
          // Release canvas backing store immediately (iOS RAM hygiene)
          canvas.width = 0;
          canvas.height = 0;
          capturingRef.current = false;
          if (!blob) {
            setCameraError(
              'Foto konnte nicht gespeichert werden. Bitte erneut auslösen oder ein Bild aus der Mediathek wählen.'
            );
            return;
          }
          stopCamera();
          const file = new File([blob], `kamera-${Date.now()}.jpg`, {
            type: 'image/jpeg',
          });
          onImageSelected(file);
        },
        'image/jpeg',
        0.92
      );
    } catch {
      canvas.width = 0;
      canvas.height = 0;
      capturingRef.current = false;
      setCameraError(
        'Foto konnte nicht erstellt werden. Bitte erneut auslösen oder ein Bild aus der Mediathek wählen.'
      );
    }
  }, [onImageSelected, stopCamera, stopLiveLoop]);

  // Adaptive opt-in live classification loop (setTimeout, pauses when tab hidden)
  useEffect(() => {
    if (!cameraOpen || !cameraReady || !liveEnabled) {
      return;
    }

    const loopEpoch = ++liveLoopEpochRef.current;
    let cancelled = false;
    let hasCompletedFrame = false;

    const clearTimer = () => {
      if (liveTimerRef.current !== null) {
        window.clearTimeout(liveTimerRef.current);
        liveTimerRef.current = null;
      }
    };

    const scheduleNext = (delayMs: number, task: () => Promise<void>) => {
      clearTimer();
      if (cancelled || liveLoopEpochRef.current !== loopEpoch || document.hidden) {
        return;
      }
      liveTimerRef.current = window.setTimeout(() => {
        void task();
      }, delayMs);
    };

    const runOnce = async (): Promise<void> => {
      if (cancelled || liveLoopEpochRef.current !== loopEpoch || document.hidden) {
        return;
      }
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        scheduleNext(400, runOnce);
        return;
      }

      if (!hasCompletedFrame) {
        setLiveLoading(true);
      }

      try {
        const res = await runLiveVisionFrame(video, {
          variant: visionVariant,
          backend,
          enabledPacks,
        });
        if (cancelled || !mountedRef.current || liveLoopEpochRef.current !== loopEpoch) {
          return;
        }
        if (res) {
          hasCompletedFrame = true;
          setLiveLoading(false);
          setLiveError(null);
          setLiveResult(res);
          const pauseMs = Math.max(1200, Math.round(res.inferenceMs * 1.5));
          scheduleNext(pauseMs, runOnce);
        } else {
          scheduleNext(1200, runOnce);
        }
      } catch {
        if (cancelled || !mountedRef.current || liveLoopEpochRef.current !== loopEpoch) {
          return;
        }
        setLiveLoading(false);
        setLiveError('Live-Erkennung pausiert');
        scheduleNext(3000, runOnce);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearTimer();
      } else if (!cancelled && liveLoopEpochRef.current === loopEpoch) {
        scheduleNext(200, runOnce);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleNext(150, runOnce);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimer();
      resetLiveVisionCanvas();
    };
  }, [cameraOpen, cameraReady, liveEnabled, visionVariant, backend, enabledPacks]);

  // Clear video.srcObject whenever viewfinder closes or component unmounts
  useEffect(() => {
    if (!cameraOpen) return;
    const videoEl = videoRef.current;
    return () => {
      if (videoEl) {
        videoEl.srcObject = null;
      }
    };
  }, [cameraOpen]);

  // Stop webcam stream and reset live canvas on unmount so the camera LED always turns off
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cameraEpochRef.current += 1;
      liveLoopEpochRef.current += 1;
      if (liveTimerRef.current !== null) {
        window.clearTimeout(liveTimerRef.current);
        liveTimerRef.current = null;
      }
      resetLiveVisionCanvas();
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    };
  }, []);

  // Allow pressing Space or Enter on desktop while live viewfinder is open
  useEffect(() => {
    if (!cameraOpen || !cameraReady) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopCamera();
      } else if (e.key === ' ' || e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (
          tag !== 'BUTTON' &&
          tag !== 'INPUT' &&
          tag !== 'TEXTAREA' &&
          tag !== 'SELECT'
        ) {
          e.preventDefault();
          handleCaptureFrame();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraOpen, cameraReady, handleCaptureFrame, stopCamera]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      stopCamera();
      onImageSelected(file);
    }
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    if (event.dataTransfer.items && event.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);

    const file = Array.from(event.dataTransfer.files).find((f) =>
      f.type.startsWith('image/')
    );
    if (file) {
      stopCamera();
      onImageSelected(file);
    }
  };

  return (
    <section className="capture-wrapper" aria-label="Schritt 1: Bild aufnehmen">
      {crashMarker && (
        <div className="banner banner-warn" role="status">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner-content">
            <div className="banner-title">Vorherige Analyse wurde unterbrochen</div>
            <div>
              Der Browser musste die letzte Berechnung abbrechen (möglicherweise wegen
              knappem Speicher). Im Labor-Menü kannst du den Speicher freigeben oder
              auf das kompaktere Modell wechseln.
            </div>
          </div>
          <button
            type="button"
            className="banner-dismiss"
            onClick={onDismissCrashMarker}
          >
            Verwerfen
          </button>
        </div>
      )}

      {cameraError && (
        <div className="banner banner-warn" role="alert">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="banner-content">
            <div className="banner-title">Kamera nicht verfügbar</div>
            <div>{cameraError}</div>
          </div>
          <button
            type="button"
            className="banner-dismiss"
            onClick={() => setCameraError(null)}
          >
            OK
          </button>
        </div>
      )}

      <div className="capture-hero">
        <h1 className="capture-title">Wie viele BE sind das?</h1>
        <p className="capture-subtitle">
          Mach ein Foto von deinem Essen, einem Barcode oder der Nährwerttabelle.
        </p>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only-input"
        onChange={handleFileChange}
        aria-label="Foto mit Kamera aufnehmen"
      />
      <input
        ref={libraryInputRef}
        type="file"
        accept="image/*"
        className="sr-only-input"
        onChange={handleFileChange}
        aria-label="Foto aus Mediathek wählen"
      />

      {cameraOpen ? (
        <div className="webcam-card" aria-label="Live-Kamera">
          <div className="webcam-viewport">
            <video
              ref={videoRef}
              className="webcam-video"
              playsInline
              muted
              autoPlay
            />
            {cameraReady && (
              <div className="webcam-focus-frame" aria-hidden="true" />
            )}
            {!cameraReady && (
              <div className="webcam-loading">Kamera wird gestartet…</div>
            )}
            <button
              type="button"
              className={`webcam-live-toggle ${liveEnabled ? 'active' : ''}`}
              aria-pressed={liveEnabled}
              onClick={handleToggleLive}
            >
              <span
                className={`webcam-live-dot ${liveEnabled ? 'active' : ''}`}
                aria-hidden="true"
              />
              <span>Live-Erkennung</span>
            </button>

            <div className="webcam-top-controls">
              <button
                type="button"
                className="webcam-icon-btn"
                onClick={handleToggleFacing}
                aria-label="Kamera wechseln"
                title="Kamera wechseln"
              >
                <RefreshCw size={18} />
              </button>
              <button
                type="button"
                className="webcam-icon-btn"
                onClick={stopCamera}
                aria-label="Kamera schließen"
                title="Schließen"
              >
                <X size={18} />
              </button>
            </div>

            {cameraReady && liveEnabled && (
              <div className="webcam-live-overlay" aria-live="polite">
                {liveLoading && !liveResult ? (
                  <div className="webcam-live-status">Lade Live-Erkennung…</div>
                ) : liveError && !liveResult ? (
                  <div className="webcam-live-status">{liveError}</div>
                ) : liveResult ? (
                  liveResult.labelSimilarity > liveResult.foodSimilarity + 0.03 ? (
                    <button
                      type="button"
                      className="webcam-live-hint"
                      onClick={handleCaptureFrame}
                    >
                      <ScanText size={15} aria-hidden="true" />
                      <span>Sieht nach Etikett aus → Auslösen für OCR</span>
                    </button>
                  ) : (
                    liveResult.candidates.length > 0 && (
                      <div className="webcam-live-pills">
                        {liveResult.candidates.slice(0, 3).map((cand, index) => {
                          const food = FOOD_MAP[cand.foodId];
                          const pct = Math.round(
                            Math.max(0, Math.min(1, cand.confidence)) * 100
                          );
                          return (
                            <button
                              key={cand.foodId}
                              type="button"
                              className={`webcam-live-pill ${index === 0 ? 'top' : ''}`}
                              disabled={!food}
                              onClick={() => handleLiveQuickPick(cand.foodId)}
                              aria-label={`${cand.nameDe}, ${pct} Prozent – direkt auswählen`}
                            >
                              <span aria-hidden="true">
                                {getFoodEmoji(cand.foodId, cand.category)}
                              </span>
                              <span className="webcam-live-pill-name">{cand.nameDe}</span>
                              <span className="webcam-live-pill-pct">{pct} %</span>
                            </button>
                          );
                        })}
                      </div>
                    )
                  )
                ) : null}
              </div>
            )}
          </div>

          <div className="webcam-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              disabled={!cameraReady}
              onClick={handleCaptureFrame}
            >
              <Camera size={22} />
              Auslösen &amp; prüfen
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={() => {
                stopCamera();
                libraryInputRef.current?.click();
              }}
            >
              <ImagePlus size={18} />
              Stattdessen Datei wählen
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`capture-dropzone ${isDragging ? 'dragging' : ''}`}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className="capture-icon-circle" aria-hidden="true">
            <Camera size={32} strokeWidth={2.1} />
          </div>

          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={() => void startCamera(facingMode)}
          >
            <Camera size={22} />
            Essen fotografieren
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => libraryInputRef.current?.click()}
          >
            <ImagePlus size={20} />
            Foto aus Mediathek
          </button>

          <p className="capture-drop-hint">
            {isDragging
              ? 'Bild jetzt loslassen, um die Schätzung zu starten'
              : 'Webcam startet direkt – oder ziehe ein Foto einfach hierher.'}
          </p>
        </div>
      )}

      <div className="quick-browse-row" aria-label="Schnellauswahl ohne Foto">
        <button
          type="button"
          className="quick-browse-btn"
          onClick={() => onOpenBrowse('getraenke')}
        >
          <span className="quick-browse-icon" aria-hidden="true">
            🥤
          </span>
          <span className="quick-browse-text">
            <span className="quick-browse-title">Getränk</span>
            <span className="quick-browse-sub">1 Tap in ml</span>
          </span>
        </button>

        <button
          type="button"
          className="quick-browse-btn"
          onClick={() => onOpenBrowse('all')}
        >
          <span className="quick-browse-icon" aria-hidden="true">
            <FolderOpen size={20} color="var(--primary)" strokeWidth={2.1} />
          </span>
          <span className="quick-browse-text">
            <span className="quick-browse-title">Kategorien &amp; BLS 4.0</span>
            <span className="quick-browse-sub">Suchen &amp; stöbern</span>
          </span>
        </button>
      </div>

      <div className="mode-section">
        <div className="mode-caption">Erkennungsmodus</div>
        <div className="segmented" role="radiogroup" aria-label="Erkennungsmodus">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={mode === opt.value}
              className={`segmented-btn ${mode === opt.value ? 'active' : ''}`}
              onClick={() => onModeChange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="region-chip-row" aria-label="Aktive Lebensmittel-Pakete">
          <button
            type="button"
            className={`region-chip ${enabledPacks.includes('de-auswaerts') ? 'active' : ''}`}
            aria-pressed={enabledPacks.includes('de-auswaerts')}
            onClick={() => onTogglePack('de-auswaerts')}
          >
            <UtensilsCrossed size={13} aria-hidden="true" />
            <span>Zu Gast / Auswärts</span>
            <ChevronRight size={12} aria-hidden="true" style={{ opacity: 0.55 }} />
          </button>

          <button
            type="button"
            className={`region-chip ${enabledPacks.includes('east-europe') ? 'active' : ''}`}
            aria-pressed={enabledPacks.includes('east-europe')}
            onClick={() => onTogglePack('east-europe')}
          >
            <Globe size={13} aria-hidden="true" />
            <span>Osteuropa</span>
          </button>
        </div>
      </div>

      <div className="quick-test-section">
        <button
          type="button"
          className="quick-test-link"
          aria-expanded={showQuickPick}
          onClick={() => setShowQuickPick((prev) => !prev)}
        >
          <Sparkles size={15} />
          Oder ohne Foto testen
          {showQuickPick ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {showQuickPick && (
          <div className="quick-pick-grid" aria-label="Beispiele ohne Foto">
            {quickPickFoods.map((food) => (
              <button
                key={food.id}
                type="button"
                className="quick-pick-card"
                onClick={() => onQuickPickFood(food)}
              >
                <span className="quick-pick-emoji" aria-hidden="true">
                  {getFoodEmoji(food.id, food.category)}
                </span>
                <span>
                  <div className="quick-pick-name">{food.nameDe}</div>
                  <div className="quick-pick-meta">
                    {formatDecimalDe(food.khPer100g)} g KH / 100 g
                  </div>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="capture-privacy-note">
        <ShieldCheck size={14} style={{ flexShrink: 0 }} />
        <span>
          Fotos bleiben lokal auf deinem Gerät (nur Barcodes fragen Open Food Facts ab).
        </span>
      </div>
    </section>
  );
}
