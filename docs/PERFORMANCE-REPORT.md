# Performance- & Qualitäts-Bericht — Broteinheiten

> **Stand:** 2026-12-20  
> **Reproduzierbar mit:** `node scripts/benchmark.mjs` *(optional: `--skip-build`, `--skip-node`, `--skip-browser`, `--browser=chrome|webkit`, `--json=<pfad>`)*  
> **Testsystem:** macOS `darwin 25.6.0 (arm64)` · Apple M4 (10 Cores) · 32 GB RAM · Node `v26.13.1` · Chrome `159.0.8154.108` · WebKit `27.2`  
> **Alle Werte sind echte gemessene Laufzeit- und Build-Kennzahlen** (keine Schätzungen oder Platzhalter).

---

## Executive Summary

| Dimension | FP32 (Standard) | INT8 (Quantisiert) | Einordnung |
| --- | --- | --- | --- |
| **Modellgröße (`vision_model*.onnx`)** | **43,45 MB** (45 555 784 B) | **11,32 MB** (11 866 678 B) | INT8 ist 3,8× kleiner |
| **Vision Top-1 / Top-3 (4 reale Fotos)** | **3/4 (75 %) / 4/4 (100 %)** | **0/4 (0 %) / 0/4 (0 %)** Node & Chrome; **1/4** WebKit | **INT8 ist funktional defekt** (`cos(fp32,int8) ≈ 0`) |
| **Node ONNX Inferenz (Warm P50 / P95)** | **17,49 ms / 19,09 ms** | **55,48 ms / 62,65 ms** | INT8 ist **3,17× langsamer** |
| **Browser WASM Inferenz (Warm)** | Chrome **131–132 ms** · WebKit **128–130 ms** | Chrome **387–396 ms** · WebKit **292–297 ms** | INT8 ist **2,3–3,0× langsamer** |
| **Browser Cold Start (Download + Init + 1. Run)** | Chrome **2 106 ms** · WebKit **2 022 ms** | Chrome **1 078 ms** · WebKit **1 210 ms** | Download dominiert Cold Start (~1,35 s lokal/HF) |
| **Cached Reload (FP32, ohne Session)** | Chrome **365 ms** (`download=0 ms`) | WebKit **1 985 ms** (`download=1 353 ms`) | **Cache-Miss-Bug in WebKit** (`opfs=[]`, `cacheApi=[]`) |
| **OCR `label-de.png` (52 g KH erkannt)** | Cold: Chrome **786 ms** / WebKit **724 ms** | Warm: Chrome **235 ms** / WebKit **257 ms** | Korrekt (`52 g`), Worker-Init ~500 ms |
| **Eager Initial JS (Route `/`)** | **307,4 KB roh / 99,3 KB gzip** | **89,0 %** des gesamten Non-Worker-JS | Enthält `tesseract.js` & `barcode-detector/zxing` **eager** |
| **Build-Dauer & Module (`npm run build`)** | **3 930 ms** | **3 800 Server / 3 862 Client Module** | `lucide-svelte`: **21 Icons genutzt**, 1 686 im Paket |
| **`static/ort/` Gesamtgröße** | **86,99 MB roh / 21,21 MB gzip** (8 Dateien) | Nur `simd-threaded` nötig: **14,18 MB roh / 3,63 MB gzip** | **~72,8 MB** (bzw. **44,5 MB** ohne JSEP) unnötige WASM-Varianten |

---

## 1. Build-, Bundle- & Asset-Analyse

### 1.1 Build-Kennzahlen (`npm run build`)

| Metrik | Gemessener Wert |
| --- | --- |
| Gesamtdauer `npm run build` (`copy-assets && vite build`) | **3 930 ms** |
| Vite-Build-Phasen (Server / Client) | **1,06 s** / **1,21 s** |
| Transformierte Module (Server / Client) | **3 800** / **3 862** |
| `lucide-svelte` genutzte Icons / Dateien im Paket | **21 Icons** (in 7 Dateien) / **1 686 Icon-Dateien** |
| Server-Output gesamt (`.svelte-kit/output/server/`) | **1,87 MB** (1 959 035 B) |

**Genutzte `lucide-svelte`-Icons (21):** `Activity`, `AlertCircle`, `AlertTriangle`, `ArrowLeft`, `Camera`, `ChevronDown`, `Coffee`, `Copy`, `Download`, `ImagePlus`, `LayoutGrid`, `Minus`, `Plus`, `RotateCcw`, `ScanText`, `Search`, `Sparkles`, `Trash2`, `Utensils`, `UtensilsCrossed`, `X` (importiert per Named-Barrel-Import in `BrowseSheet`, `CameraStep`, `ConfirmStep`, `MealSheet`, `ObservabilitySheet`, `SuggestionsStep`, `+layout.svelte`).

### 1.2 Client-Bundle (`.svelte-kit/output/client/_app/immutable/`)

| Kategorie | Dateien | Roh | Gzip (Level 9) |
| --- | --- | --- | --- |
| `chunks/` | 6 | 279,3 KB (286 054 B) | 92,3 KB (94 546 B) |
| `nodes/` | 3 | 64,5 KB (66 014 B) | 20,3 KB (20 744 B) |
| `entry/` | 3 | 1,7 KB (1 736 B) | 0,9 KB (963 B) |
| `assets/` (CSS) | 2 | 31,2 KB (31 935 B) | 6,7 KB (6 814 B) |
| **JS/CSS ohne Worker** | **14** | **376,7 KB** | **120,2 KB** |
| `workers/` (Vision-Worker + ORT-Chunk) | 2 | 196,3 KB (200 981 B) | 56,8 KB (58 163 B) |
| **Client immutable gesamt** | **16** | **573,0 KB** (586 720 B) | **177,0 KB** (181 230 B) |
| **Davon eager auf Route `/` geladen** | **10 JS** | **307,4 KB** (314 818 B) | **99,3 KB** (101 727 B) |

### 1.3 Größte Chunks & Enthaltene Module

| Datei | Roh | Gzip | Erkannte Module |
| --- | --- | --- | --- |
| `_app/immutable/chunks/BAmdRb9u.js` | **177,5 KB** (181 726 B) | **53,5 KB** (54 750 B) | `tesseract.js`, `barcode-detector/zxing`, `food-catalog`, `lucide-icons` **(eager!)** |
| `_app/immutable/workers/vision.worker-ByV3uZmL.js` | **129,0 KB** (132 137 B) | **36,4 KB** (37 312 B) | `onnxruntime-web`, `food-catalog` |
| `_app/immutable/workers/chunks/DtTZ5V-f.js` | **67,2 KB** (68 844 B) | **20,4 KB** (20 851 B) | `onnxruntime-web` |
| `_app/immutable/chunks/g8tqRl40.js` | **57,9 KB** (59 246 B) | **21,9 KB** (22 422 B) | `svelte-runtime` |
| `_app/immutable/nodes/2.Ylppc1jN.js` | **43,8 KB** (44 818 B) | **13,5 KB** (13 803 B) | Route `/` (`+page.svelte` + UI-Komponenten) |
| `_app/immutable/chunks/DDy-9Uo_.js` | **36,8 KB** (37 666 B) | **13,5 KB** (13 872 B) | Lazy Chunk (u. a. `ObservabilitySheet`/Secondary) |
| `_app/immutable/nodes/0.CgtlVNGm.js` | **20,4 KB** (20 873 B) | **6,5 KB** (6 694 B) | Layout `+layout.svelte` |
| `_app/immutable/assets/2.DRCBkuM3.css` | **18,0 KB** (18 433 B) | **3,5 KB** (3 579 B) | Route-CSS |
| `_app/immutable/assets/0.DMI0O3GG.css` | **13,2 KB** (13 502 B) | **3,2 KB** (3 235 B) | Global-CSS |

> **Befund aus Vite-Manifest:** `hasTesseractEager: true` und `hasBarcodeEager: true`. Weil `src/lib/core/ml/pipeline.ts` sowohl `ocr.ts` (`tesseract.js`) als auch `barcode.ts` (`barcode-detector/ponyfill`) statisch importiert, landen beide Bibliotheken im größten eager Chunk (`BAmdRb9u.js`, 177,5 KB roh / 53,5 KB gzip).

### 1.4 Statische Assets & WASM-Binaries (`static/`)

| Asset | Roh | Gzip | Details |
| --- | --- | --- | --- |
| `static/models/food-embeddings.json` | **331,4 KB** (339 399 B) | **86,7 KB** (88 812 B) | **87 Foods** + 2 Anchors, 512-dim FP32 gerundet |
| `static/data/bls4-catalog.json` | **36,5 KB** (37 363 B) | **7,1 KB** (7 291 B) | Kompakter BLS-4.0-Hintergrundkatalog (228 Einträge) |
| `static/wasm/zxing_reader.wasm` | **936,3 KB** (958 792 B) | **403,1 KB** (412 820 B) | Barcode-Decoder (lazy erst bei Scan geladen) |
| `static/ort/ort-wasm-simd-threaded.wasm` | **14,16 MB** (14 848 852 B) | **3,62 MB** (3 792 479 B) | **Aktiv genutzt** (WASM-Backend) |
| `static/ort/ort-wasm-simd-threaded.mjs` | **24,2 KB** (24 738 B) | **8,9 KB** (9 159 B) | **Aktiv genutzt** (WASM-Loader) |
| `static/ort/ort-wasm-simd-threaded.jsep.wasm` | **28,15 MB** (29 520 971 B) | **6,56 MB** (6 876 963 B) | Nur für WebGPU-Backend (optional) |
| `static/ort/ort-wasm-simd-threaded.jsep.mjs` | **46,1 KB** (47 250 B) | **15,4 KB** (15 777 B) | Nur für WebGPU-Backend (optional) |
| `static/ort/ort-wasm-simd-threaded.asyncify.wasm` | **27,42 MB** (28 747 738 B) | **6,77 MB** (7 101 248 B) | **Nicht genutzt** (Dead Asset im Deploy) |
| `static/ort/ort-wasm-simd-threaded.asyncify.mjs` | **52,2 KB** (53 457 B) | **18,9 KB** (19 380 B) | **Nicht genutzt** |
| `static/ort/ort-wasm-simd-threaded.jspi.wasm` | **17,09 MB** (17 920 659 B) | **4,20 MB** (4 405 492 B) | **Nicht genutzt** |
| `static/ort/ort-wasm-simd-threaded.jspi.mjs` | **50,1 KB** (51 321 B) | **18,1 KB** (18 570 B) | **Nicht genutzt** |
| **`static/ort/` gesamt (8 Dateien)** | **86,99 MB** (91 214 986 B) | **21,21 MB** (22 239 068 B) | **44,51 MB** (`asyncify`+`jspi`) ungenutzt |

---

## 2. Vision-Genauigkeit & Latenz in Node (`onnxruntime-node`, 87 Foods)

Preprocessing exakt bit-identisch zu `src/lib/core/ml/vision.ts`: Chromium `createImageBitmap` → quadratischer Center-Crop → 256×256 → Raw RGB `[0, 1]` CHW `Float32`.  
Jedes Foto wurde **1× cold + 5× warm** (= 20 Warm-Inferenzen pro Modellvariante) gemessen.

### 2.1 Modell-Überblick FP32 vs. INT8

| Metrik | `vision_model.onnx` (FP32) | `vision_model_quantized.onnx` (INT8) | Differenz |
| --- | --- | --- | --- |
| Dateigröße | **43,45 MB** (45 555 784 B) | **11,32 MB** (11 866 678 B) | −74 % |
| Download-Zeit (Hugging Face, 1. Lauf) | **7 772 ms** | **2 448 ms** | −68 % |
| `InferenceSession.create` (Node CPU) | **48,45 ms** | **57,13 ms** | +18 % |
| 1. Inferenz (Cold) | **16,27 ms** | **51,32 ms** | **3,15× langsamer** |
| Warm-Inferenz (20×) Min / **P50** / **P95** / Max / Mean | 15,45 / **17,49** / **19,09** / 19,26 / 17,55 ms | 48,46 / **55,48** / **62,65** / 64,11 / 55,85 ms | **3,17× langsamer** |
| **Top-1-Trefferquote (4 reale Fotos)** | **3/4 (75 %)** | **0/4 (0 %)** | Totalausfall |
| **Top-3-Trefferquote (4 reale Fotos)** | **4/4 (100 %)** | **0/4 (0 %)** | Totalausfall |

### 2.2 Ergebnisse je Foto — FP32 (`vision_model.onnx`)

| Datei (Maße) | Erwartet | Rang | Top-1 | Top-2 | Top-3 | Margin (1−2) | Anchor (F−L) | Warm P50 / P95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `apple.jpg` (500×453) | `apfel` | **#1** | Apfel (**0,2892**, 35 %) | Birne (0,1810, 4 %) | Apfelkuchen (0,1755, 4 %) | **0,1082** | +0,0603 | 17,08 / 17,53 ms |
| `banana.jpg` (500×332) | `banane` | **#1** | Banane (**0,2658**, 28 %) | Zitrone (0,1682, 4 %) | Birne (0,1433, 2 %) | **0,0976** | +0,0336 | 17,86 / 17,90 ms |
| `pretzel.jpg` (500×375) | `laugenbrezel` | **#1** | Laugenbrezel (**0,3475**, 45 %) | Brötchen (0,2386, 5 %) | Salzstangen (0,2256, 4 %) | **0,1089** | +0,0872 | 17,20 / 18,22 ms |
| `chocolate.jpg` (500×333) | `praline` / `schokolade` | **#2** | Russische Konfety (0,2418, 13 %) | **Praline (0,2394, 12 %)** | Bonbon (0,2316, 10 %) | **0,0024** | +0,0780 | 18,48 / 19,09 ms |

*Label-Anchors (FP32, `ANCHOR_LABEL_MARGIN = 0,03`):*
- `label-de.png` (1280×1276): `label = 0,2991`, `food = 0,1129`, `Δ(L−F) = +0,1862` → **`margin > 0,03: true`** (15,63 ms)
- `label-ru.png` (1320×970): `label = 0,2407`, `food = 0,0746`, `Δ(L−F) = +0,1661` → **`margin > 0,03: true`** (18,36 ms)

### 2.3 Ergebnisse je Foto — INT8 (`vision_model_quantized.onnx`)

| Datei | Erwartet | Rang | Top-1 | Top-2 | Top-3 | Margin (1−2) | Anchor (F−L) | Warm P50 / P95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `apple.jpg` | `apfel` | **#50** (0,0222) | Plov (0,0844) | Kartoffelsalat (0,0709) | Bratkartoffeln (0,0688) | 0,0135 | −0,0026 | 57,40 / 59,85 ms |
| `banana.jpg` | `banane` | **#77** (−0,0389) | Fischstäbchen (0,0638) | Spätzle (0,0605) | Pommes Frites (0,0547) | 0,0033 | −0,0354 | 55,48 / 57,38 ms |
| `pretzel.jpg` | `laugenbrezel` | **#10** (0,0166) | Gummibärchen (0,0419) | Plov (0,0351) | Halva (0,0323) | 0,0068 | −0,0257 | 53,18 / 53,40 ms |
| `chocolate.jpg` | `praline` / `schokolade` | **#39** (0,0068) | Plov (0,0561) | Bratkartoffeln (0,0443) | Kartoffelsalat (0,0395) | 0,0118 | −0,0207 | 58,45 / 62,65 ms |

*Label-Anchors (INT8):*
- `label-de.png`: `label = 0,0473`, `food = 0,0240`, `Δ(L−F) = +0,0233` → **`margin > 0,03: false`** (56,68 ms)
- `label-ru.png`: `label = 0,0306`, `food = 0,0080`, `Δ(L−F) = +0,0226` → **`margin > 0,03: false`** (57,80 ms)

### 2.4 Quantisierungs-Drift (`cos(emb_fp32, emb_int8)`)

| Bild | `cos(fp32, int8)` | Bedeutung |
| --- | --- | --- |
| `apple.jpg` | **−0,0065** | Vollständig orthogonal (Zufallsrauschen) |
| `banana.jpg` | **+0,0014** | Vollständig orthogonal (Zufallsrauschen) |
| `pretzel.jpg` | **−0,0181** | Vollständig orthogonal (Zufallsrauschen) |
| `chocolate.jpg` | **−0,0248** | Vollständig orthogonal (Zufallsrauschen) |
| `label-de.png` | **+0,0692** | Kollabierte Repräsentation |
| `label-ru.png` | **−0,0017** | Vollständig orthogonal (Zufallsrauschen) |

**Fazit:** Die veröffentlichte Datei `vision_model_quantized.onnx` aus `felixhrdyn/mobileclip2-s0-onnx` liefert gegenüber FP32 unkorrelierte Embeddings (Cosine ≈ 0) und zerstört sowohl die Top-3-Food-Erkennung als auch die `labelAnchor`/`foodAnchor`-Trennung — **bei gleichzeitig ~3× höherer Latenz**.

---

## 3. Echte Browser-Performance (Playwright gegen `vite preview :4179`)

### 3.1 First Load (leerer Cache)

| Browser | Ready (UI sichtbar) | FCP | DCL / Load | Requests | Transfer | Decoded | JS (Dateien) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Chrome 159** | **556 ms** | **72 ms** | 26 / 26 ms | 14 | **125,6 KB** | 377,9 KB | 344,2 KB (11) |
| **WebKit 27.2** | **586 ms** | **100 ms** | 32 / 33 ms | 14 | **126,0 KB** | 378,1 KB | 344,2 KB (11) |

### 3.2 Vision FP32 vs. INT8 im Browser (WASM Single-Thread)

*(App-interne Zeiten aus `localStorage['broteinheiten_benchmark_history']`; `wall` ist die Playwright-E2E-Gesamtzeit inkl. UI-Update.)*

| Browser / Lauf | `downloadMs` | `coldStartMs` | `preprocessMs` | `inferenceMs` | `totalMs` | `wallMs` | Top-3-Ergebnis (Confidence) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Chrome FP32 Cold** (`apple.jpg`) | 1 326 ms | 602 ms | 16 ms | **154 ms** | **2 106 ms** | 2 289 ms | **Apfel (35 %)**, Birne (4 %), Apfelkuchen (4 %) |
| **Chrome FP32 Warm** (`banana.jpg`) | – | – | 15 ms | **132 ms** | **148 ms** | 179 ms | **Banane (28 %)**, Zitrone (4 %), Birne (2 %) |
| **Chrome FP32 Warm** (`pretzel.jpg`) | – | – | 16 ms | **131 ms** | **147 ms** | 176 ms | **Laugenbrezel (45 %)**, Brötchen (5 %), Salzstangen (4 %) |
| **Chrome FP32 Warm** (`chocolate.jpg`) | – | – | 15 ms | **131 ms** | **146 ms** | 178 ms | Russ. Konfety (13 %), **Praline (12 %)**, Bonbon (10 %) |
| **Chrome FP32 Cached Reload** (`apple.jpg`) | **0 ms** (OPFS Hit) | 192 ms | 14 ms | **153 ms** | **365 ms** | 785 ms\* | **Apfel (35 %)**, Birne (4 %), Apfelkuchen (4 %) |
| **Chrome INT8 Cold** (`apple.jpg`) | 389 ms | 241 ms | 15 ms | **428 ms** | **1 078 ms** | 1 280 ms | Plov (3 %), Laugenbrezel (3 %), Käse (2 %) |
| **Chrome INT8 Warm** (`banana.jpg`) | – | – | 15 ms | **387 ms** | **402 ms** | 785 ms\* | Spätzle (4 %), Fischstäbchen (4 %), Pommes (3 %) |
| **Chrome INT8 Warm** (`pretzel.jpg`) | – | – | 14 ms | **396 ms** | **411 ms** | 786 ms\* | Plov (2 %), Gummibärchen (2 %), Bratkartoffeln (2 %) |
| **Chrome INT8 Warm** (`chocolate.jpg`) | – | – | 15 ms | **393 ms** | **408 ms** | 785 ms\* | Plov (4 %), Bratkartoffeln (2 %), Laugenbrezel (2 %) |
| **WebKit FP32 Cold** (`apple.jpg`) | 1 368 ms | 492 ms | 13 ms | **136 ms** | **2 022 ms** | 2 316 ms | **Apfel (35 %)**, Birne (4 %), Apfelkuchen (4 %) |
| **WebKit FP32 Warm** (`banana.jpg`) | – | – | 6 ms | **130 ms** | **137 ms** | 185 ms | **Banane (27 %)**, Zitrone (4 %), Birne (2 %) |
| **WebKit FP32 Warm** (`pretzel.jpg`) | – | – | 4 ms | **129 ms** | **133 ms** | 183 ms | **Laugenbrezel (45 %)**, Brötchen (5 %), Salzstangen (4 %) |
| **WebKit FP32 Warm** (`chocolate.jpg`) | – | – | 5 ms | **128 ms** | **134 ms** | 184 ms | Russ. Konfety (13 %), **Praline (12 %)**, Bonbon (10 %) |
| **WebKit FP32 Cached Reload** (`apple.jpg`) | **1 353 ms** (Miss!) | 485 ms | 4 ms | **136 ms** | **1 985 ms** | 2 289 ms | **Apfel (35 %)**, Birne (4 %), Apfelkuchen (4 %) |
| **WebKit INT8 Cold** (`apple.jpg`) | 371 ms | 512 ms | 5 ms | **317 ms** | **1 210 ms** | 1 293 ms | Gummibärchen (3 %), Laugenbrezel (3 %), Paprika (3 %) |
| **WebKit INT8 Warm** (`banana.jpg`) | – | – | 5 ms | **297 ms** | **303 ms** | 784 ms\* | Klöße (6 %), Spätzle (5 %), Schnitzel (3 %) |
| **WebKit INT8 Warm** (`pretzel.jpg`) | – | – | 4 ms | **295 ms** | **299 ms** | 786 ms\* | **Laugenbrezel (4 %)**, Bonbon (3 %), Plov (2 %) |
| **WebKit INT8 Warm** (`chocolate.jpg`) | – | – | 6 ms | **292 ms** | **298 ms** | 787 ms\* | Laugenbrezel (3 %), Bonbon (3 %), Popcorn (2 %) |

> *\*Messhinweis:* Bei `totalMs ≈ 300–411 ms` springt `wallMs` in Playwright reproduzierbar auf ~785 ms durch Playwrights gestaffeltes `waitFor`-Polling-Intervall. Maßgeblich für die echte App-Performance ist `totalMs` (gemessen in `pipeline.ts` via `performance.now()`).

### 3.3 Persistenter Modell-Cache (nach FP32 + INT8 Durchlauf)

| Browser | OPFS (`broteinheiten-models`) | Cache API (`broteinheiten-models-v1`) | Ergebnis bei Reload |
| --- | --- | --- | --- |
| **Chrome 159** | **2 Dateien** (`fp32`: 45 555 784 B, `int8`: 11 866 678 B) | leer | **Cache Hit (`downloadMs = 0 ms`, `totalMs = 365 ms`)** |
| **WebKit 27.2** | **leer (`[]`)** | **leer (`[]`)** | **Cache Miss (`downloadMs = 1 353 ms`, `totalMs = 1 985 ms`)** |

**Verifizierte Ursache in WebKit 27.2 (`http://127.0.0.1`):**
- `navigator.storage.getDirectory()` wirft sowohl im Main-Thread als auch im Worker `UnknownError: The operation failed for an unknown transient reason (e.g. out of memory).`
- Der Cache-API-Fallback schreibt in WebKit bei einer 3-Byte-Probe erfolgreich (`cacheWriteOk: true`), schlägt aber für die **45,5 MB / 11,9 MB** großen ONNX-Dateien innerhalb von `src/lib/core/ml/cache.ts` still fehl (`catch { return false; }`), ohne dass die App eine Diagnosemeldung anzeigt.

### 3.4 OCR (`label-de.png`, 52 g KH) & Auto-Precheck

| Browser / Szenario | `preprocessMs` | `inferenceMs` | `totalMs` | `wallMs` | Ergebnis / Routing |
| --- | --- | --- | --- | --- | --- |
| **Chrome OCR Cold** (`label-de.png`) | 0 ms | **719 ms** | **786 ms** | 1 284 ms | `"Nährwerte erkannt"`, KH = **52** |
| **Chrome OCR Warm** (`label-de.png`) | 0 ms | **206 ms** | **235 ms** | 284 ms | `"Nährwerte erkannt"`, KH = **52** |
| **Chrome Auto** (`apple.jpg`) | 5 ms | **131 ms** | **154 ms** | 178 ms | `food` · *„Grauzone → Anchor wählt Essen (0.162 vs 0.101)“* |
| **Chrome Auto** (`label-de.png`) | 4 ms | **216 ms** | **245 ms** | 280 ms | `label` · *„Precheck label (0.918)“* |
| **WebKit OCR Cold** (`label-de.png`) | 0 ms | **660 ms** | **724 ms** | 825 ms | `"Nährwerte erkannt"`, KH = **52** |
| **WebKit OCR Warm** (`label-de.png`) | 0 ms | **228 ms** | **257 ms** | 324 ms | `"Nährwerte erkannt"`, KH = **52** |
| **WebKit Auto** (`apple.jpg`) | 14 ms | **131 ms** | **152 ms** | 186 ms | `food` · *„Grauzone → Anchor wählt Essen (0.163 vs 0.102)“* |
| **WebKit Auto** (`label-de.png`) | 12 ms | **220 ms** | **259 ms** | 330 ms | `label` · *„Precheck label (0.91)“* |

---

## 4. Top-5-Bottlenecks & Qualitäts-Hebel (priorisiert nach Impact)

### #1 (Kritisch · Qualität & Latenz) — `vision_model_quantized.onnx` (INT8) ist defekt und 2,3–3,2× langsamer
- **Messwert:** Node ONNX **0/4 Top-3** (`cos(fp32, int8) = −0,0248 … +0,0014`, **55,48 ms** vs. 17,49 ms FP32); Chrome **0/4 Top-3** (**387–396 ms** vs. 131–132 ms); WebKit **1/4** (**292–297 ms** vs. 128–130 ms); Label-Anchor bricht ein (`Δ = 0,0233 < 0,03`).
- **Ursache:** Das externe dynamisch quantisierte Modell aus `felixhrdyn/mobileclip2-s0-onnx` korrumpiert die 512-dim-Embeddings (uniforme Softmax-Konfidenz 2–6 % über 87 Klassen) und erzwingt auf CPU/WASM ohne INT8-Hardwarebeschleunigung teure Dequantisierung.
- **Konkrete Lösung:**
  1. INT8-Option im **Labor**-Sheet sofort deaktivieren oder klar als *„Experimentell / defekt“* sperren, bis ein validiertes Modell vorliegt.
  2. Falls kleinere Downloads benötigt werden: **FP16-Variante** (~22 MB statt 43,45 MB) aus einem verifizierten Export testen — oder selbst per `onnxruntime.quantization` mit Kalibrierungsbildern statisch quantisieren und im Benchmark (`node scripts/benchmark.mjs`) mit `cos(fp32, q) > 0,98` absichern.

### #2 (Hoch · UX & Mobile-Datenverbrauch) — Stiller Cache-Miss in WebKit / Safari-Kontexten
- **Messwert:** Bei identischem Reload lädt Chrome FP32 aus OPFS (**`downloadMs = 0 ms`, `totalMs = 365 ms`**), WebKit hingegen lädt alle **43,45 MB erneut** (**`downloadMs = 1 353 ms`, `totalMs = 1 985 ms`**, `opfsFiles = []`, `cacheApiFiles = []`).
- **Ursache:** In `src/lib/core/ml/cache.ts` nutzt OPFS nur `createWritable()` (auf älterem iOS Safari in Workern nicht unterstützt; in WebKit 27.2 HTTP `UnknownError`), und der Cache-API-Fallback schluckt Fehler bei großen Buffers kommentarlos (`catch { return false; }`).
- **Konkrete Lösung:**
  1. In `vision.worker.ts` für WebKit/Safari **`FileSystemFileHandle.createSyncAccessHandle()`** als primären OPFS-Schreibpfad unterstützen.
  2. In `cache.ts` Fehler beim Speichern (z. B. `QuotaExceededError`, `UnknownError`) in der Rückgabe (`cachePersistError`) protokollieren und im **Labor**-Panel anzeigen statt still zu schlucken.
  3. Cache-Speicherung erst nach `Response`-Cloning/Streaming-Chunks testen und **auf echtem iOS Safari (HTTPS)** verifizieren, da `127.0.0.1` HTTP in WebKit strengere Ephemeral-Limits haben kann.

### #3 (Hoch · First-Load-Bundle) — `tesseract.js` und `barcode-detector/zxing` werden eager geladen
- **Messwert:** **307,4 KB roh / 99,3 KB gzip** (89,0 % des Non-Worker-JS) werden sofort auf `/` geladen, angeführt von `BAmdRb9u.js` (**177,5 KB roh / 53,5 KB gzip**), das `tesseract.js`, `barcode-detector/zxing`, `food-catalog` und Icons vereint.
- **Ursache:** Statische Top-Level-Imports von `barcode.ts` und `ocr.ts` in `src/lib/core/ml/pipeline.ts` verhindern automatisches Code-Splitting für Nutzer, die nur lose Lebensmittel oder Quick-Picks verwenden.
- **Konkrete Lösung:**
  1. In `pipeline.ts` `ocr.ts` (`runOcr`) und `barcode.ts` (`scanBarcodeAndLookup`) per **dynamischem `import()`** erst bei Bedarf (`mode === 'label'` bzw. `auto`/Barcode-Button) laden.
  2. Optional nach dem ersten Idle (`requestIdleCallback`) leicht vorladen, damit die Latenz bei echtem Scan unverändert bleibt.
  3. `ObservabilitySheet` und `BrowseSheet` (inkl. Suchlogik) bei Bedarf ebenfalls erst beim Öffnen nachladen.

### #4 (Mittel · Build-Speed & Deploy-Größe) — `lucide-svelte` Barrel-Imports & ungenutzte `static/ort/`-WASMs
- **Messwert:**
  - `npm run build` transformiert **3 800 Server- / 3 862 Client-Module** (3 930 ms) für nur **21 tatsächlich genutzte Icons** aus einem 1 686-Icon-Paket.
  - `static/ort/` enthält **86,99 MB roh / 21,21 MB gzip** (8 Dateien); **`asyncify` (27,42 MB) + `jspi` (17,09 MB) = 44,51 MB** werden nirgends referenziert, und `jsep` (28,15 MB) wird nur für WebGPU benötigt.
- **Ursache:** Named-Barrel-Imports (`import { X } from 'lucide-svelte'`) zwingen Vite zum Traversieren aller 1 686 Re-Exports; `scripts/copy-assets.mjs` kopiert per Wildcard `ort-wasm-*` ohne Whitelist.
- **Konkrete Lösung:**
  1. Icons auf direkte Einzelpfade umstellen (`import X from 'lucide-svelte/icons/x'`), um die transformierten Module drastisch zu reduzieren und Dev-Start/HMR/Build spürbar zu beschleunigen.
  2. In `scripts/copy-assets.mjs` auf explizite Whitelist einschränken (`ort-wasm-simd-threaded.{wasm,mjs}` — optional `+ jsep` für WebGPU) → spart sofort **44,51 MB** (bzw. **72,66 MB** ohne WebGPU) pro Build & Deploy.

### #5 (Mittel · Erkennungsqualität & UX-Latenz) — Razor-Thin Margin bei `chocolate.jpg` & unnötige Grauzone bei `apple.jpg`
- **Messwert:**
  - Bei `chocolate.jpg` (FP32, konsistent in Node/Chrome/WebKit) liegt `Russische Konfety / Ptitschje Moloko` (**0,2418**, 13 %) nur **0,0024** vor `Praline` (**0,2394**, 12 %) — ein einzelnes Prompt-Wort entscheidet über Rang 1 vs. 2.
  - `apple.jpg` landet im `auto`-Modus in der **Grauzone** (`labelScore` ∈ [0,3; 0,7]) und löst den Anchor-Check aus (funktioniert zwar sauber mit `0,162 vs. 0,101` und nur 5 ms Precheck-Zeit, zeigt aber Kalibrierungspotenzial).
- **Ursache:** Überlappende englische Prompts zwischen `de-core` (`praline`) und dem standardmäßig aktivierten Pack `east-europe` (`konfety`), sowie ein konservativer `food`-Schwellenwert in `precheck.ts`.
- **Konkrete Lösung:**
  1. Prompts schärfen: `konfety` stärker auf einzeln verpackte/russische Schaumzucker-Konfektriegel (*„wrapped Russian candy“*, *„chocolate-glazed marshmallow soufflé bar“*) fokussieren, `praline` auf *„assorted European chocolate pralines / bonbons in box“*.
  2. Option erwägen, das `east-europe`-Pack nicht per Default aktiv zu schalten (oder bei Tie-Breaks `de-core` leicht zu gewichten, wenn Margin `< 0,01`).
  3. **Vision-Worker-Warmup / Preload:** Da `FP32 Cold Start` nach Cache-Hit nur **192 ms** (Chrome) + **153 ms** Inferenz dauert, kann der Worker beim Fokus/Öffnen des Kamera-Tabs bereits im Hintergrund initialisiert werden, um die gefühlte Auslöselatenz von ~365 ms auf ~150 ms zu halbieren.

---

## Anhang: Reproduktion & CLI-Optionen

```bash
# Vollständiger Lauf (Build + Node ONNX + Chrome & WebKit)
node scripts/benchmark.mjs

# Schnelle Wiederholung ohne Rebuild, nur Chrome
node scripts/benchmark.mjs --skip-build --browser=chrome

# Rohdaten als JSON exportieren
node scripts/benchmark.mjs --json=/tmp/benchmark.json
```

*Zwischengeladene ONNX-Testmodelle werden unter `.cache/mobileclip2/` (gitignored) gecacht, sodass Wiederholungsläufe ~38 s dauern.*
