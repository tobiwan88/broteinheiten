# AGENTS.md — Broteinheiten PWA

Code-agent guide for `/Users/tobi/.t3/projects/broteinheiten`. Read this first before editing.

## Product Goal & UX Non-Negotiables
- **Audience:** People with diabetes (e.g., everyday home use + being a guest at cafés, family visits, restaurants where no barcode/label exists).
- **Strict 3-step UX:** **1. Bild** (live camera / upload) → **2. Vorschläge** (Top-3 self-checkout cards OR barcode/OCR nutrition result) → **3. Bestätigung („So viele BE sind es“)** with big deterministic BE/KE numbers, `Klein / Mittel / Groß`, quantity stepper, and 1-tap clarifying variants (e.g., praline filling, bread type, breaded vs. plain).
- **Never** turn the main flow into a giant search table or spreadsheet. Keep diagnostics/benchmarks tucked inside the secondary **Labor** drawer.
- **Deterministic BE/KE math only:** Never ask an LLM/ML model to guess BE directly. Always compute deterministically via `src/lib/beCalculator.ts` (`BE = carbs / 12`, `KE = carbs / 10`).

## Quick Commands
```bash
npm run dev               # Start Vite dev server (localhost:5173, serves /ort/ raw via plugin)
npm run lint              # ESLint (strict React Hooks + no-use-before-define TDZ guard)
npm run typecheck         # tsc --noEmit
npm run test              # Vitest unit tests (src/lib/__tests__/)
npm run test:e2e          # Playwright E2E (Chrome + WebKit/Safari, real ONNX WASM + Tesseract OCR)
npm run build             # Copy WASM assets + tsc + Vite production PWA build
npm run build:embeddings  # Recompute 512-dim MobileCLIP2-S0 text embeddings -> public/models/food-embeddings.json
```

## Critical Technical Invariants (Do Not Break!)
1. **Apple MobileCLIP2-S0 Preprocessing (`src/lib/vision.ts` & `scripts/build-embeddings.mjs`):**
   - Official `timm/MobileCLIP2-S0-OpenCLIP` expects **raw RGB `[0, 1]`** (`IMAGE_MEAN = [0, 0, 0]`, `IMAGE_STD = [1, 1, 1]`).
   - Do **NOT** apply ImageNet mean/std subtraction (the Hugging Face ONNX README snippet is wrong on this and destroys zero-shot accuracy).
2. **iOS Safari / WebKit Memory & WASM Limits:**
   - Default backend on iOS: single-threaded `wasm` (`numThreads = 1`, `simd = true`, `proxy = false`, `wasmPaths = '/ort/'`) inside the dedicated Web Worker (`src/workers/vision.worker.ts`).
   - Never rely on `SharedArrayBuffer` or `COOP/COEP` headers.
   - Keep only one ML session loaded at a time; always serialize worker messages via the promise queue; always call `tensor.dispose()`, `bitmap.close()`, and reset temporary `<canvas>` to `width = 0; height = 0`.
3. **Vite Dev Server `/ort/` Middleware (`vite.config.ts`):**
   - `serveOrtPublicPlugin` serves `public/ort/*.{mjs,wasm}` raw during `npm run dev` so Vite does not block `onnxruntime-web`'s dynamic `import('/ort/...')`. Keep this plugin intact.
4. **No Double Model Caching (`vite.config.ts` & `src/lib/cache.ts`):**
   - Hugging Face ONNX models are cached exclusively by `src/lib/cache.ts` (OPFS preferred, Cache API fallback). Do **not** add `huggingface.co` to Workbox `runtimeCaching`.
5. **No TDZ / React-Hooks Violations:**
   - Run `npm run lint` and `npm run test:e2e` after changes to `src/lib/`, `src/workers/`, `vite.config.ts`, or `src/components/CameraCapture.tsx`.

## Architecture & File Map
- **Data & Regional Packs:**
  - `src/data/foods.ts` — Core German food catalog (`de-core`), `FOOD_PACKS` registry, `getFoodsByPacks()`.
  - `src/data/packs/eastEurope.ts` — Optional regional pack (`east-europe`).
  - `scripts/build-embeddings.mjs` → `public/models/food-embeddings.json` — Precomputed 512-dim L2-normalized MobileCLIP2-S0 text embeddings + `labelAnchor`/`foodAnchor`.
  - **Adding foods or packs:** Add `FoodItem`s with `pack`, `promptsEn`, `portions`, optional `variants` & `aliasesDe`, add emojis in `src/components/foodMeta.ts`, then run `npm run build:embeddings`.
- **Client-Side ML, OCR & Barcode Pipeline (`src/lib/`, `src/workers/`):**
  - `src/lib/pipeline.ts` — Orchestrates Barcode → Canvas Precheck → OCR / MobileCLIP2 Vision cascade.
  - `src/lib/barcode.ts` — `barcode-detector` (`zxing-wasm` self-hosted at `/wasm/zxing_reader.wasm`) + Open Food Facts API v2.
  - `src/lib/precheck.ts` — <30 ms Canvas heuristic (Sobel edge density, HSV saturation, projection periodicity).
  - `src/lib/ocr.ts` & `src/lib/nutritionParser.ts` — Serialized `tesseract.js` v7 (`deu+eng`, optional `rus`) + deterministic DE/EN/RU nutrition table parser.
  - `src/lib/vision.ts` & `src/workers/vision.worker.ts` — MobileCLIP2-S0 ONNX worker (`fp32` 43.4 MB / `int8` 11.3 MB) + `runLiveVisionFrame()` (72% center crop, skip-if-busy) for live webcam preview.
  - `src/lib/cache.ts` & `src/lib/diagnostics.ts` — OPFS/Cache-API model store, Jetsam crash marker, benchmark history.
- **UI (`src/App.tsx`, `src/components/`):**
  - `CameraCapture.tsx` (Step 1 + live webcam viewfinder + opt-in Live-Erkennung)
  - `SuggestionsView.tsx` (Step 2 + Top-3 cards + Barcode/OCR confirmation + on-demand search)
  - `ConfirmationView.tsx` (Step 3 + deterministic BE/KE + portions + variants)
  - `MealSummaryModal.tsx` & `DiagnosticsPanel.tsx` (Meal tray + Lab/iPhone benchmark drawer)
- **Research Docs (`docs/`):**
  - `docs/RESEARCH.md` — iOS Safari WebKit limits, model comparisons, caching, hybrid threshold.
  - `docs/research-diabetes-db.md` — German diabetes DBs (BLS 4.0 `CC BY 4.0`!) & client-side SQLite analysis.
  - `docs/research-de-alltag-gast.md` — Everyday Germany & "being a guest / eating out" BE food catalog research.
- **Tests:**
  - `src/lib/__tests__/` — Vitest unit tests (`beCalculator`, `nutritionParser` DE/EN/RU).
  - `e2e/broteinheiten.spec.ts` & `e2e/fixtures/` — Playwright E2E suite (Chrome + WebKit) with real food photos and nutrition label PNGs.
