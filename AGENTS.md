# AGENTS.md — Broteinheiten (SvelteKit 3 + Svelte 5)

Code-agent guide for `/Users/tobi/.t3/projects/broteinheiten`. Keep docs lean — code is the source of truth.

## Product & Design (Optic × Glas)
- **Audience:** People with diabetes (everyday meals at home + guests at cafés/restaurants).
- **3-step flow:** Fullscreen live camera (`CameraView`) → `SuggestionsSheet` (Top-3 / barcode / OCR) → `ResultSheet` (deterministic BE/KE, `Klein / Mittel / Groß`, quantity stepper, 1-tap variants, `Bestätigen` / `Abbrechen`).
- **Visual language:** Dark frosted camera glass over live viewfinder (`#121314` / `--glass-bg`; white text ≥ 4.5:1 even over a white camera image), warm off-white sheets (`#F6F5F1` / `#ECEAE4`), single sage accent (`#3F7A5C`, as small text `--accent-strong`), `tabular-nums`, **0 Emojis**, **0 % confidence numbers**.
- **Accessibility:** tap targets ≥ 44 px, sizes in `rem`, usable at 320 px and 200 % text.
- **Deterministic math only:** Always calculate via `#lib/core/be/calculator.ts` (`BE = carbs / 12`, `KE = carbs / 10`).

## Commands
```bash
npm run dev               # Vite dev server (localhost:5173, serves /ort/ raw)
npm run check             # svelte-kit sync && svelte-check (strict TS + runes + a11y) + service worker types
npm run typecheck         # Alias for npm run check
npm run lint              # ESLint (TS + Svelte + TDZ guard)
npm run test              # Vitest unit tests (src/lib/{core,state}/__tests__/)
npm run test:e2e          # Playwright E2E (Chrome + WebKit, real ONNX WASM + Tesseract OCR)
npm run test:e2e:offline  # Warm session offline (dev server)
npm run test:e2e:cold-start  # Production builds: offline setup, cold launch, interrupted update
npm run build             # Copy WASM assets + SvelteKit production build (adapter-vercel)
npm run build:embeddings  # Recompute 512-dim MobileCLIP2-S0 embeddings -> static/models/food-embeddings.json
npm run import:bls4 -- <xlsx>  # Rebuild full BLS 4.0 catalog -> static/data/bls4-catalog.json
npm run bench:ocr / bench:vision  # Recognition benchmarks (run the matching :fetch first)
```

## Critical Invariants
1. **Imports:** Always use **`#lib/*`** (`package.json` `imports`), never `$lib/*`.
2. **Vision preprocessing (`vision.ts`, `scripts/build-embeddings.mjs`):** `timm/MobileCLIP2-S0-OpenCLIP` **FP32 only** with raw RGB `[0, 1]` (`IMAGE_MEAN = [0, 0, 0]`, `IMAGE_STD = [1, 1, 1]`). Do not apply ImageNet normalization or re-enable INT8.
3. **iOS Safari memory hygiene:** Single-threaded WASM (`numThreads = 1`, `simd = true`, `proxy = false`, `wasmPaths = '/ort/'`) in `vision.worker.ts`; no `SharedArrayBuffer` / COOP-COEP; never keep Vision, Tesseract and PP-OCR (`paddle.worker.ts`) loaded simultaneously (`exclusive.ts` ends one before the next; the PP-OCR worker lives for one reading and holds one recognition model); dispose tensors, close `ImageBitmap`, and reset temporary canvases (`width = 0; height = 0`).
4. **Dev `/ort/` middleware (`vite.config.ts`):** Keep `serveOrtPublicPlugin` intact so Vite serves `static/ort/*.{mjs,wasm}` raw.
5. **Single model cache (`cache.ts`):** OPFS preferred, Cache API fallback — no duplicate caching.
6. **UI separation:** Svelte 5 runes only (`$props`, `$state`, `$derived`, `$effect`); no ML, cache, parser, or storage logic inside `src/lib/ui/`.

## Structure
- **`src/lib/ui/`:** Presentation only. Camera (`CameraView`, `TopOverlay`, `BottomDock`), one component per sheet (`*Sheet`) on the shared `BottomSheet` shell (modal/docked, Escape stack, focus return), plus their forms and rows. `PreferencesSheet` holds language, recognition (food packs, Cyrillic labels), `OfflineSetup`, install help and the medical notice.
- **`src/lib/ui/lab/`:** Sections of `ObservabilitySheet` (Labor), including the switch for the experimental label reader PP-OCR (off by default; while off, nothing of it is loaded, precached or part of the offline setup). Hidden entry: activate the version number in the settings five times (tap or Enter/Space).
- **`src/lib/state/`:** Rune stores (`*.svelte.ts`; persistence via `persisted.svelte.ts`), `i18n.ts`, `*essages.ts` (German source text → English, Russian).
- **`src/lib/core/`:** Framework-free logic. `be/` (calculator, amounts), `catalog/` (foods, drinks, BLS, search, `packs/`), `meal/`, `ml/` (pipeline, vision, OCR, nutrition parser, barcode, cache), `observability/`, `storage.ts`.
- **`src/service-worker/`:** App shell precache and runtime cache (ORT, ZXing, Tesseract; refreshed by content hash). Own `tsconfig.json`, production builds only.
- **`src/routes/`:** Single page plus `api/health` and `api/barcode/[code]`.
- **`src/app.css`:** Design tokens, camera scrim, shared tap targets.
- **`static/`:** Icons, manifest, `models/food-embeddings.json`, `data/bls4-catalog.json` (full BLS 4.0, 7,140 foods), `ort/`, `wasm/`, `tesseract/`, `tessdata/`. `sw.js` only removes the v0.1 service worker.
- **Docs:** [docs/RESEARCH.md](docs/RESEARCH.md) (archive) · [offline test plan](e2e/OFFLINE-TEST-PLAN.md) · fixture licenses: [e2e/fixtures/README.md](e2e/fixtures/README.md).
