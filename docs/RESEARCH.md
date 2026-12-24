# Master-Forschungsbericht: Client-Side Lebensmittel-, Nährwert- & Barcode-Erkennung (`broteinheiten`)

> **Zielsetzung:** Reine Client-Side Web-App / PWA zur schnellen Erkennung von verpackten Lebensmitteln (Barcode / Nährwerttabelle) und losen Einzelobjekten (z. B. *Apfel, Mandarine, Praline, Stück Schokolade, Brötchen*) mit Zielplattform **Desktop + iOS Safari / Home-Screen-PWA** im Budget **< 100–150 MB Download & kompaktes RAM-Profil**.  
> **Stand der Recherche:** 2025/2026 (inkl. iOS 26 / Safari 26, Tesseract.js v7, Transformers.js v3/v4, PP-OCRv5 mobile, MobileCLIP2-S0, `zxing-wasm` v3).  
> **Methodischer Hinweis:** Paketversionen, Dateigrößen, API-Tarife und Bug-Referenzen stammen direkt aus den verlinkten Quellen. Apple nennt keine offiziellen Jetsam-Tab-Limits; iPhone-RAM-/Latenz-Schätzwerte sind empirische Praxis-Richtwerte und müssen auf echten iPhones über die Benchmark-Checkliste (Abschnitt 7) verifiziert werden.

> [!NOTE]
> **Umgesetzter Stand (Dez. 2026), hat Vorrang vor den Recherche-Abschnitten:**
> - **Vision:** nur MobileCLIP2-S0 **FP32**. INT8 und der A/B-Umschalter sind entfernt (~12× langsamer auf der CPU).
> - **Threads:** `numThreads = 1` auf **allen** Plattformen, kein `SharedArrayBuffer`, kein COOP/COEP. WebGPU bleibt ein Versuchsschalter im Labor.
> - **Offline:** App-Shell-Service-Worker in `src/service-worker/`; ORT, ZXing und Tesseract (deu/eng/rus) self-hosted. Nur das Vision-Modell kommt von HuggingFace und liegt danach in OPFS (Fallback: Cache API). Kompletter Offline-Download: ~70 MB.
> - **Lebensmittelsuche:** vollständiger Import des BLS 4.0 (7.140 Einträge, `npm run import:bls4`).
> - **Nicht umgesetzt:** PP-OCR (gemessen und empfohlen, siehe Abschnitt 9), Cloud-Vision (Option B), YOLO-Auto-Cropper.

---

## Executive Summary

Die Forschung zeigt klar: Eine zuverlässige, schnelle und offlinefähige Erkennung auf **iOS Safari** ist im Budget **< 100–150 MB** ohne eigenen Backend-Server machbar — **wenn** drei Architektur-Prinzipien konsequent eingehalten werden:

1. **Strikte iOS-WASM-Stabilität:** Standard-Backend ist **single-threaded `wasm`** (`numThreads = 1`, `simd = true`, `proxy = false`) in **einem dedizierten Web Worker** — ohne `SharedArrayBuffer`, ohne COOP/COEP-Zwang und ohne JSEP. **WebGPU** nur als optionales Opt-in-/A/B-Experiment ab **iOS 26 / Safari 26**.
2. **Kompakte Spezial-Pipeline statt VLM:** Barcode-Express-Spur (`zxing-wasm` + Open Food Facts) → ultraleichte Canvas-Heuristik → **`tesseract.js` v7** (`deu+eng`, `tessdata_fast`) für Etiketten **oder** **MobileCLIP2-S0 Vision** mit **vorab beim Build berechneten Text-Embeddings** für lose Lebensmittel. Kleine VLMs (SmolVLM, Moondream2, Florence-2) scheiden auf iOS Safari für v1 aus.
3. **MobileCLIP2-S0 als FP32 statt INT8:** Ein wichtiger **Live-Befund** aus dem HuggingFace-Repo `felixhrdyn/mobileclip2-s0-onnx` zeigt einen drastischen Trade-off auf der CPU:
   - **`vision_model_quantized.onnx` (INT8):** nur **11,3 MB** Download, aber **~1.393 ms** CPU-Latenz (Dynamic-INT8-Overhead auf den Depthwise-Convolutions des FastViT-Backbones).
   - **`vision_model.onnx` (FP32):** **43,4 MB** Download, aber nur **~112 ms** CPU-Latenz (~12× schneller auf CPU!).
   - **Konsequenz:** Nur FP32 ausliefern. Der größere Download passt ins 100–150-MB-Budget.

```mermaid
flowchart TD
    A["Foto / Kamera-Frame (max. 960–1280 px)"] --> B["Stufe 0: Barcode-Pre-Check (zxing-wasm, ~30–120 ms)"]
    B -->|"EAN gefunden"| C["Express-Spur: Open Food Facts API v2"]
    B -->|"Kein Barcode"| D["Stufe 1: Canvas-Heuristik (~10–30 ms)"]
    D -->|"Label-Score >= 0,70"| E["OCR: Tesseract.js v7 (A/B: PP-OCRv5 mobile)"]
    D -->|"Objekt-Score <= 0,30"| F["Food Zero-Shot: MobileCLIP2-S0 Vision (FP32)"]
    D -->|"Grauzone 0,30–0,70"| G["Stufe 2: 2-Anchor-Check (selbes Embedding, 0 MB extra)"]
    G -->|"Label-Anchor"| E
    G -->|"Objekt-Anchor"| F
    F --> H["Cosine Similarity (< 1 ms) → Top-3 + Portions-Buttons"]
    E --> I["Regex/Fuzzy-Parser → KH/100g, Zucker, Portion, BE/KE"]
    E -.->|"Niedrige Konfidenz / Opt-in"| J["Option B: Cloud-Vision-API (Proxy, ~$0,10–$0,50 / 1k Bilder)"]
    F -.->|"Mischgericht / Portionsschätzung"| J
```

| Kern-Kennzahl | Minimal-Stack (INT8 Vision) | Latenz-Empfehlung (FP32 Vision) | Erweitert (PP-OCRv5 + FP32) |
| :--- | :--- | :--- | :--- |
| **Gesamt-Download (roh)** | **~22–23 MB** | **~54–55 MB** | **~57–58 MB** |
| **Barcode** | `zxing_reader.wasm` (~1,04 MiB) | `zxing_reader.wasm` (~1,04 MiB) | `zxing_reader.wasm` (~1,04 MiB) |
| **OCR** | Tesseract.js v7 DE+EN fast (~9,5–10 MB) | Tesseract.js v7 DE+EN fast (~9,5–10 MB) | PP-OCRv5 mobile Latin (~12,5 MB) |
| **Food-Vision** | MobileCLIP2-S0 INT8 (**11,3 MB**, ~1.393 ms CPU) | MobileCLIP2-S0 FP32 (**43,4 MB**, ~112 ms CPU) | MobileCLIP2-S0 FP32 (**43,4 MB**, ~112 ms CPU) |
| **Food-Embeddings** | ~0,3–1 MB (500 Items, 512-dim) | ~0,3–1 MB (500 Items, 512-dim) | ~0,3–1 MB (500 Items, 512-dim) |
| **Reserve zu 100–150 MB** | **~77–127 MB** | **~45–95 MB** | **~42–92 MB** |

---

## 1. iOS Safari / WebKit Limits (Stand 2025/2026)

### 1.1 Jetsam-RAM-Limits: Safari-Tab vs. installierte PWA

Jeder Safari-Tab und jede Home-Screen-PWA läuft in einem isolierten `com.apple.WebKit.WebContent`-Prozess. Überschreitet dieser Prozess das Systemlimit (oder steigt der Speicherdruck), beendet iOS' Kernel-Daemon **Jetsam** den Prozess sofort und lautlos (`per-process-limit` / `ActiveHard`, `SIGKILL`/`SIGBUS`). JavaScript-Handler (`try/catch`, `window.onerror`) **feuern dabei nicht** — für den Nutzer lädt die Seite abrupt neu (*„Bei dieser Webseite ist wiederholt ein Problem aufgetreten“*).

| Gerät / Klasse | Physischer RAM | Praktisch sicheres Arbeitsbudget (`WebContent`) | Empirische Jetsam-Obergrenze (`ActiveHard` / Crash) | Besonderheiten |
| :--- | :--- | :--- | :--- | :--- |
| **iPhone 13 / 14** (Standard) | 4 GB / 6 GB | **≤ 300–500 MB** (konservativ) | ~1,0–1,5 GB (bei Systemdruck auch deutlich darunter) | Hintergrund-Apps drücken das Budget spürbar; WASM-Compile-Spitzen killen schnell |
| **iPhone 14 Pro / 15** | 6 GB | **≤ 500–700 MB** | ~1,2–1,8 GB | Stabil für Modelle < 150 MB |
| **iPhone 15 Pro / 16 / 16 Pro** | 8 GB | **≤ 700–1.000 MB** | **~1,5–2,0 GB** (`ActiveHard 2048 MB` in iOS-Logs) | Auch bei 8 GB bleibt ein einzelner Tab konservativ gedeckelt |
| **Home-Screen-PWA** | identisch zum Gerät | **identisch zum Safari-Tab** | **identisch (`WebContent`-Prozess)** | **Kein** höheres RAM-Limit — nur Speicher-Persistenz/ITP unterscheidet sich! |

> [!WARNING]
> **Speicher-Multiplikation in `WebContent`:** Alle Anteile zählen zusammen — DOM, JS-Heap, Canvas/`ImageBitmap`-Backings, WebAssembly Linear Memory, Compile-Puffer **und** temporäre `ArrayBuffer`/`Uint8Array`-Kopien beim Download oder `Cache.put()`. Ein **150-MB-Modell** kann beim Laden/Initialisieren kurzzeitig **350–600 MB** belegen.

**WebAssembly Linear Memory & Adressraum-Fragmentierung:**
- Obwohl Wasm32 bis 4 GB adressieren kann, führen große Vorab-Reservierungen (z. B. `-sMAXIMUM_MEMORY=2GB`) oder `shared: true` in WebKit schnell zu `RangeError: Out of memory`.
- Ursache sind WebKits **Gigacage** und virtuelle Adressraum-Fragmentierung ([WebKit Bug 269937](https://bugs.webkit.org/show_bug.cgi?id=269937)).
- Nach Page-Reloads kann verfügbarer Wasm-Speicher schrumpfen ([WebKit Bug 222097](https://bugs.webkit.org/show_bug.cgi?id=222097)), und `memory.grow()` kann ohne fangbaren Fehler in den Jetsam-Crash laufen ([WebKit Bug 221530](https://bugs.webkit.org/show_bug.cgi?id=221530), [WebKit Bug 291677](https://bugs.webkit.org/show_bug.cgi?id=291677)).

### 1.2 WebGPU- & WebGL-Status: iOS 17/18 vs. iOS 26

| iOS- / Safari-Version | WebGPU-Status | Buffer-Limits & Risiken | Einsatzempfehlung für `broteinheiten` |
| :--- | :--- | :--- | :--- |
| **iOS 17 / iOS 18** | **Nicht standardmäßig aktiv** (nur hinter experimentellen Feature-Flags in *Settings → Safari → Advanced → Feature Flags*) | Unvollständige Implementierung, für Produktion ungeeignet | **Nicht nutzen** — zwingend `wasm` verwenden |
| **iOS 26 / Safari 26** (Release Sept. 2025) | **Standardmäßig aktiviert** auf Apple **Metal** ([WebKit Blog #16834](https://webkit.org/blog/16834/webkit-features-in-safari-26-0/)) | Default `maxBufferSize` / `maxStorageBufferBindingSize`: **128–256 MB** (höhere Werte via `adapter.limits` in `requestDevice({ requiredLimits })`, weiterhin global begrenzt). Große Single-Pass-Dispatches crashen `com.apple.WebKit.GPU` (~3 s Watchdog); Dauerlast drosselt nach ~10 s (Thermal Throttling) | **Nur optionales Opt-in-/A/B-Flag** hinter Feature-Check (`Boolean(navigator.gpu)`) mit automatischem Fallback auf `wasm` |

### 1.3 Bekannte Probleme: `onnxruntime-web`, `Transformers.js`, `SharedArrayBuffer`, JSEP & Asyncify

| Bereich | Konkretes Problem in iOS Safari / WebKit | Betroffene Komponente | Referenzen |
| :--- | :--- | :--- | :--- |
| **`SharedArrayBuffer` / COOP+COEP / `numThreads > 1`** | Multithreaded WASM erfordert `COOP: same-origin` + `COEP: require-corp` (**`COEP: credentialless` wird von Safari/iOS weiterhin NICHT unterstützt!**). Pthread-Pools allokieren viel Vorab-Speicher; `shared: true` führt bei großen WASM-Modulen zu OOM/Crashes in Workern. | `onnxruntime-web` threaded WASM, Emscripten pthreads | [onnxruntime#22086](https://github.com/microsoft/onnxruntime/issues/22086), [WebKit Bug 255103](https://bugs.webkit.org/show_bug.cgi?id=255103), [WebKit Bug 314551](https://bugs.webkit.org/show_bug.cgi?id=314551) |
| **JSEP-Modus in Safari / WebKit 26** | Extreme CPU-Spitzen (400 %+) und unkontrolliertes Speicherwachstum (multi-GB auf Desktop, sofortiger Kill auf iOS) nach Inferenz — Ursache in `JSC::Wasm::parseAndCompileOMG()` / B3 Stack-Allocation (v. a. ORT-Web 1.20–1.23 im JSEP-Pfad). | `onnxruntime-web` (JSEP) | [onnxruntime#26827](https://github.com/microsoft/onnxruntime/issues/26827), [WebKit Bug 304810](https://bugs.webkit.org/show_bug.cgi?id=304810) |
| **WebGPU `InferenceSession.release()` Leak** | `buffer_manager.cc` nutzt `wgpuBufferRelease` statt `wgpuBufferDestroy`. Solange eine weitere Session auf demselben Device aktiv ist (z. B. OCR + Food-Encoder), bleibt Unified Memory belegt, da JS-GC im Worker kaum läuft. | `onnxruntime-web` WebGPU EP (bes. mit Proxy-Worker) | [onnxruntime#34237](https://github.com/microsoft/onnxruntime/issues/34237), [onnxruntime#15796](https://github.com/microsoft/onnxruntime/issues/15796) |
| **Asyncify & Buffer-Verdopplung beim Laden** | Asyncify-Build + WebKits `Cache.put()` bei großen `.onnx_data`-Dateien halten Gewichte temporär **~2× gleichzeitig im Speicher** (Download-`Uint8Array` + Kopie beim `Cache.put()`). Ab ~0,75–1 GB führt das auf iOS zu `ActiveHard 2048 MB` / `SIGBUS`. | `@huggingface/transformers` v3 + `onnxruntime-web` | [transformers.js#1827](https://github.com/huggingface/transformers.js/issues/1827) |
| **Fehlende Memory-APIs** | `navigator.deviceMemory`, `performance.memory` und `performance.measureUserAgentSpecificMemory()` fehlen in iOS Safari komplett (Datenschutz/Fingerprinting). | Web-Plattform iOS | MDN / CanIUse (`undefined`) |

> [!TIP]
> **Einordnung zu ORT-Web JSEP:** Der ältere JSEP-Pfad wird schrittweise durch das native C++-WebGPU-EP (`ort.webgpu.bundle.min.mjs`) abgelöst (auch Basis von **Transformers.js v4**, Release Feb. 2026). Trotzdem bleibt auf iOS für v1 **single-threaded WASM ohne JSEP** die ausfallsicherste Wahl.

### 1.4 Nachweislich stabilste Einstellungen für iOS Safari

```ts
import * as ort from 'onnxruntime-web';

// 1. Threading: überall Single-Thread, auf iOS zwingend.
//    Vermeidet SharedArrayBuffer, COOP/COEP-Pflicht (credentialless fehlt in Safari)
//    und Pthread-OOM-Crashes in WebKit.
ort.env.wasm.numThreads = 1;

// 2. SIMD: Ab iOS 16.4+ stabil & deutlich schneller als scalar.
ort.env.wasm.simd = true;

// 3. Proxy-Flag: FALSE, da der ML-Stack bereits in einem eigenen Web Worker läuft!
//    (Verhindert Doppel-Worker & unklare Speicherfreigabe.)
ort.env.wasm.proxy = false;

// 4. Lokale, self-hosted WASM-Artefakte (offline-/PWA-sicher, kein CDN-Zwang)
ort.env.wasm.wasmPaths = '/ort/';

// 5. Execution Provider: Default = 'wasm'; 'webgpu' nur als A/B-Opt-in ab iOS 26!
const executionProviders: ort.InferenceSession.ExecutionProviderConfig[] = ['wasm'];

const session = await ort.InferenceSession.create(modelBuffer, { executionProviders });

// 6. Explizite Speicherfreigabe nach Benutzung / Modellwechsel:
//    - Nach jedem Run: tensor.dispose()
//    - Bei Modellwechsel: session.release()
//    - Im Zweifel (oder bei WebGPU): dedizierten Worker komplett beenden (worker.terminate()),
//      weil nur das WASM-Heap + GPU-Puffer garantiert sofort freigibt.
await session.release();
```

**Kurzregeln für den Betrieb auf iPhones:**
- **Immer nur ein Modell gleichzeitig geladen halten** (nicht OCR und Food-Encoder parallel im RAM).
- **Eingabebilder sofort herunterskalieren** (Barcode: max. 960 px; OCR: max. 1200–1600 px; Vision-Encoder: native Modellgröße). Nach Verarbeitung `ImageBitmap.close()` und Canvas-Größe auf `0×0` setzen.
- **Kein `COOP`/`COEP`-Zwang** im Prototyp — vermeidet Konflikte mit externen APIs wie Open Food Facts und der fehlenden Safari-`credentialless`-Unterstützung.

---

## 2. Strukturierte Modellvergleiche (< 100–150 MB)

### 2.1 OCR-Modelle (deutsche Nährwerttabellen)

| Engine / Modell | Downloadgröße | Backend | Gesch. Latenz (iPhone, 1000–1280 px)* | Gesch. RAM (Worker/Tab)* | Stärken bei dt. Nährwerttabellen | Schwächen / iOS-Risiken |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`tesseract.js` v7** (`deu+eng`, **`tessdata_fast`**) | Core WASM ~4,0–4,5 MB (~1,5–2 MB gzip) + `deu` fast **~1,5 MB** + `eng` fast **~4,0 MB** → **~9,5–10 MB** roh (~5–7 MB übertragen) | WASM (LSTM-only, Singleton-Worker) | ~1,2–3,5 s | **~164 MB** (v7-Benchmark: −47 % vs. 311 MB in v6) | Sehr sauber bei geraden, kontrastreichen Etiketten; volle `ä/ö/ü/ß`-Unterstützung; v6/v7 behebt alte Leaks; keine ONNX-JSEP-Bugs; Caching out of the box | Schwächer bei stark gekrümmten Dosen/Beuteln, winziger Schrift (< 8 px) und komplexen Tabellenlinien ohne Preprocessing. **Singleton-Worker wiederverwenden!** |
| **`tesseract.js` v7** (`deu`, `tessdata_best`) | Core ~4,5 MB + `deu` best **~50–55 MB** | WASM (Float-LSTM) | ~3–8 s | > 250–350 MB | Leicht bessere Erkennungsrate bei schwierigen Schriften | Zu groß & langsam für den initialen Mobile-Start; schlechteres Preis-Leistungs-Verhältnis als PP-OCRv5 mobile |
| **PP-OCRv4 mobile** (`@gutenye/ocr-browser` ~1.4.x / `esearch-ocr` / `ppu-paddle-ocr`) | `det` **~4,75 MB** + `rec` **~10,9 MB** + `cls` **~0,6 MB** → **~16,3 MB** | `onnxruntime-web` (WASM) | ~1,0–3,0 s | ~150–300 MB | Robustere Zeilendetektion (DBNet) bei gedrehten/gekrümmten Verpackungen | `en_PP-OCRv4_rec` (~11–15 MB) ist **nur ASCII** (`ä/ö/ü/ß` fehlen!); `latin_PP-OCRv3_rec` lückenhaft; Safari-JSEP-Leaks beachten |
| **PP-OCRv5 mobile (Latin)** (`monkt/paddleocr-onnx` / `xberg-io/paddleocr-onnx-models`) | `det` **~4,6 MB** + `latin_PP-OCRv5_mobile_rec` **~7,86 MB** + `dict.txt` (1,63 KB) → **~12,5 MB** *(Server-Varianten ~85 MB/Modell → ungeeignet!)* | `onnxruntime-web` (WASM) | ~1,0–2,8 s | ~150–280 MB | Bestes kompaktes Erkennungs-zu-Größen-Verhältnis; sehr starke Zeilen-/Zahlen-Erkennung | `dict.txt` vorab auf **`ä, ö, ü, Ä, Ö, Ü, ß`** (und ggf. `ẞ`) prüfen! Eigene DBNet-/CTC-Pipeline + manuelles `tensor.dispose()` nötig; JSEP-Risiko beachten |
| **TrOCR** (`Xenova/trocr-small-printed`) | Gesamtrepo **~832 MB** | Transformers.js (WASM/WebGPU) | > 5–15 s (zeilenweise!) | > 500 MB – 1 GB+ | Stark auf einzelnen vorgeschnittenen Zeilen | Braucht zusätzlichen Zeilen-Detektor; sprengt Budget & RAM um ein Vielfaches |
| **Florence-2-base** (`onnx-community/Florence-2-base-ft`) | **~1,23–1,29 GB** (5 ONNX-Dateien) | Transformers.js (WebGPU) | Nicht praktikabel auf iOS | OOM-Crash-Gefahr | Starkes Allround-OCR + Layout | Auf iOS Safari komplett überdimensioniert |

*\*Richtwerte für iPhone 13–16 im single-threaded WASM-Modus nach Downscaling auf max. 960–1280 px.*

**Praxis-Details für deutsche Nährwerttabellen:**
- **Tesseract.js-Releases:** v6.0.0 (Jan. 2025) behob einen langjährigen Memory Leak und schaltete teure Outputs (`hocr`, `tsv`) standardmäßig ab. v7.0.0 (Dez. 2025) ist **15–35 % schneller** und senkte den Worker-RAM von **311 MB → 164 MB**.
- **Unbedingt `tessdata_fast` pinnen:** Die offizielle `deu.traineddata` aus `tesseract-ocr/tessdata_fast` beträgt nur **~1,5 MB** (`eng.traineddata` **~3,9–4,1 MB**). Manche Bundles/Sekundärquellen liefern größere ~20-MB-Dateien aus — daher `langPath` explizit auf `/tessdata/` (self-hosted `tessdata_fast`) setzen und Bytegröße im Network-Tab prüfen!
- **Preprocessing & Parsing:** Canvas-Resize (max. 1200–1600 px, statt roher 12–48 MP iPhone-Fotos) → Graustufen + lokaler Kontrast-Stretch/Binarisierung → deterministischer Regex-/Fuzzy-Parser für `Kohlenhydrate`, `davon Zucker`, `Ballaststoffe`, `Energie`, `pro 100 g/ml`, `Portion` inkl. OCR-Korrekturen (`0`/`O`, `l`/`1`, `,`/`.`, `g`/`q`).
- **PaddleOCR-Umlaut-Check:** `en_PP-OCRv4_rec` (~96 ASCII-Zeichen) scheitert an `Nährwerte`, `Größe`, `Portionsgröße`, `Gemüse`, `Süßungsmittel`. Erst `latin_PP-OCRv5_mobile_rec` (~7,86 MB) deckt europäische Diakritika breit ab — `dict.txt` trotzdem vor Einsatz verifizieren!

### 2.2 Barcode-Express-Spur + Open Food Facts API v2

| Bibliothek | Engine | Status | Größe | Fazit |
| :--- | :--- | :--- | :--- | :--- |
| **`barcode-detector`** (`3.2.6`) + **`zxing-wasm`** (`3.1.8`) | C++ ZXing → WASM (bzw. natives W3C `BarcodeDetector`, wo verfügbar) | **Aktiv gepflegt** | JS-Wrapper wenige KB + `zxing_reader.wasm` **~1,04 MiB** (~1.065 KB; `full` 1,46 MiB) | **Klare Empfehlung.** Standard-Interface, extrem schnell, auch im Web Worker nutzbar |
| **`html5-qrcode`** | Alter JS-Port von ZXing | Weitgehend eingefroren (kaum Updates seit ~2023) | ~200–300 KB JS | **Meiden** (langsamer, unflexibles UI-Coupling) |

**Open Food Facts API v2:**
- Endpoint: `https://world.openfoodfacts.org/api/v2/product/{barcode}.json?fields=product_name,brands,serving_size,nutriments`
- Relevante Felder: `product.serving_size`, `product.nutriments.carbohydrates_100g`, `carbohydrates_serving`, `carbohydrates_unit`.
- Rate Limits (ODbL): ca. **100 req/min** (Product Reads), ca. **10 req/min** (`/api/v2/search`).
- **Browser-Besonderheit `User-Agent`:** `User-Agent` ist in Browser-`fetch()` ein *Forbidden Header Name* und darf von JS nicht überschrieben werden. Für den Prototyp funktioniert der direkte Aufruf mit `?fields=...`; bei höherem Traffic Proxy + lokalen Cache ergänzen.

### 2.3 Food-Erkennung (lose Einzelobjekte)

Herausforderung im deutschsprachigen Alltag: **lose Einzelstücke** wie *Apfel, Mandarine, Banane, Praline, Stück Schokolade, Laugenbrezel, Brötchen, Croissant, Gummibärchen* — oft einzeln in der Hand oder auf einem Teller.

| Modell / HuggingFace-Repo | Typ / Trainingsbasis | Downloadgröße (ONNX) | Backend | CPU- / iPhone-Latenz | Eignung für dt. lose Einzelobjekte |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Xenova/mobilevit-xx-small`** | Classifier (ImageNet-1k) | FP32: 5,39 MB<br>FP16: 2,96 MB<br>**INT8: 1,92 MB** | Transformers.js (WASM) | ~50–150 ms *(gesch. iPhone)* | **Schwach** (ImageNet hat kaum spezifische Food-Klassen); allenfalls als ultraleichtes Vor-/Testmodell |
| **`onnx-community/mobilenet_v2_1.0_224`** | Classifier (ImageNet-1k) | FP32: **~14 MB** *(INT8 teils Qualitätsverlust)* | Transformers.js (WASM) | ~60–180 ms *(gesch. iPhone)* | **Schwach** — keine *Praline*, kaum *Mandarine* vs. *Orange* |
| **`Xenova/mobilevit-small`** | Classifier (ImageNet-1k) | FP32: **22,6 MB** | Transformers.js (WASM) | ~100–250 ms *(gesch. iPhone)* | Gleiche ImageNet-Klassenlimitierung |
| **`juan1211/pratos-convnext-tiny-food101`** | Classifier (Food-101, 87,3 % Top-1) | FP32: ~107 MB<br>**INT8: ~33 MB** | Transformers.js / ORT (WASM) | ~200–600 ms *(gesch. iPhone)* | **Begrenzt.** Food-101 deckt US-/Restaurant-Gerichte ab (`pizza`, `hamburger`, `donuts`), **keine** losen Stücke wie Apfel, Mandarine, Praline, Stück Schokolade oder Brötchen |
| **`onnx-community/swin-finetuned-food101-ONNX`** | Classifier (Food-101) | FP32: 352 MB · FP16: 177 MB<br>INT8: 93,3 MB · Q4: 60,4 MB · BNB4: 55 MB | Transformers.js (WASM/WebGPU) | ~400–1200 ms *(gesch. iPhone)* | Größer als ConvNeXt-Tiny mit demselben Food-101-Problem |
| **`Xenova/vit-base-patch16-224`** | Classifier (ImageNet-1k) | FP32: ~330–340 MB · INT8: ~84 MB | Transformers.js (WASM) | ~300–900 ms *(gesch. iPhone)* | Zu groß für ImageNet-1k-Limitierung |
| **`felixhrdyn/mobileclip2-s0-onnx` (INT8 Vision)** | **Zero-Shot Vision-Language** (FastViT, 512-dim, 71,5 % ImageNet-1k Zero-Shot Top-1) | **Vision INT8: 11,3 MB** *(Text INT8 61,3 MB nur Build-Time!)* | `onnxruntime-web` (WASM) | **~1.393 ms CPU** *(Live-Benchmark!)* wegen Depthwise-Conv-INT8-Overhead | **Sehr stark** bei Genauigkeit & Flexibilität, aber **überraschend langsam auf CPU** → verworfen |
| **`felixhrdyn/mobileclip2-s0-onnx` (FP32 Vision)** | **Zero-Shot Vision-Language** (FastViT, 512-dim, 71,5 % ImageNet-1k Zero-Shot Top-1) | **Vision FP32: 43,4 MB** *(Text FP32 242,3 MB nur Build-Time!)* | `onnxruntime-web` (WASM) | **~112 ms CPU** *(Live-Benchmark!)* | **Top-Favorit!** ~12× schneller auf CPU als INT8, kein Quantisierungsverlust bei feinen Unterschieden (*Mandarine vs. Orange*, *Praline vs. Keks*) und mit ~55 MB Gesamt-Stack bequem im Budget! |
| **`Xenova/clip-vit-base-patch32`** | Zero-Shot Vision-Language (englisch) | Vision INT8: **89,1 MB** (FP32: 578 MB, FP16: 289 MB)<br>Text INT8: **64,5 MB** (FP32: 242 MB, FP16: 121 MB) | Transformers.js (WASM/WebGPU) | ~400–1200 ms *(gesch. iPhone)* | **Unterlegen:** Vision INT8 ist ~8× größer als MobileCLIP2-S0 INT8 (~2× größer als FP32!) bei schlechterer Zero-Shot-Genauigkeit |
| **`Xenova/siglip-base-patch16-224`** / **`onnx-community/siglip2-base-patch16-224-ONNX`** | Zero-Shot Vision-Language (**SigLIP 2: multilingual**) | Unquantisiert ~800 MB – 1,5 GB *(FP16/INT8 meist > 150–300 MB gesamt)* | Transformers.js (WebGPU/WASM) | ~500–2000 ms *(gesch. iPhone)* | Beste Qualität inkl. direktem Deutsch-Verständnis, aber für < 100–150 MB iOS-Budget derzeit zu schwer (Desktop-/WebGPU-Zukunftsoption) |
| **`yolov9t` / `yolo11n` / `yolov8n`** | Objekterkennung (COCO-80, Bounding Box) | `yolov9t`: **~8,7–9 MB** FP32<br>`yolo11n`: **~10–11 MB** FP32<br>`yolov8n`: **~12–13 MB** FP32 *(INT8 ca. halb so groß)* | `onnxruntime-web` (WASM) | ~120–400 ms *(gesch. iPhone)* | Nur ~10 COCO-Food-Klassen (`apple`, `banana`, `orange`, `carrot`, `broccoli`, `hot dog`, `pizza`, `donut`, `cake`, `sandwich`). Eignet sich als optionaler **Auto-Cropper** (Iteration 2), nicht als Food-Erkenner |

> [!IMPORTANT]
> **Live-Befund aus `felixhrdyn/mobileclip2-s0-onnx` (INT8 vs. FP32):**  
> Auf der CPU verursacht die dynamische INT8-Quantisierung der **Depthwise-Convolutions** im FastViT-Vision-Backbone erheblichen Konvertierungs-Overhead: **INT8 (`vision_model_quantized.onnx`, 11,3 MB) → ~1.393 ms CPU-Latenz**, während **FP32 (`vision_model.onnx`, 43,4 MB) → ~112 ms CPU-Latenz** erreicht!  
> **Schlussfolgerung:** Nur FP32 ausliefern.

**Der Architektur-Trick: Precomputed Text-Embeddings (0 MB Text-Encoder im Browser!)**
1. **Build-Time (einmalig in Node/Python):** Für alle kuratierten Lebensmittel (z. B. 30–500 Items) 1–3 präzise **englische** Prompt-Templates durch `text_model` schicken (da MobileCLIP2 englisch trainiert ist — z. B. `"a close-up photo of a tangerine or clementine"`, `"a single chocolate praline truffle"`), mitteln und L2-normalisieren.
2. **Speicherbedarf:** 500 Items × 512 × 4 Byte (`Float32`) = **~1,0 MB** roh (als `Float16`/gzip ca. **~250–450 KB**; als gerundetes JSON für den Start-Prototyp noch kleiner).
3. **Runtime im Browser:** Nur der **Vision-Encoder** wird geladen → ein 512-dim Bild-Vektor → Cosine Similarity (Skalarprodukt) gegen alle Food-Vektoren dauert **< 1 ms in JavaScript** → liefert Top-3-Kandidaten mit deutschen UI-Labels + Portions-Buttons (`Klein` / `Mittel` / `Groß`) und Rückfrage-Varianten (z. B. Pralinen-Füllung, Schokoladensorte).
4. **Lizenz-Hinweis:** `apple/MobileCLIP2-S0` (und abgeleitete ONNX-Repos wie `felixhrdyn/mobileclip2-s0-onnx` / `plhery/mobileclip2-onnx`) unterliegt der **`apple-amlr`-Lizenz** (Apple Machine Learning Research License). Vor einer kommerziellen Veröffentlichung Lizenzbedingungen prüfen!

### 2.4 Kleine VLMs (Warum sie für v1 auf iOS Safari ausscheiden)

| VLM-Modell | Dateigrößen / Quantisierung | iOS-Safari-Realität | Urteil |
| :--- | :--- | :--- | :--- |
| **`onnx-community/SmolVLM-256M-Instruct`** (SigLIP-93M + SmolLM2) | Vision FP32: **~374 MB**; komplett in `q4f16`: **~250 MB** | Auf Desktop-WebGPU flüssig; auf **iOS Safari** sprengt „Duplicate Memory“ (Download + ArrayBuffer + WASM-Heap + WebGPU-Buffer = leicht **> 500–1000+ MB Peak-RAM**) häufig die Tab-Limits. Große Single-Pass-Prefills crashen `com.apple.WebKit.GPU`. CPU-WASM dauert **viele Sekunden pro Bild** | **Ausscheiden für v1 iOS** *(höchstens Desktop-WebGPU-Experiment mit Transformers.js v4.3+)* |
| **`onnx-community/SmolVLM-500M-Instruct`** | Unquantisierter `onnx/`-Ordner **~6,9 GB**; selbst Vision q4 (~66,7 MB) + Embeddings int8 (~47 MB) + Decoder/KV-Cache deutlich **> 300–400 MB** | Über dem Download- & RAM-Budget | **Ausscheiden** |
| **`vikhyatk/moondream2`** | **0.5B tiny:** `int4` **442 MB**, `int8` **622 MB**<br>**2B:** `int4` **1,22 GB**, `int8` **1,82 GB** | Allein der Download ist 3–10× größer als das Gesamtbudget | **Ausscheiden** |
| **`onnx-community/Florence-2-base-ft`** | **~1,23–1,29 GB** gesamt (5 getrennte ONNX-Dateien) | Unverhältnismäßig groß und absturzgefährdet auf Mobilgeräten | **Ausscheiden** |

*Hinweis zu Transformers.js v4 (Feb. 2026):* Die neue C++-WebGPU-Runtime (u. a. v4.3.x Safari-Fixes, strukturiertes JSON-Output) verbessert lokale VLMs auf **Desktop/Mac** spürbar — auf iOS Safari bleiben jedoch Jetsam-RAM und GPU-Watchdog die harten Grenzen.

---

## 3. Schnelle Label-vs-Objekt-Umschaltung (< 300 ms)

Eine **3-stufige Kaskade** entscheidet ohne Nutzerklick zuverlässig zwischen Verpackung/Nährwerttabelle und losem Lebensmittel:

1. **Stufe 0 — Barcode-Pre-Check (~30–120 ms):**  
   Auf einem skalierten Frame (max. 960 px) läuft `barcode-detector` (`zxing-wasm`). **Treffer?** → Sofortige Express-Spur (**Open Food Facts API v2**), keine OCR und kein Vision-Encoder nötig.
2. **Stufe 1 — Reine Canvas-Heuristik (0 MB Extra-Download, ~10–30 ms auf 256×256 bis 320×320 px):**  
   Per `getImageData()` werden 4 günstige Signale kombiniert:

   | Merkmal | Erwartung: Nährwerttabelle / Etikett | Erwartung: Loses Lebensmittel |
   | :--- | :--- | :--- |
   | **Sobel-Kantendichte** (`3×3` Gradient > Schwelle) | **Sehr hoch** (z. B. `> 0,15–0,20`) durch Textkanten & Tabellenlinien | **Niedrig bis mittel** (weiche Oberflächen, organische Konturen) |
   | **Mittlere Farbsättigung (HSV/HSL)** | **Niedrig** (oft schwarz-weiß / wenig Farbe auf hellem Grund) | **Mittel bis hoch** (Obst, Gebäck, Schokolade) |
   | **Horizontal-/Vertikal-Projektions-Periodizität** | **Stark ausgeprägt** (regelmäßige Zeilenabstände & Trennlinien) | **Keine / zufällig** |
   | **MSER-Proxy / Binär-Komponenten-Gleichförmigkeit** | **Viele** kleine, ähnlich hohe Blobs (Buchstaben/Ziffern) | **Wenige** große, unregelmäßige Flächen |

   **Routing:** Score `>= 0,70` → **OCR** · Score `<= 0,30` → **MobileCLIP2-S0** · **Grauzone (`0,30–0,70`)** → Stufe 2.
3. **Stufe 2 — Zero-Shot 2-Anchor-Check (nur in der Grauzone, 0 MB extra):**  
   Dasselbe **bereits berechnete MobileCLIP2-Bild-Embedding** wird in **< 1 ms** gegen 2 vorberechnete Anchor-Vektoren geprüft:
   - Label-Anchor: `"a close-up photo of a nutrition facts label or ingredient text table on food packaging"`
   - Objekt-Anchor: `"a photo of a single loose food item like fruit, pastry, or chocolate"`  
   Bei Entscheidung „Objekt“ wird das Embedding direkt für die Food-Top-3 weiterverwendet (~112 ms mit FP32). Zusätzlich immer **zwei schnelle manuelle Override-Buttons** (*„Etikett scannen“* / *„Lebensmittel erkennen“*) anzeigen.

---

## 4. Offline-Caching & UX auf iOS

### 4.1 Cache API vs. OPFS vs. IndexedDB

| Kriterium | Cache API | OPFS (Origin Private File System) | IndexedDB |
| :--- | :--- | :--- | :--- |
| **Eignung für 20–150 MB Modelle** | Gut bis ~50–100 MB/Datei, einfachstes API | **Am besten für große Binärdateien (50–150 MB+)** | **Schlecht** (Structured-Clone-/Serialisierungs-Overhead) |
| **Streaming ohne RAM-Verdopplung** | **Kritisch in WebKit:** `Cache.put()` puffert oft im RAM → ~2× Peak ([transformers.js#1827](https://github.com/huggingface/transformers.js/issues/1827)) | **Sehr gut:** Im Worker via `createSyncAccessHandle()` / `FileSystemWritableFileStream` direkt auf Disk | Ungeeignet (große Blobs transaktional am Stück) |
| **Warm-Start-Lesetempo** | Hoch (`response.arrayBuffer()`) | **Am höchsten** (direkter Byte-/Range-Zugriff, synchron im Worker) | Mittel |
| **Service-Worker-Integration** | Nativ (`caches.match()`) | Nur indirekt (über JS/Worker-Adapter) | Nur indirekt |
| **Standard in ML-Libs** | **Transformers.js v3** (`'transformers-cache'`) | Custom Adapter (`env.customCache`) | **Tesseract.js** (`.traineddata`) |

### 4.2 7-Tage-ITP-Regel, Storage Quota & Home-Screen-PWA

Ab **iOS 17 / Safari 17** gilt WebKits aktualisierte Storage Policy ([WebKit Blog #14403](https://webkit.org/blog/14403/updates-to-storage-policy/), [WebKit Blog #10218](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)):

| Szenario | Origin Quota | 7-Tage-ITP-Löschregel | `navigator.storage.persist()` | LRU-Eviction |
| :--- | :--- | :--- | :--- | :--- |
| **Regulärer Safari-Tab** | Bis **60 %** des Gerätespeichers (gesamt 80 %) | **Aktiv!** Nach **7 Tagen Safari-Nutzung ohne Interaktion** werden IndexedDB, Cache API, OPFS, LocalStorage & SW **lautlos gelöscht** | Meist **`false`** | Bei Erreichen des Gesamtlimits |
| **Installierte Home-Screen-PWA** | Bis **60 %** (eigener Container) | **Ausgenommen!** Eigener Container & Zähler, ITP-Löschung wird übersprungen | Häufig **`true`** ohne Dialog (WebKit-Heuristik) | Nur bei extremem System-Speicherdruck / manueller Löschung |
| **In-App-WebView (Non-Browser)** | Bis **15 %** (gesamt 20 %) | Eingeschränkt / App-abhängig | Typ. `false` | Aggressiver |

> [!NOTE]
> **Kein 100-%-Schutz gegen Eviction:** Deshalb jedes Caching **rehydratisierbar** bauen — vor Modell-Start prüfen, ob Dateien/Hashes lokal vorliegen, sonst mit Fortschrittsbalken nachladen. Nutzer in der UX aktiv zur **Home-Screen-Installation (PWA)** motivieren!

**Persistenz-Abfrage:**
```ts
async function ensurePersistentStorage(): Promise<{ supported: boolean; persisted: boolean }> {
  if (!navigator.storage?.persisted || !navigator.storage?.persist) {
    return { supported: false, persisted: false };
  }
  const persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  return { supported: true, persisted };
}
```

**Caching-Strategie je Bibliothek:**
- **`onnxruntime-web`:** Hat **keinen** eingebauten persistenten Cache! Einmalig per `fetch()`-Stream in **OPFS** (oder Cache API für < 50 MB) speichern und bei Warm Start als `Uint8Array`/`ArrayBuffer` an `InferenceSession.create()` übergeben.
- **`tesseract.js`:** Standardmäßig IndexedDB (`cacheMethod: 'write'`, `gzip: true`) für `.traineddata`; **Core-WASM & Worker-Dateien** zusätzlich im **Service Worker / Cache API** precachen und self-hosten.
- **`@huggingface/transformers` v3:** Standardmäßig Cache API; für Dateien > 100 MB oder RAM-schonendes Streaming auf `env.useBrowserCache = false`, `env.useCustomCache = true` mit OPFS-Adapter wechseln.

---

## 5. Alternativen / Hybrid-Check (Option B: Cloud-Vision-API)

### 5.1 Kostenvergleich pro 1.000 Bilder (Vision + strukturiertes JSON)

*Annahme:* 1.000 Einzelbilder (Smartphone-Crop **768×768 bis 1024×1024 px**), Systemprompt + JSON-Schema (**~150 Input-Text-Tokens**) und Top-3 + Portionsoptionen (**~150 Output-Tokens**). Preise USD, Stand 2025/2026.

| Modell | API-Tarif (Input / Output je 1M Tokens) | Bild-Token-Berechnung | Gesch. Bild-Tokens (768–1024 px) | **Kosten / 1.000 Bilder (inkl. Prompt + JSON)** | Typ. Latenz (E2E) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`gemini-2.5-flash-lite`** | $0,10 / $0,40 | Fix ~258 Tokens/Bild | ~258 Tokens | **≈ $0,10** | sehr niedrig (~0,5–1,2 s) |
| **`gemini-2.5-flash`** *(ohne Thinking)* | $0,30 / $2,50 | Fix ~258 Tokens/Bild | ~258 Tokens | **≈ $0,50** *(mit Thinking deutlich höher!)* | niedrig (~0,8–1,8 s) |
| **`gpt-4.1-mini`** | $0,40 / $1,60 | 32×32-Patches × **1,62** | ~934 (768²) – ~1.659 (1024²) | **≈ $0,67 – $0,96** | niedrig (~0,8–1,8 s) |
| **`gpt-4o-mini`** *(Kostenfalle!)* | $0,15 / $0,60 | Base/Tiles × **~33,33** Billing-Faktor (`low`: 2.833 fix; `high`: 2.833 + 5.667/Tile) | ~2.833 (`low`) – ~25.501 (`high`, 4 Tiles) | **≈ $0,54 (`low`) / $3,94 (`high`)** | niedrig (~0,8–1,8 s) |
| **`claude-haiku-4-5`** | $1,00 / $5,00 | `(W × H) / 750` | ~787 (768²) – ~1.398 (1024²) | **≈ $1,69 – $2,30** | niedrig (~0,8–2,0 s) |

> [!CAUTION]
> **`gpt-4o-mini`-Kostenfalle:** Viele Drittanbieter-Rechner zeigen fälschlich 85/765 Tokens (~$0,11/1.000 Bilder). Durch OpenAIs **~33,33× Billing-Multiplikator** für `gpt-4o-mini`-Vision entstehen bei `detail: "high"` (1024² → 4 Tiles) tatsächlich **~25.501 Bild-Tokens (~$3,83 nur fürs Bild)**. `gemini-2.5-flash-lite` oder `gpt-4.1-mini` sind klar günstiger und berechenbarer.

### 5.2 Ab wann lohnt sich Option B gegenüber rein lokalem WASM?

| Kriterium | Rein lokal (iOS Safari WASM) | Hybrid / Option B (Cloud-Vision-Call) |
| :--- | :--- | :--- |
| **Grenzkosten (10.000 Scans/Monat)** | **$0,00** (nur CDN/Hosting) | **≈ $1,00 (`gemini-2.5-flash-lite`) – $5,00 (`gemini-2.5-flash`)** |
| **Cold Start / Erstnutzung** | Download 22–58 MB + WASM-Compile | **Sofort einsatzbereit** (~50–150 KB JPEG-Upload) |
| **Latenz nach Warm Start** | Barcode < 100 ms · Vision FP32 ~112 ms · OCR ~1,2–3,5 s | Netzwerk + API: **~0,7–2,0 s** |
| **Gekrümmte, glänzende DE-Etiketten** | Schwach–Mittel (Spalten/OCR-Rauschen) | **Sehr stark** (Kontext + direkte JSON-Einheitenkorrektur) |
| **Lose Lebensmittel / Portionsschätzung** | Feste Kandidatenliste, **keine echte Grammschätzung** | **Sehr stark** (Top-3 + realistische Portionsvorschläge in g/BE) |
| **Offline-Fähigkeit** | **100 % offline** (nach Caching & PWA) | Nicht offline nutzbar |
| **Datenschutz & Architektur** | **Bilder verlassen nie das Gerät**; kein API-Key nötig | Bild geht an Cloud-Provider; **dünner Serverless-Proxy nötig** (Key nicht im Client!) + Opt-in |

**Entscheidungsschwelle:** Rein lokal bleibt Pflicht für **Barcode, Offline-Modus, Datenschutz-Default und einfache Etiketten/Standardobst**. Option B lohnt sich sofort als **explizites Opt-in / Fallback**, sobald die lokale Konfidenz niedrig ist, der Nutzer eine **Gramm-/Portionsschätzung** bei losen/gemischten Gerichten wünscht oder ein älteres iPhone zu langsam ist. Der eigentliche Blocker sind **nicht die Kosten (~$1–$5 pro 10.000 Scans)**, sondern Datenschutz-UX und der dünne Proxy-Endpunkt.

---

## 6. Klare Architektur-Empfehlung für den minimalen Machbarkeits-Prototyp

### 6.1 Exakte Pakete & Versionen

```json
{
  "dependencies": {
    "barcode-detector": "^3.2.6",
    "zxing-wasm": "^3.1.8",
    "tesseract.js": "^7.0.0",
    "onnxruntime-web": "^1.21.0"
  }
}
```

*(Hinweis: `@huggingface/transformers` — aktuell v4, Feb. 2026 — ist **optional**, falls man statt direktem `onnxruntime-web` lieber `plhery/mobileclip2-onnx` oder `Xenova/mobilevit-xx-small` im Transformers.js-Layout laden will. Für `felixhrdyn/mobileclip2-s0-onnx` mit vorab berechneten Embeddings ist direktes `onnxruntime-web` schlanker und gibt volle Kontrolle über `tensor.dispose()`, `wasmPaths` und iOS-Speicherlimits.)*

### 6.2 Verifizierte Artefakte, Backends & Self-Hosting

| Komponente | Quelle / Model-ID | Dateien & Größe | Backend / Host-Pfad |
| :--- | :--- | :--- | :--- |
| **Barcode WASM** | npm `zxing-wasm` (`3.1.8`) | `zxing_reader.wasm` (**~1,04 MiB**) | Self-hosted in `static/wasm/` (Runtime-Cache des Service Workers) |
| **OCR (Start-Prototyp)** | `tesseract.js` (`7.x`) + `tesseract-ocr/tessdata_fast` | Core (~4–4,5 MB) + `deu.traineddata` (~1,5 MB) + `eng.traineddata` (~4,0 MB) | WASM Singleton-Worker; `langPath` auf `/tessdata/` (fast) pinnen |
| **OCR (A/B-Upgrade)** | HF: `monkt/paddleocr-onnx` / `xberg-io/paddleocr-onnx-models` | `det` (~4,6 MB) + `latin_PP-OCRv5_mobile_rec` (~7,86 MB) + `dict.txt` (1,63 KB) | `onnxruntime-web` WASM (single-thread, kein JSEP); `dict.txt` prüfen! |
| **Food Zero-Shot** | HF: `felixhrdyn/mobileclip2-s0-onnx` | **FP32:** `vision_model.onnx` (**43,4 MB**, ~112 ms CPU)<br>+ eigenes `food-embeddings.json` / `.bin` (~0,3–1 MB) | `onnxruntime-web` (`numThreads = 1`, `simd = true`, `proxy = false`, `static/ort/`); **OPFS/Cache-API** |
| **Optional: Transformers.js-Layout** | HF: `plhery/mobileclip2-onnx` | MobileCLIP2 S0/S2/B/L-14 | Alternative zu direktem ORT |
| **Optional: Ultralight-Test / Food-101** | `Xenova/mobilevit-xx-small` (INT8 1,92 MB) · `juan1211/pratos-convnext-tiny-food101` (INT8 ~33 MB) | Benchmark-Vergleich | Nur für A/B-Referenztests |
| **Optional: Auto-Cropper (v2)** | `yolov9t` / `yolo11n` ONNX | FP32 ~8,7–11 MB (INT8 ~4–6 MB) | Erst bei Hintergrund-Problemen im Feldtest |

### 6.3 Download-Budget & offene A/B-Fragen für den Prototyp

- **Stack mit FP32 Vision:** `1,04 + ~9,5–10 + 43,4 + ~0,5` ≈ **54–55 MB** roh *(immer noch > 45–95 MB Puffer bis 100–150 MB!)*.
- **Erweiterter Test-Stack (PP-OCRv5 mobile + FP32 Vision):** `1,04 + 12,5 + 43,4 + ~0,5` ≈ **57–58 MB** roh.

**3 offene Fragen für den iPhone-Feldtest:**
1. **MobileCLIP2 FP32:** Wie schnell ist die Inferenz in iOS Safari WASM, und wie gut ist die Top-3-Trefferquote bei *Mandarine vs. Orange*, *Praline vs. Schokokeks*, *Laugenbrezel vs. Brötchen*?
2. **OCR:** Reicht `tesseract.js` v7 (`deu+eng`, `tessdata_fast`) auf 15–20 echten deutschen Etiketten (inkl. gekrümmter Folie/Dosen), oder lohnt der Integrationsaufwand für `PP-OCRv5 mobile` Latin?
3. **Router:** Wie häufig landet die Canvas-Heuristik in der Grauzone (`0,30–0,70`), und wie zuverlässig löst der 2-Anchor-Check sie auf?

---

## 7. Konkrete iPhone-Benchmark-Checkliste (im Prototyp-UI)

Weil iOS Safari keine JS-Memory-APIs bereitstellt und Jetsam-Kills JS-Logging überspringen, sollte der Prototyp ein einklappbares **Debug-/Benchmark-Panel** (mit „Copy JSON“-Button) enthalten:

| Messwert | Zweck | Erfassung / iOS-Besonderheit |
| :--- | :--- | :--- |
| **Gerätekontext & Modus** | Vergleichbarkeit Tab vs. PWA vs. Desktop | `userAgent`, `maxTouchPoints`, `hardwareConcurrency`, `matchMedia('(display-mode: standalone)').matches`, `crossOriginIsolated` |
| **`deviceMemory` & Heap-APIs** | Dokumentiert fehlende iOS-APIs | `navigator.deviceMemory ?? 'unsupported'`, `performance.memory?.usedJSHeapSize ?? 'unsupported'` |
| **Backend & Flags** | Verifiziert echte Runtime-Konfiguration | `wasm` / `webgpu`, `numThreads`, `simd`, `proxy`, `Boolean(navigator.gpu)` + ggf. `adapter.limits` |
| **Download & Cache** | Misst Mobilfunk-Hürde beim Cold Start | `downloadMs`, `bytesTotal`, `cacheHit` (`true`/`false`), Store (`opfs` / `cache-api` / `indexeddb`) |
| **Cold Start (`sessionCreateMs`)** | Misst Compile- & Init-Spitze | Von Buffer-Übergabe bis `InferenceSession.create()` fertig |
| **Warm Start (`warmLoadMs`)** | Prüft Nutzen des Offline-Caches | Aus OPFS/Cache lesen + `create()` getrennt vom Cold Start messen |
| **Inferenzzeit (Min/Median/P95/Max)** | Erkennt Thermal Throttling & GC-Spikes | `performance.now()` um `session.run()`, Lauf 1 (Warmup) und Läufe 2–N getrennt |
| **Vorverarbeitung (`preprocessMs`)** | Oft heimlicher iPhone-Engpass | Resize, Canvas-Export, Tensor-Erstellung + Eingabeauflösung (`W×H`) |
| **Storage & Persistenz** | Erkennt drohende 7-Tage-Eviction / Quota | `navigator.storage.estimate()` (`usage`, `quota`), `navigator.storage.persisted()` |
| **OOM-/Jetsam-Crash-Marker** | Einzige clientseitige Erkennung für Jetsam-Kills! | Vor schwerer Phase `{ phase, model, ts }` in `localStorage` schreiben → nach Erfolg löschen → beim Start prüfen: **noch offen? ⇒ wahrscheinlicher Jetsam-/Tab-Crash!** |
| **Ergebnis-Qualität** | Verknüpft Tempo mit echtem Nutzen | Modus (`barcode` / `ocr` / `food` / `cloud`), Top-1-Konfidenz, Time-to-First-Result |

**Minimal-Rezept für die Jetsam-Crash-Erkennung (`localStorage`-Heartbeat):**

```ts
const MARKER_KEY = 'broteinheiten_active_phase';

// Beim App-Start prüfen:
const crashedRun = localStorage.getItem(MARKER_KEY);
if (crashedRun) {
  console.warn('Vorheriger Lauf wurde vermutlich von Jetsam/Tab-Reload beendet:', JSON.parse(crashedRun));
  // Im Debug-UI als Crash-Badge anzeigen & in Crash-Historie sichern
}

async function runWithCrashMarker<T>(phase: string, model: string, fn: () => Promise<T>): Promise<T> {
  localStorage.setItem(MARKER_KEY, JSON.stringify({ phase, model, ts: Date.now() }));
  try {
    return await fn();
  } finally {
    localStorage.removeItem(MARKER_KEY);
  }
}
```

**Manuelle Verifikation auf echtem iPhone (mit Mac):**
- **Safari Web Inspector** (*Entwickler → [iPhone] → Timelines / Memory*) über 5–10 aufeinanderfolgende Scans beobachten (linearer Anstieg = Leak).
- Nach unerwartetem Tab-Reload: *Einstellungen → Datenschutz & Sicherheit → Analyse & Verbesserungen → Analysedaten* → `JetsamEvent-*.ips` nach `com.apple.WebKit.WebContent` prüfen.

---

## 8. Quellenverzeichnis

### WebKit & Safari (Blogs & Bugzilla)
- WebKit Blog – *Updates to Storage Policy* (iOS 17+, 60%-Quota, `navigator.storage.persist()`): <https://webkit.org/blog/14403/updates-to-storage-policy/>
- WebKit Blog – *WebKit Features in Safari 26.0* (WebGPU standardmäßig aktiv): <https://webkit.org/blog/16834/webkit-features-in-safari-26-0/>
- WebKit Blog – *Full Third-Party Cookie Blocking and More* (7-Tage-ITP-Cap): <https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/>
- WebKit Bug 269937 – *MegaBug: WASM memory, SAB and Gigacage fragmentation*: <https://bugs.webkit.org/show_bug.cgi?id=269937>
- WebKit Bug 255103 – *REGRESSION (iOS 16.4): WASM Out Of Memory with `shared=true`*: <https://bugs.webkit.org/show_bug.cgi?id=255103>
- WebKit Bug 221530 – *Safari browser fails to set boundaries to Wasm application memory*: <https://bugs.webkit.org/show_bug.cgi?id=221530>
- WebKit Bug 222097 – *Reloading web page with Wasm causes Wasm to have less and less memory*: <https://bugs.webkit.org/show_bug.cgi?id=222097>
- WebKit Bug 291677 – *Memory Exceedance and Page Reload During WASM Compilation on iOS*: <https://bugs.webkit.org/show_bug.cgi?id=291677>
- WebKit Bug 304810 – *WebKit/Safari Speicher-/Compiler-Probleme mit ORT-Web JSEP*: <https://bugs.webkit.org/show_bug.cgi?id=304810>
- WebKit Bug 314551 – *Large WebAssembly files crash the browser tab on iOS Safari with multithreading*: <https://bugs.webkit.org/show_bug.cgi?id=314551>

### ONNX Runtime Web & Transformers.js (GitHub Issues & Releases)
- `microsoft/onnxruntime#22086` – iOS/Safari WASM-/Threading-Kompatibilität: <https://github.com/microsoft/onnxruntime/issues/22086>
- `microsoft/onnxruntime#26827` – *Severe CPU and memory issues in Safari/WebKit 26 with JSEP mode*: <https://github.com/microsoft/onnxruntime/issues/26827>
- `microsoft/onnxruntime#34237` – *WebGPU: `InferenceSession.release()` frees no GPU memory while another session is alive*: <https://github.com/microsoft/onnxruntime/issues/34237>
- `microsoft/onnxruntime#15796` – WebGPU Tracking Issue: <https://github.com/microsoft/onnxruntime/issues/15796>
- `huggingface/transformers.js#1827` – *iOS Safari: tab killed downloading large `.onnx_data` (`ActiveHard 2048 MB` / `SIGBUS`)*: <https://github.com/huggingface/transformers.js/issues/1827>
- Transformers.js v3 Blog (und v4 Release Feb. 2026): <https://huggingface.co/blog/transformersjs-v3>

### OCR, Barcode & Open Food Facts
- Tesseract.js v6.0.0 Release Notes: <https://github.com/naptha/tesseract.js/releases/tag/v6.0.0>
- Tesseract.js v7.0.0 Release Notes (Dez. 2025, 15–35 % schneller, 311 → 164 MB RAM): <https://github.com/naptha/tesseract.js/releases>
- `tesseract-ocr/tessdata_fast` (`deu` ~1,5 MB, `eng` ~3,9–4,1 MB): <https://github.com/tesseract-ocr/tessdata_fast>
- `tesseract.js` (npm): <https://www.npmjs.com/package/tesseract.js>
- `@gutenye/ocr-browser` (npm): <https://www.npmjs.com/package/@gutenye/ocr-browser>
- `ppu-paddle-ocr` (npm): <https://www.npmjs.com/package/ppu-paddle-ocr>
- `esearch-ocr`: <https://github.com/xushengfeng/eSearch-OCR>
- `monkt/paddleocr-onnx` (`latin_PP-OCRv5_mobile_rec` ~7,86 MB, `dict.txt` 1,63 KB): <https://huggingface.co/monkt/paddleocr-onnx>
- `xberg-io/paddleocr-onnx-models`: <https://huggingface.co/xberg-io/paddleocr-onnx-models>
- `barcode-detector` (`3.2.6`, npm): <https://www.npmjs.com/package/barcode-detector>
- `zxing-wasm` (`3.1.8`, npm, `zxing_reader.wasm` ~1,04 MiB): <https://www.npmjs.com/package/zxing-wasm>
- Open Food Facts API v2 Doku & Rate Limits: <https://openfoodfacts.github.io/openfoodfacts-server/api/>

### Vision-, Zero-Shot-, YOLO- & VLM-Modelle (HuggingFace & GitHub)
- Apple MobileCLIP / MobileCLIP2: <https://github.com/apple/ml-mobileclip>
- **`felixhrdyn/mobileclip2-s0-onnx`** (INT8 Vision 11,3 MB / ~1.393 ms CPU vs. FP32 Vision 43,4 MB / ~112 ms CPU, Text INT8 61,3 MB / FP32 242,3 MB, `apple-amlr`): <https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx>
- `plhery/mobileclip2-onnx`: <https://huggingface.co/plhery/mobileclip2-onnx>
- `Xenova/clip-vit-base-patch32` (Vision INT8 89,1 MB, Text INT8 64,5 MB): <https://huggingface.co/Xenova/clip-vit-base-patch32>
- `Xenova/siglip-base-patch16-224`: <https://huggingface.co/Xenova/siglip-base-patch16-224/tree/main/onnx>
- `Xenova/mobilevit-xx-small` (INT8 1,92 MB): <https://huggingface.co/Xenova/mobilevit-xx-small>
- `Xenova/mobilevit-small` (FP32 22,6 MB): <https://huggingface.co/Xenova/mobilevit-small/tree/main/onnx>
- `juan1211/pratos-convnext-tiny-food101` (FP32 107 MB, INT8 33 MB): <https://huggingface.co/juan1211/pratos-convnext-tiny-food101>
- `onnx-community/swin-finetuned-food101-ONNX`: <https://huggingface.co/onnx-community/swin-finetuned-food101-ONNX>
- `onnx-community/SmolVLM-256M-Instruct`: <https://huggingface.co/onnx-community/SmolVLM-256M-Instruct>
- `onnx-community/Florence-2-base-ft`: <https://huggingface.co/onnx-community/Florence-2-base-ft>
- `vikhyatk/moondream2`: <https://huggingface.co/vikhyatk/moondream2>
- `Xenova/trocr-small-printed`: <https://huggingface.co/Xenova/trocr-small-printed>

### Browser-API-Lücken auf iOS Safari (MDN / CanIUse)
- `navigator.deviceMemory`: nicht unterstützt (`undefined`)
- `performance.memory` & `performance.measureUserAgentSpecificMemory()`: nicht unterstützt
- `Cross-Origin-Embedder-Policy: credentialless`: nicht unterstützt (für `SharedArrayBuffer` zwingend `require-corp` + CORP/CORS)

---

*Synthese der Recherche 2025/2026 inkl. Live-Benchmark-Befund aus `felixhrdyn/mobileclip2-s0-onnx`.*

---

## 9. Nachtrag 24.12.2026: PP-OCR gegen Tesseract, Russisch, automatische Schriftwahl

Ersetzt die Schätzungen zu PP-OCR in Abschnitt 2.1. Gemessen in Chrome mit `onnxruntime-web` (WASM, ein Thread) und dem Tabellenleser der App (Stand `51228f6`). Skripte: `scripts/bench/ppocr/`, Daten: `.cache/` (nicht im Repo).

**Empfehlung:** PP-OCRv6 tiny ersetzt Tesseract als Hauptleser, aber nur Werte übernehmen, die die Tabelle selbst belegt (`support === 'table'`). Für kyrillische Etiketten eslav PP-OCRv5 nachladen, Schrift pro Foto erkennen. Vor dem Einbau Speicher und Laufzeit auf einem iPhone messen.

### 9.1 Lateinische Etiketten (richtig / falsch / kein Wert)

| Leser | Modelle | 200 Fotos, Stichprobe | 345 Fotos, erst am Ende gemessen | 497 Fotos, alte Sets |
| :--- | :--- | :--- | :--- | :--- |
| Tesseract `deu` (heute) | 0,85 MB + Core 3,9 MB | 76 / 3 / 121 | 140 / 5 / 200 | 227 / 0 / 270 |
| **PP-OCRv6 tiny, nur Tabellenwerte** | **6,2 MB** | **151 / 2 / 47** | **259 / 3 / 83** | **344 / 3 / 150** |
| PP-OCRv6 tiny, alle Werte | 6,2 MB | 162 / 5 / 33 | 281 / 6 / 58 | 355 / 3 / 139 |
| PP-OCRv5 mobile + latin | 12,9 MB | 140 / 3 / 57 | – | – |
| PP-OCRv6 small | 31 MB | 158 / 4 / 38 | – | – |
| Nur wenn Tesseract = v6 tiny | beide | 72 / 0 / 128 | 136 / 0 / 209 | 216 / 0 / 281 |
| Tesseract, sonst v6 tiny | beide | 163 / 8 / 29 | 282 / 11 / 52 | 366 / 3 / 128 |

Übereinstimmung ist am sichersten, liest aber weniger als Tesseract allein. Als Ersatzleser summieren sich die Fehler beider. PP-OCR-Fehler sind meist falsche Zeilen auf gewölbten Packungen (5,4 → 4,5), die Portionsspalte (36 → 72) oder ein verlorenes Komma, selten falsch gelesene Ziffern.

### 9.2 Russische Etiketten (290 Fotos)

Mit kyrillischen Nährwertnamen und einem Leser für Fließtext („белки 5,4 г, жиры …“), der nur Werte mit stimmiger Energiebilanz annimmt; beides fehlt der App noch.

| Leser | Größe | richtig / falsch / kein Wert |
| :--- | :--- | :--- |
| App heute, `deu` | – | 12 / 0 / 278 |
| App heute mit russischer Einstellung (`deu+eng+rus`), ohne Zusätze | 4,5 MB | 56 / 0 / 234 |
| dieselbe, mit Zusätzen | 4,5 MB | 64 / 0 / 226 |
| dieselbe, `rus` und `deu` aus `tessdata_best` (auf Integer umgerechnet) | 6,0 MB | 73 / 1 / 216 |
| metrika-labs v6 tiny, kyrillisch | 2,5 MB | 132 / 1 / 157 |
| cyrillic PP-OCRv5 | 8,1 MB | 143 / 1 / 146 |
| **eslav PP-OCRv5** | **7,9 MB** | **140 / 0 / 150** |
| metrika-labs v6 small, kyrillisch | 12,5 MB | 155 / 2 / 133 |

PP-Zeilen mit det v6 tiny (+1,8 MB), alle Werte statt nur Tabellenwerte. `tessdata_best` im Original (Float) stürzt im ausgelieferten Tesseract-Core ab. eslav fehlen `ß` und kasachische Buchstaben, den v6-Modellen von metrika-labs `ß`. Letztere brauchen rechts aufgefüllte Zeilen (mind. 640 px), sonst fehlen Buchstaben.

### 9.3 Schrifterkennung pro Foto (890 Fotos)

Det v6 tiny bei 960 px, zwölf Zeilen mit dem kyrillischen Modell lesen, Buchstaben zählen, die es nur in einer Schrift gibt; ab 50 % kyrillisch, unter acht Buchstaben „unklar“.

| Erkenner | kyrillisch (200) | lateinisch (630) | gemischt (57) |
| :--- | :--- | :--- | :--- |
| metrika v6 tiny | 196 richtig, 4 unklar | 617 richtig, 3 falsch, 10 unklar | 18 kyrillisch, 39 lateinisch |
| cyrillic v5 | 196 richtig, 4 unklar | 623 richtig, 7 unklar | 12 kyrillisch, 45 lateinisch |

Kein kyrillisches Etikett wurde für lateinisch gehalten. Aus den Einzelläufen zusammengesetzt (Schriftwahl, dann passender Leser, bei keinem Wert der andere): russische Sets 143 / 0 / 147 statt 39 / 0 / 251 nur mit dem lateinischen Modell. Lateinische Sets: ohne zweiten Versuch 3 von 448 richtigen Werten weniger, mit ihm keiner. Was eslav auf lateinischen Fotos ohne Wert liefert, ist nicht gemessen.

### 9.4 Laufzeit, Speicher, Download

- **Allein, 40 Fotos, M4-Desktop:** Tesseract Median 2,2 s, Spitze 762 MB; v6 tiny 2,0 s, 1.026 MB; v5 mobile 4,9 s, 1.140 MB. Das ist der ganze Seitenprozess samt Fotos, kein iPhone-Wert. Der Seitendurchlauf nutzt bis 1.920 px; 1.280 px sollte Speicher sparen, ist aber nicht gemessen.
- **`onnxruntime-node`, ein Thread, Modelle einzeln mit leerem Bild:** det v6 tiny 129 ms (1.280 × 960), det v5 192 ms; pro Zeile v6 tiny 4 ms, eslav 18 ms. Die Trefferquoten stammen nur aus Chrome.
- **Offline-Download:** det + lateinisch 6,2 MB, dazu metrika tiny zum Erkennen der Schrift 2,5 MB und eslav zum Lesen 7,9 MB: **16,6 MB**. Entfällt Tesseract, spart das rund 8,4 MB. Sparvariante nur mit metrika tiny: 8,7 MB, russische Sets 142 / 1 / 147. Die ORT-WASM ist für die Bilderkennung schon dabei.

### 9.5 Einbau

- **`src/lib/core/ml/paddle.worker.ts`:** eigener ORT-Worker (`wasm`, ein Thread, Speicher-Arena aus). Nachrichten `detect`, `recognize`, `release`; immer nur ein Erkennungsmodell geladen, Tensoren und Canvas sofort freigeben.
- **`src/lib/core/ml/labelScript.ts`:** `detectScript(lines: string[]): 'latin' | 'cyrillic' | 'unclear'`, reine Funktion mit Unit-Tests.
- **`src/lib/core/ml/paddleOcr.ts`:** liefert eine `LabelSource` für `readNutritionLabel`. Ablauf: det → zwölf Zeilen mit metrika tiny → freigeben → passendes Modell → bei „unklar“ oder keinem Wert das andere.
- **`exclusive.ts`:** Paddle-Worker in dieselbe Sperre; vor der Bilderkennung beenden.
- **`cache.ts`, `OfflineSetup`:** vier Modelle mit SHA-256 in OPFS. Einstellung `ocrRussian` entfällt.
- **`tableLayout.ts`, `tableNutrients.ts`, `labelTable.ts`:** russische Namen in allen Fällen, `г/мл/ккал/кДж`, Fließtext-Leser (Vorlage `scripts/bench/ppocr/prose.mjs`).
- **Reihenfolge:** iPhone-Messung → lateinischer Leser → Zeilenfehler auf gewölbten Packungen → Kyrillisch und Schriftwahl.

### 9.6 Eingebaut als Versuch (24.12.2026)

Schalter im Labor, standardmäßig aus (`be_ocr_engine`). Gemessen über den Weg der App (`runExclusiveOcr`, Leser `app:*` in `run.mjs`), richtig / falsch / kein Wert:

| Leser | 1.042 lateinische Fotos | 290 russische Fotos |
| :--- | :--- | :--- |
| Tesseract (`deu`; russisch `deu+eng+rus`) | 443 / 8 / 591 | 56 / 0 / 234 |
| **PP-OCR, nur Tabellenwerte** | **754 / 8 / 280** | **63 / 0 / 227** |

- **Kyrillisches Modell:** nur mit Tabellenwerten eslav v5 64 / 0, cyrillic v5 63 / 0, metrika tiny 67 / 1, metrika small 73 / 1. Also eslav: kein falscher Wert, davon die meisten richtigen, und das kleinere der beiden. metrika tiny bestimmt nur die Schrift.
- **Zweiter Versuch mit der anderen Schrift:** eslav las auf rein lateinischen Etiketten 5 von 31 Werten falsch. Seine Werte zählen darum nur, wenn es selbst mindestens acht kyrillische Buchstaben gelesen hat; ohne kyrillische Buchstaben in der Stichprobe entfällt der Versuch. Ohne diese Regel: 778 / 13 / 251. Sie entstand an denselben Fotos.
- **Fließtext:** `runningText.ts` liest Werte aus Sätzen auf kyrillischen Etiketten, wenn die Tabelle keinen belegt und die Energiebilanz genau einen zulässt. Russisch über den App-Weg damit 109 / 0 / 181 statt 63 / 0 / 227. Die Regeln entstanden an denselben Fotos.
- **Wortschatz:** `labelScript.ts` übersetzt kyrillische Namen und Einheiten vor dem Tabellenleser. Tesseract liest deshalb unverändert.
- **Allein, je 40 Fotos, M4-Desktop:** deutsch PP-OCR Median 2,2 s, Spitze 875 MB, Tesseract 1,6 s, 730 MB; russisch 4,4 s, 975 MB gegen 3,9 s, 676 MB. PP-OCR startet dabei für jedes Foto neu. Auf dem iPhone noch nicht gemessen.

### 9.7 Daten und Grenzen

- **Deutsch:** 545 Fotos aus `openfoodfacts/nutrient-detection-layout` (von Hand annotiert, CC BY-SA 3.0). **Russisch:** 260 Fotos über `openfoodfacts/product-database` (Daten ODbL, Fotos CC BY-SA 3.0) und 30 kyrillische aus dem ersten Datensatz. Einen fertigen Datensatz russischer Nährwertetiketten mit geprüften Werten habe ich nicht gefunden.
- **Referenzen:** nur dort am Foto geprüft und korrigiert, wo ein Leser widersprach; übrige Fehler sind möglich.
- **Russische Zahlen sind eher zu günstig:** Namen und Fließtext-Leser entstanden an denselben Fotos.
- **VLMs** (Granite-Docling, GLM-OCR, PaddleOCR-VL, SmolVLM) bleiben zu groß (ab etwa 170 MB) und können Zahlen erfinden.

**Quellen (PP-OCR-Modelle alle Apache-2.0):** [v6 tiny det](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx) · [v6 tiny rec](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_rec_onnx) · [v6 small rec](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx) · [v5 mobile det](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx) · [latin v5](https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx) · [eslav v5](https://huggingface.co/PaddlePaddle/eslav_PP-OCRv5_mobile_rec_onnx) · [cyrillic v5](https://huggingface.co/PaddlePaddle/cyrillic_PP-OCRv5_mobile_rec_onnx) · [metrika v6 tiny](https://huggingface.co/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx) · [PP-OCRv6-Doku](http://www.paddleocr.ai/main/en/version3.x/algorithm/PP-OCRv6/PP-OCRv6.html) · [Nährwert-Fotos](https://huggingface.co/datasets/openfoodfacts/nutrient-detection-layout) · [OFF-Datenbank](https://huggingface.co/datasets/openfoodfacts/product-database) · [ru-ocr-benchmark-hard](https://huggingface.co/datasets/metrika-labs/ru-ocr-benchmark-hard) · [Granite-Docling](https://huggingface.co/onnx-community/granite-docling-258M-ONNX) · [GLM-OCR](https://huggingface.co/onnx-community/GLM-OCR-ONNX)
