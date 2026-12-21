# AGENTS.md — Broteinheiten (SvelteKit 3 + Svelte 5)

Code-agent guide for `/Users/tobi/.t3/projects/broteinheiten`. Keep docs lean — code is the source of truth.

## Product & Design (Optic × Glas)
- **Audience:** People with diabetes (everyday meals at home + guests at cafés/restaurants).
- **3-step flow:** Fullscreen live camera (`CameraView`) → `SuggestionsSheet` (Top-3 / barcode / OCR) → `ResultSheet` (deterministic BE/KE, `Klein / Mittel / Groß`, quantity stepper, 1-tap variants, `Bestätigen` / `Abbrechen`).
- **Visual language:** Dark frosted camera glass over live viewfinder (`#121314` / `rgba(24,24,24,0.42)`), warm off-white sheets (`#F6F5F1` / `#ECEAE4`), single sage accent (`#3F7A5C`), `tabular-nums`, **0 Emojis**, **0 % confidence numbers**.
- **Deterministic math only:** Always calculate via `#lib/core/be/calculator.ts` (`BE = carbs / 12`, `KE = carbs / 10`).

## Commands
```bash
npm run dev               # Vite dev server (localhost:5173, serves /ort/ raw)
npm run check             # svelte-kit sync && svelte-check (strict TS + runes + a11y)
npm run typecheck         # Alias for npm run check
npm run lint              # ESLint (TS + Svelte + TDZ guard)
npm run test              # Vitest unit tests (src/lib/core/__tests__/)
npm run test:e2e          # Playwright E2E (Chrome + WebKit, real ONNX WASM + Tesseract OCR)
npm run test:e2e:cold-start  # Production build: offline setup + cold offline launch
npm run build             # Copy WASM assets + SvelteKit production build (adapter-vercel)
npm run build:embeddings  # Recompute 512-dim MobileCLIP2-S0 embeddings -> static/models/food-embeddings.json
npm run import:bls4       # Rebuild BLS 4.0 catalog -> static/data/bls4-catalog.json
```

## Critical Invariants
1. **Imports:** Always use **`#lib/*`** (`package.json` `imports`), never `$lib/*`.
2. **Vision preprocessing (`vision.ts`, `scripts/build-embeddings.mjs`):** `timm/MobileCLIP2-S0-OpenCLIP` **FP32 only** with raw RGB `[0, 1]` (`IMAGE_MEAN = [0, 0, 0]`, `IMAGE_STD = [1, 1, 1]`). Do not apply ImageNet normalization or re-enable INT8.
3. **iOS Safari memory hygiene:** Single-threaded WASM (`numThreads = 1`, `simd = true`, `proxy = false`, `wasmPaths = '/ort/'`) in `vision.worker.ts`; no `SharedArrayBuffer` / COOP-COEP; never keep Vision and OCR workers loaded simultaneously; dispose tensors, close `ImageBitmap`, and reset temporary canvases (`width = 0; height = 0`).
4. **Dev `/ort/` middleware (`vite.config.ts`):** Keep `serveOrtPublicPlugin` intact so Vite serves `static/ort/*.{mjs,wasm}` raw.
5. **Single model cache (`cache.ts`):** OPFS preferred, Cache API fallback — no duplicate caching.
6. **UI separation:** Svelte 5 runes only (`$props`, `$state`, `$derived`, `$effect`); no ML, cache, parser, or storage logic inside `src/lib/ui/`.

## Structure
- **`src/lib/ui/`:** `CameraView` (live viewfinder + auto live recognition pills), `TopOverlay`, `BottomDock`, `BottomSheet` (shared modal/docked shell + Escape stack), `SuggestionsSheet`, `ResultSheet`, `BrowseSheet` (lazy BLS 4.0 + umlaut/fuzzy search), `MealSheet`, `SavedMeals`, `CustomFoodForm`, `DeletableRow`, `PreferencesSheet` (language, install, offline setup), `ObservabilitySheet` (Labor, opened from preferences), `FoodIcon`.
- **`src/lib/state/`:** `settings.svelte.ts`, `meal.svelte.ts`, `session.svelte.ts`, `customFoods.svelte.ts`, `savedMeals.svelte.ts`, `offline.svelte.ts`, `*Messages.ts` (German source text → English, Russian).
- **`src/lib/core/`:** `be/calculator.ts`, `catalog/` (`foods`, `drinks`, `bls`, `meta`, `packs/`), `ml/` (`pipeline`, `vision`, `vision.worker`, `visionModel`, `ocr`, `nutritionParser`, `barcode`, `off`, `image`, `precheck`, `cache`), `observability/` (`spans`, `vitals`, `diagnostics`).
- **`src/routes/`:** `+layout.svelte`, `+page.svelte`, `api/health/+server.ts`, `api/barcode/[code]/+server.ts`.
- **`static/`:** `icon.svg`, `manifest.webmanifest`, `models/food-embeddings.json`, `data/bls4-catalog.json`, `ort/`, `wasm/zxing_reader.wasm`.
- **Archive:** [docs/RESEARCH.md](docs/RESEARCH.md) · E2E fixture licenses: [e2e/fixtures/README.md](e2e/fixtures/README.md).
