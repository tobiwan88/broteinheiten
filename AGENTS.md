# AGENTS.md — Broteinheiten (SvelteKit 3 + Svelte 5)

Code-agent guide for `/Users/tobi/.t3/projects/broteinheiten`. Read this first before editing.

## Product Goal & UX Non-Negotiables
- **Audience:** People with diabetes (everyday home use + being a guest at cafés, family visits, restaurants where no barcode/label exists).
- **Strict 3-step UX:** **1. Bild** (live camera / upload) → **2. Vorschläge** (Top-3 self-checkout cards OR barcode/OCR nutrition result) → **3. Bestätigung („So viele BE sind es“)** with big deterministic BE/KE numbers, `Klein / Mittel / Groß`, quantity stepper, and 1-tap clarifying variants.
- **Calm Swiss / Apple-Health UI:** Bright neutral surface (`#F8F7F4` / `#FFFFFF`), ink `#141618`, muted `#646A73`, single medical accent `#0B7A66`, 1-px hairlines, `tabular-nums`, 48–54 px touch targets. Diagnostics/benchmarks/vitals stay tucked inside the secondary **Labor** sheet.
- **Deterministic BE/KE math only:** Never ask an LLM/ML model to guess BE directly. Always compute deterministically via `#lib/core/be/calculator.ts` (`BE = carbs / 12`, `KE = carbs / 10`).

## Quick Commands
```bash
npm run dev               # Start SvelteKit + Vite dev server (localhost:5173, serves /ort/ raw)
npm run check             # svelte-kit sync && svelte-check (strict TS + a11y + runes)
npm run typecheck         # Alias for npm run check
npm run lint              # ESLint (TS + svelte + no-use-before-define TDZ guard)
npm run test              # Vitest unit tests (src/lib/core/__tests__/)
npm run test:e2e          # Playwright E2E (Chrome + WebKit/Safari, real ONNX WASM + Tesseract OCR)
npm run build             # Copy WASM assets + Vite/SvelteKit production build (adapter-vercel)
npm run build:embeddings  # Recompute 512-dim MobileCLIP2-S0 text embeddings -> static/models/food-embeddings.json
npm run import:bls4       # Rebuild compact BLS 4.0 background catalog -> static/data/bls4-catalog.json
```

## Critical Technical Invariants (Do Not Break!)
1. **SvelteKit 3 Imports (`#lib/*`):**
   - Use **`#lib/*`** (configured via `package.json` `imports`) instead of `$lib/*` across routes and components.
2. **Apple MobileCLIP2-S0 Preprocessing (`src/lib/core/ml/vision.ts` & `scripts/build-embeddings.mjs`):**
   - Official `timm/MobileCLIP2-S0-OpenCLIP` expects **raw RGB `[0, 1]`** (`IMAGE_MEAN = [0, 0, 0]`, `IMAGE_STD = [1, 1, 1]`).
   - Do **NOT** apply ImageNet mean/std subtraction.
3. **iOS Safari / WebKit Memory & WASM Limits:**
   - Default backend on iOS: single-threaded `wasm` (`numThreads = 1`, `simd = true`, `proxy = false`, `wasmPaths = '/ort/'`) inside `src/lib/core/ml/vision.worker.ts`.
   - Never rely on `SharedArrayBuffer` or `COOP/COEP` headers.
   - Keep only one ML session loaded at a time; serialize worker messages; always dispose tensors, close `ImageBitmap`, reset temporary `<canvas>` to `width = 0; height = 0`, and delay `URL.revokeObjectURL` on downloads.
4. **Vite Dev Server `/ort/` Middleware (`vite.config.ts`):**
   - `serveOrtPublicPlugin` serves `static/ort/*.{mjs,wasm}` raw during `npm run dev` so Vite does not block `onnxruntime-web`'s dynamic `import('/ort/...')`. Keep this plugin intact.
5. **No Double Model Caching (`src/lib/core/ml/cache.ts`):**
   - Hugging Face ONNX models are cached exclusively by `cache.ts` (OPFS preferred, Cache API fallback).
6. **UI Separation:**
   - Components in `src/lib/ui/` use Svelte 5 Runes (`$props()`, `$state()`, `$derived()`, `$effect()`) and contain **no** ML, cache, parser, or storage logic — they only consume `#lib/state/*.svelte.ts` and pure helpers in `#lib/core/`.

## Architecture & File Map
- **Routes & Server API (`src/routes/`):**
  - `src/routes/+layout.svelte` — Global shell, header (`BE`/`KE` switch, `Labor`), sticky bottom meal bar, mounts `MealSheet` & `ObservabilitySheet`, initializes Web Vitals & crash marker.
  - `src/routes/+page.svelte` — Lean 3-step orchestrator (`CameraStep` → `SuggestionsStep` → `ConfirmStep` + `BrowseSheet` + toast).
  - `src/routes/api/health/+server.ts` — Health endpoint (`{ ok: true, runtime: 'sveltekit' }`).
  - `src/routes/api/barcode/[code]/` — Server-side Open Food Facts proxy.
- **Reactive State (`src/lib/state/`):**
  - `settings.svelte.ts` — Persisted `unitMode`, `analysisMode`, `visionVariant`, `backend`, `enabledPacks`, `ocrRussian`.
  - `meal.svelte.ts` — Persisted meal entries with derived totals (`totalCarbs`, `totalBe`, `totalKe`, `count`).
  - `session.svelte.ts` — Current 3-step analysis flow, image preview URL lifecycle, crash marker check.
- **UI Components (`src/lib/ui/`):**
  - `CameraStep.svelte` — Step 1: live camera viewfinder, opt-in `Live-Erkennung` (72% center crop, skip-if-busy), upload/drag-drop, quick bar (`Getränk` / `Kategorien & BLS 4.0`), mode & pack chips, quick picks.
  - `SuggestionsStep.svelte` — Step 2: photo preview, progress, error fallback, Top-3 vision cards + category chips, or editable barcode/OCR result.
  - `ConfirmStep.svelte` — Step 3: hero deterministic BE/KE readout, 1-tap variants, `Klein / Mittel / Groß` (`ml` for liquids), quantity stepper, slider + direct input, bakery spread chips.
  - `BrowseSheet.svelte` — Bottom sheet with lazy BLS 4.0 loading, umlaut-tolerant search, deduplication, category tabs.
  - `MealSheet.svelte` — Meal tray bottom sheet with totals and item removal.
  - `ObservabilitySheet.svelte` — Lab drawer: Web Vitals, Performance Spans (P50/P95/Max), A/B ML toggles, device/cache/RAM controls, benchmark history, JSON copy/export.
- **Core (`src/lib/core/`):**
  - `be/calculator.ts` — Pure deterministic BE/KE & German decimal formatting.
  - `catalog/` — `foods.ts`, `drinks.ts`, `bls.ts`, `meta.ts`, `packs/{auswaerts,eastEurope}.ts`.
  - `ml/` — `pipeline.ts`, `barcode.ts`, `precheck.ts`, `ocr.ts`, `nutritionParser.ts`, `vision.ts`, `vision.worker.ts`, `cache.ts`.
  - `observability/` — `spans.ts`, `vitals.ts`, `diagnostics.ts`.
  - `__tests__/` — Vitest unit tests (`beCalculator`, `bls`, `nutritionParser`, `spans`).
- **Static Assets (`static/`):**
  - `static/models/food-embeddings.json` — Precomputed 512-dim MobileCLIP2-S0 text embeddings.
  - `static/data/bls4-catalog.json` — Compact BLS 4.0 nutrition catalog.
  - `static/ort/` & `static/wasm/zxing_reader.wasm` — Self-hosted ONNX Runtime & ZXing WASM binaries.
- **Tests:**
  - `e2e/broteinheiten.spec.ts` & `e2e/fixtures/` — Playwright E2E suite (Chrome + WebKit).
