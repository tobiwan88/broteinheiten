# Recherche: Kompakte Browser-ML-, OCR- & Barcode-Modelle für „broteinheiten“

> **Zielrahmen:** Reine Client-Side Web-App / PWA ohne eigenen Backend-Server, lauffähig auf Desktop **und iOS Safari** im Zielbudget **< 100–150 MB Download/RAM**.  
> **Stand der Recherche:** 2025/2026 (u. a. Tesseract.js v7, Transformers.js v4, PP-OCRv5 mobile, MobileCLIP2-S0, `zxing-wasm` v3).  
> **Hinweis zu Kennzahlen:** Dateigrößen, Paketversionen und Release-Werte stammen direkt aus den verlinkten Quellen. Geschätzte iPhone-Latenzen und RAM-Werte sind als **Richtwerte / Schätzungen** gekennzeichnet und müssen auf echten iPhones (iOS Safari) nachgemessen werden.

---

## Executive Summary (Top-Empfehlungen für den Prototyp)

| Aufgabe | Empfohlene Lösung | Download-Budget | Warum? |
| :--- | :--- | :--- | :--- |
| **Express-Spur (Verpackung)** | `barcode-detector` (`3.2.6`, mit `zxing-wasm` `3.1.8`) + **Open Food Facts API v2** | **~1,04 MiB** (`.wasm`) | Schnellster, genauester Weg für verpackte Produkte mit EAN-13/EAN-8; liefert direkt `carbohydrates_100g` & `serving_size`. |
| **OCR (Nährwerttabelle)** | **Prototyp-Start:** `tesseract.js` v7 (`deu+eng`, `tessdata_fast`)<br>**Qualitäts-Upgrade (A/B-Test):** `PP-OCRv5 mobile` (`det` + `latin_rec` ONNX) | **~9,5–10 MB** (Tesseract)<br>**~12,5 MB** (PP-OCRv5 mobile) | Tesseract.js v7 ist extrem wartungsarm, ~47 % weniger Worker-RAM als v6 (164 MB Benchmark) und sofort stabil. PP-OCRv5 mobile Latin ist bei kleinen/gekrümmten Tabellen oft stärker, erfordert aber eigenes Tensor-/iOS-Memory-Handling und Umlaut-Prüfung im `dict.txt`. |
| **Lose Food-Objekte** | **MobileCLIP2-S0 (ONNX)** (`felixhrdyn/mobileclip2-s0-onnx`) **mit vorab berechneten Text-Embeddings** | **~11,3 MB** (INT8 Vision) + ~0,4–1 MB Embeddings *(FP32-Vision: 43,4 MB)* | Zero-Shot-Genauigkeit auf Niveau OpenAI ViT-B/16 (71,5 % ImageNet-1k Top-1) bei winziger Größe. Durch Build-Time-Precomputing deutscher/englischer Food-Kandidaten entfällt der 61–242 MB große Text-Encoder im Browser komplett! *(Hinweis: Apple-AMLR-Lizenz beachten.)* |
| **Label-vs-Objekt-Router (< 300 ms)** | **Kaskade:** Barcode-Pre-Check → Canvas-Heuristik (Sobel, Sättigung, Projektion) → optional MobileCLIP2-S0 Anchor-Score | **0 MB** extra | Canvas-Heuristik läuft in ~10–30 ms (auf 256–320 px); bei Grauzone entscheidet derselbe MobileCLIP2-Vektor ohne Extra-Modell. |
| **Kleine VLMs (SmolVLM / Florence-2 / Moondream)** | **Nicht für v1 auf iOS Safari** | 250 MB – 1,3 GB | Über dem Download-/RAM-Budget; akute OOM-/WebGPU-Crash-Gefahr (`com.apple.WebKit.GPU`) auf iOS Safari. |

**Gesamter Prototyp-Kern (Download):** **~22–24 MB** (Barcode 1,1 MB + Tesseract.js v7 DE+EN fast ~9,5–10 MB + MobileCLIP2-S0 INT8 Vision + Food-Embeddings ~12 MB) — weit unter dem 100–150 MB Limit! Selbst mit dem FP32-Vision-Encoder (43,4 MB) und PP-OCRv5 mobile (12,5 MB) bleibt man unter **~60 MB**.

---

## 1. Kompakte OCR-Modelle & Barcode-Scan im Browser

### 1.1 Vergleich OCR-Engines (Client-Side)

| Engine / Modell | Downloadgröße | Backend | Geschätzte Latenz (iPhone, 1000–1280 px)* | Geschätzter RAM (Worker/Tab)* | Stärken bei dt. Nährwerttabellen | Schwächen / iOS-Safari-Risiken |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`tesseract.js` v7 (`deu+eng`, `tessdata_fast`)** | Core WASM ~4,0–4,5 MB (~1,5–2 MB gzip) + `deu` fast **~1,5 MB** + `eng` fast **~4,0 MB** → **~9,5–10 MB** roh (~5–7 MB übertragen) | WASM (LSTM-only, single worker) | ~1,2–3,5 s | ~164 MB (v7 Web-Benchmark: Rückgang von 311 MB in v6) | Sehr sauber bei geraden, kontrastreichen Etiketten; volle deutsche Umlaut- & `ß`-Unterstützung; v6/v7 behebt alte Memory Leaks; keine ONNX-JSEP-Bugs; Caching out of the box | Schwächer bei stark gekrümmten Dosen/Beuteln, winziger Schrift (< 8 px Glyphenhöhe) und komplexen Tabellenlinien ohne Vorverarbeitung (Grayscale/Kontrast/Crop). **Niemals** pro Bild neuen Worker erzeugen (Singleton wiederverwenden!). |
| **`tesseract.js` v7 (`deu`, `tessdata_best`)** | Core ~4,5 MB + `deu` best **~50–55 MB** | WASM (Float-LSTM) | ~3–8 s | > 250–350 MB | Etwas höhere Erkennungsrate bei schwierigen Fonts | Zu groß & langsam für den initialen Mobile-Start; für Nährwerttabellen meist schlechteres Preis-Leistungs-Verhältnis als PP-OCRv5 mobile. |
| **PP-OCRv4 mobile (`@gutenye/ocr-browser` ~v1.4.x / `esearch-ocr` / `ppu-paddle-ocr`)** | `det` **~4,75 MB** + `rec` **~10,9 MB** (General/CN) + `cls` **~0,6 MB** → **~16,3 MB** | `onnxruntime-web` (WASM) | ~1,0–3,0 s | ~150–300 MB | Robustere Zeilendetektion (DBNet) bei leicht gedrehten/gekrümmten Verpackungen | `en_PP-OCRv4_rec` (~11–15 MB) hat **keine Umlaute** (`ä/ö/ü/ß` werden zu `a/o/u`!); `latin_PP-OCRv3_rec` (~8–11 MB) lückenhaft. WebKit/Safari-JSEP-Memory-Leak-Risiko bei `onnxruntime-web`. |
| **PP-OCRv5 mobile (Latin)** (`monkt/paddleocr-onnx` / `xberg-io/paddleocr-onnx-models`) | `det` **~4,6 MB** + `latin_PP-OCRv5_mobile_rec` **~7,86 MB** + `dict.txt` (1,63 KB) → **~12,5 MB** *(Achtung: `PP-OCRv5` Server-Modelle sind ~85 MB/Modell → unbrauchbar im Browser!)* | `onnxruntime-web` (WASM) | ~1,0–2,8 s | ~150–280 MB | Aktuell bestes kompaktes Erkennungs-zu-Größen-Verhältnis; kompakte Latin-Rec-Datei; starke Zeilen-/Zahlen-Erkennung | Dictionary muss explizit auf **`ä, ö, ü, Ä, Ö, Ü, ß`** (und ggf. `ẞ`) geprüft werden! Mehr Integrationsaufwand (Canvas-Resize, DBNet-Postprocessing, CTC-Decoding, manuelles `tensor.dispose()`). Safari JSEP/WASM-Bugs beachten! |
| **TrOCR (`Xenova/trocr-small-printed`)** | Gesamtrepo **~832 MB** (Encoder + Decoder) | Transformers.js (WASM/WebGPU) | > 5–15 s (Zeilenweise!) | > 500 MB – 1 GB+ | Sehr gut auf einzelnen vorgeschnittenen Textzeilen | Braucht **zusätzlich** einen Text-Zeilen-Detektor; Download & Speicher sprengen das Budget um ein Vielfaches. |
| **Florence-2-base (`onnx-community/Florence-2-base-ft`)** | **~1,23–1,29 GB** (5 ONNX-Dateien) | Transformers.js (WebGPU) | Nicht praktikabel auf iOS | OOM-Crash-Gefahr | Starkes Allround-OCR + Layout | Für mobile PWA/iOS Safari komplett überdimensioniert. |

*\*Richtwerte für typische iPhone-Hardware (iPhone 13–16) im Browser-Single-Thread-WASM-Modus nach Downscaling auf ca. 960–1280 px maximale Kantenlänge.*

### 1.2 Details zu Tesseract.js v6/v7 & deutschen Nährwerttabellen
- **v6.0.0 (Januar 2025):** Behob einen langjährigen Memory Leak; schaltete teure Nicht-Text-Outputs (`hocr`, `tsv`, etc.) standardmäßig ab, um Speicher & Zeit zu sparen; entfernte veraltete APIs (`loadLanguage`, `initialize`).
- **v7.0.0 (Dezember 2025):** Beschleunigt die Laufzeit um **15–35 %** und senkt den Worker-RAM in Web-Benchmarks um **~47 % (311 MB → 164 MB)**.
- **Größen-Hinweis zu `deu.traineddata` (`tessdata_fast`):** Die offizielle integer-quantisierte `deu.traineddata` aus `tesseract-ocr/tessdata_fast` ist nur ca. **1,5 MB** groß (während `eng.traineddata` fast bei **~3,9–4,1 MB** liegt). *Wichtiger Check beim Build:* In manchen Sekundärquellen werden größere `deu`-Dateien (~20 MB) erwähnt — dabei handelt es sich meist um unkomprimierte/abweichende Bundles oder ältere Versionen. Im Prototyp **unbedingt explizit** `langPath` auf `tessdata_fast` (oder selbst gehostete Dateien in `/public/tessdata/`) pinnen und die exakte Byte-Größe im DevTools-Network-Tab verifizieren!
- **Praxis-Tipp für Nährwerttabellen:**
  1. Bild auf **max. 1200–1600 px** herunterskalieren (iPhone-Kameras liefern 12–48 MP → führt sonst sofort zu Memory-Spikes & 10+ s Laufzeit).
  2. Graustufen + leichter lokaler Kontrast-Stretch / Binarisierung auf `<canvas>` verbessern Zahlen (`5,4 g`, `0,5 g`) deutlich.
  3. Nur einen **Single-Worker-Singleton** initialisieren und wiederverwenden.
  4. Nach dem OCR-Text extrahiert ein **deterministischer Regex/Fuzzy-Parser** Werte wie `Kohlenhydrate`, `davon Zucker`, `Ballaststoffe`, `Energie`, `pro 100 g/ml`, `Portion` —inkl. typischer OCR-Fehler (`0`/`O`, `l`/`1`, `,`/`.`, `g`/`q`).

### 1.3 Das Umlaut-Problem bei PaddleOCR
PaddleOCR-Erkennungsmodelle können **nur** Zeichen ausgeben, die in ihrer zugehörigen `dict.txt` stehen:
- `en_PP-OCRv4_rec`: **Nur ASCII** (~96 Zeichen) → `Nährwerte` wird zu `Nahrwerte`, `Zucker` klappt zwar, aber `Größe`, `Portionsgröße`, `Gemüse`, `Süßungsmittel` schlagen fehl.
- `latin_PP-OCRv5_mobile_rec` (**~7,86 MB** ONNX + **1,63 KB** `dict.txt`): Deutlich breitere Abdeckung europäischer Diakritika (`ä/ö/ü/ß`), aber Sonderzeichen wie großes `ẞ` oder typografische Anführungszeichen (`„`) können fehlen. Vor Einsatz **direkt die `dict.txt` prüfen**!
- **iOS-Safari-Warnung für `onnxruntime-web`:** Bei älteren/aktuellen WebKit-Versionen (u. a. Safari 18 / 26) wurden kritische Memory-Leak- & CPU-Spikes beim Einsatz von JSEP/WASM-Konfigurationen dokumentiert (Details dazu in `docs/research-ios-infra.md`). Deshalb im Prototyp: reines WASM ohne aggressives Multithreading testen und **nach jedem Run explizit `tensor.dispose()`** aufrufen.

### 1.4 Barcode-Express-Spur + Open Food Facts API v2

| Bibliothek | Engine | Status | Größe | Fazit |
| :--- | :--- | :--- | :--- | :--- |
| **`barcode-detector`** (`3.2.6`) + **`zxing-wasm`** (`3.1.8`) | C++ ZXing → WASM (bzw. natives W3C `BarcodeDetector` wo verfügbar) | **Aktiv gepflegt** | JS-Wrapper wenige KB + `zxing_reader.wasm` **~1,04 MiB** (~1.065 KB uncompressed; `full` 1,46 MiB) | **Klare Empfehlung.** Standardkonformes Interface, extrem schnell, auch im Web Worker nutzbar. |
| **`html5-qrcode`** | Alter JS-Port von ZXing | Weitgehend eingefroren (seit ~2023 kaum Updates) | ~200–300 KB JS | **Nicht verwenden** für neue Projekte (langsamer, unflexibles UI-Coupling). |

**Open Food Facts API v2 Integration:**
- Endpoint: `https://world.openfoodfacts.org/api/v2/product/{barcode}.json?fields=product_name,brands,serving_size,nutriments`
- Relevante Felder: `product.serving_size` (z. B. `"30 g"`), `product.nutriments.carbohydrates_100g`, `product.nutriments.carbohydrates_serving`, `product.nutriments.carbohydrates_unit`.
- Rate Limits (ODbL, öffentliche Infrastruktur): ca. **100 req/min** für Product Reads, ca. **10 req/min** für Such-Queries (`/api/v2/search`).
- **Browser-Besonderheit `User-Agent`:** Die OFF-Doku fordert einen beschreibenden `User-Agent`-Header (`App-Name/Version (URL/Email)`). In Browser-`fetch()` ist `User-Agent` jedoch ein *Forbidden Header Name* und darf von JavaScript nicht überschrieben werden — der Browser sendet automatisch seinen eigenen UA. Für kleine Nutzermengen / Prototypen funktioniert der direkte Aufruf mit `?fields=...` trotzdem; bei Skalierung sollte ein minimaler Proxy oder lokaler Snapshot/Cache genutzt werden.

---

## 2. Kompakte Food-Erkennungsmodelle (lose Einzelobjekte)

Herausforderung bei „broteinheiten“: Typische Alltagsszenen im deutschsprachigen Raum sind **lose Einzelstücke** wie *Apfel, Mandarine, Banane, Praline, Stück Schokolade, Laugenbrezel, Brötchen, Croissant, Gummibärchen* — oft einzeln in der Hand, auf einem Teller oder Tisch.

### 2.1 Vergleich: Klassische Image Classifiers vs. Zero-Shot (CLIP/SigLIP/MobileCLIP) vs. YOLO

| Modell / HuggingFace-Repo | Typ / Trainingsbasis | Downloadgröße (ONNX) | Backend | Geschätzte Latenz (iPhone)* | Eignung für dt. lose Einzelobjekte |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Xenova/mobilevit-xx-small`** | Classifier (ImageNet-1k) | FP32: 5,39 MB<br>FP16: 2,96 MB<br>**INT8: 1,92 MB** | Transformers.js (WASM) | ~50–150 ms | **Schwach** für breite Food-Abdeckung (ImageNet hat nur wenige Lebensmittelklassen wie `Granny Smith`, `banana`, `pretzel`, `orange`), aber super als ultraleichtes Vor-/Router-Modell! |
| **`onnx-community/mobilenet_v2_1.0_224`** | Classifier (ImageNet-1k) | FP32: **~14 MB** *(INT8 teils Qualitätsverlust in WASM)* | Transformers.js (WASM) | ~60–180 ms | Wie MobileViT: schnell, aber zu wenig spezifische deutsche Lebensmittelklassen (keine „Praline“, „Mandarine“ vs. „Orange“ schwer). |
| **`Xenova/mobilevit-small`** | Classifier (ImageNet-1k) | FP32: **22,6 MB** | Transformers.js (WASM) | ~100–250 ms | Gleiche ImageNet-Klassenlimitierung. |
| **`juan1211/pratos-convnext-tiny-food101`** | Classifier (Food-101, 87,3 % Top-1) | FP32: ~107 MB<br>**INT8: ~33 MB** | Transformers.js / ORT (WASM) | ~200–600 ms | **Begrenzt.** Food-101 kennt 101 US-/Restaurant-Gerichte (`pizza`, `hamburger`, `waffles`, `apple_pie`, `donuts`) — **keine** losen Alltagsstücke wie Apfel, Mandarine, Praline, Stück Schokolade oder Brötchen! |
| **`onnx-community/swin-finetuned-food101-ONNX`** | Classifier (Food-101) | FP32: 352 MB<br>FP16: 177 MB<br>INT8: 93,3 MB<br>Q4: 60,4 MB / BNB4: 55 MB | Transformers.js (WASM/WebGPU) | ~400–1200 ms | Größer als ConvNeXt-Tiny mit demselben Food-101-Klassenproblem. |
| **`Xenova/vit-base-patch16-224`** | Classifier (ImageNet-1k) | FP32: ~330–340 MB<br>INT8: ~84 MB | Transformers.js (WASM) | ~300–900 ms | Zu groß für den Nutzen (nur ImageNet-1k). |
| **`felixhrdyn/mobileclip2-s0-onnx`** *(Apple MobileCLIP2-S0, FastViT, 512-dim)* | **Zero-Shot Vision-Language** (71,5 % ImageNet-1k Zero-Shot Top-1) | **Vision INT8: 11,3 MB**<br>Vision FP32: 43,4 MB<br>Text INT8: 61,3 MB<br>Text FP32: 242,3 MB | `onnxruntime-web` (WASM) *(auch `plhery/mobileclip2-onnx` für Transformers.js)* | ~150–450 ms (nur Vision-Pass!) | **Sehr stark!** Frei definierbare deutsche/englische Food-Kandidaten (z. B. *Mandarine, Praline, Laugenbrezel, Stück Vollmilchschokolade, Brötchen*). **Mit vorab berechneten Text-Embeddings braucht der Browser nur 11,3 MB!** |
| **`Xenova/clip-vit-base-patch32`** | Zero-Shot Vision-Language (englisch) | Vision INT8: **89,1 MB** (FP32: 578 MB, FP16: 289 MB)<br>Text INT8: **64,5 MB** (FP32: 242 MB, FP16: 121 MB) | Transformers.js (WASM/WebGPU) | ~400–1200 ms (nur Vision) | Solide, aber **8× größer** als MobileCLIP2-S0 Vision INT8 (89 MB vs. 11,3 MB) und **schlechtere Zero-Shot-Accuracy** als MobileCLIP2-S0! |
| **`Xenova/siglip-base-patch16-224`** / **`onnx-community/siglip2-base-patch16-224-ONNX`** | Zero-Shot Vision-Language (SigLIP 2: **multilingual!**) | Unquantisiert ~800 MB – 1,5 GB *(FP16/INT8 entsprechend kleiner, aber meist > 150–300 MB gesamt)* | Transformers.js (WebGPU/WASM) | ~500–2000 ms | SigLIP 2 hat beste Qualität inkl. direktem Deutsch-Verständnis, ist aber für ein < 100–150 MB iOS-Budget derzeit zu schwer (höchstens als späteres Desktop-/WebGPU-Upgrade). |
| **`yolov9t` / `yolo11n` / `yolov8n`** | Objekterkennung (COCO-80, Bounding Box) | `yolov9t`: **~8,7–9 MB** FP32<br>`yolo11n`: **~10–11 MB** FP32<br>`yolov8n`: **~12–13 MB** FP32 *(INT8 jeweils ca. halb so groß)* | `onnxruntime-web` (WASM) | ~120–400 ms | Nur ~10 COCO-Food-Klassen (`apple`, `banana`, `orange`, `carrot`, `broccoli`, `hot dog`, `pizza`, `donut`, `cake`, `sandwich`). Nützlich als **Auto-Cropper** (falls viel Hintergrund im Bild), **nicht** als alleiniger Food-Erkenner. |

*\*Richtwerte für iPhone (WASM single-thread).*

### 2.2 Der entscheidende Architektur-Trick für Zero-Shot im Browser (Precomputed Embeddings)

Ein großes Missverständnis bei CLIP/MobileCLIP im Browser ist, dass man immer **beide** Encoder (Vision **und** Text) herunterladen müsste. Da unsere Food-Kandidatenliste bekannt und kuratiert ist (z. B. 200–500 deutsche Lebensmittel mit verknüpften BE/KE- & Portionsdaten):

1. **Beim Build (einmalig in Python/Node):** Erzeuge für jedes Lebensmittel 1–3 präzise englische Prompt-Templates (da MobileCLIP2 englisch trainiert ist — z. B. für *Mandarine*: `"a close-up photo of a tangerine or clementine"`, für *Praline*: `"a single chocolate praline truffle"`, für *Stück Schokolade*: `"a broken piece of chocolate bar"`).
2. **Mittle & normalisiere** die 512-dimensionalen Text-Embeddings pro Item.
3. **Speicherbedarf für 500 Lebensmittel:** `500 × 512 × 4 Byte (Float32)` = **~1,0 MB** roh (als `Float16`/gzip ca. **~250–450 KB**!).
4. **Zur Laufzeit im Browser:**
   - Lade **nur** `vision_model_quantized.onnx` (**11,3 MB** INT8 — oder falls Quantisierung bei feinen Unterschieden wie Mandarine vs. Orange zu stark streut, `vision_model.onnx` **43,4 MB** FP32!).
   - Berechne einen einzigen Bild-Vektor (`512` Floats) und mache das Skalarprodukt (Cosine Similarity) gegen die 500 vorberechneten Vektoren → **< 1 ms in JavaScript!**
   - Liefere die **Top-3-Kandidaten** mit Konfidenz-Score direkt an den Nutzer (z. B. „Mandarine / Clementine (82 %) · Orange (11 %) · Aprikose (3 %)“) + passende Portions-Buttons (`1 klein`, `1 mittel`, `1 groß` oder `1 Stück`).

> **Lizenz-Hinweis:** `apple/MobileCLIP2-S0` (und davon abgeleitete ONNX-Repos wie `felixhrdyn/mobileclip2-s0-onnx`) unterliegt der **`apple-amlr`-Lizenz** (Apple Machine Learning Research License). Für einen privaten/offenen Prototyp unproblematisch — vor kommerzieller Verbreitung Lizenzbedingungen prüfen!  
> **Praxis-Hinweis zu Prompt-Sprache:** OpenAI CLIP und Apple MobileCLIP2 sind primär **englisch** trainiert. Deutsche Labels (`"Mandarine"`, `"Praline"`) sollten intern auf englische Prompt-Vorlagen gemappt und im UI wieder auf Deutsch angezeigt werden. Echte Multilingualität direkt im Text-Encoder bietet erst **SigLIP 2** (deutlich größeres Modell) oder M-CLIP.

### 2.3 Lohnen sich sehr kleine VLMs (SmolVLM / Moondream / Florence-2) in iOS Safari?

**Klare Antwort für 2026: Nein — nicht für den initialen iOS-Safari-Prototyp.**

| VLM-Modell | Dateigrößen / Quantisierung | Laufzeit / iOS-Safari-Realität | Urteil |
| :--- | :--- | :--- | :--- |
| **`onnx-community/SmolVLM-256M-Instruct`** (SigLIP-93M + SmolLM2) | Vision FP32: **~374 MB**; komplett in `q4f16`: **~250 MB** Download | In WebGPU auf Desktop-GPUs/Macs flüssig; auf **iOS Safari** sprengt der „Duplicate Memory“-Effekt (Download-Buffer + JS ArrayBuffer + WASM-Heap + WebGPU-Buffer = leicht **> 500–1000+ MB Peak-RAM**) häufig die Per-Tab-Limits. Zusätzlich crashen große Single-Pass-Prefills (Bild-Patches + Prompt) regelmäßig den WebKit-GPU-Prozess (`com.apple.WebKit.GPU`) mit Tab-Reload. CPU-WASM dauert **viele Sekunden pro Bild** und ist für UX unbrauchbar. | **Ausscheiden für v1 iOS** *(höchstens späteres Desktop-WebGPU-Experiment mit Transformers.js v4.3+)*. |
| **`onnx-community/SmolVLM-500M-Instruct`** | Unquantisierter `onnx/`-Ordner **~6,9 GB**; einzeln quantisierte Vision q4 **~66,7 MB**, Embeddings int8 **~47 MB** | Gesamtdownload selbst quantisiert deutlich **> 300–400 MB** + Decoder-Speicher & KV-Cache. | **Ausscheiden.** |
| **`vikhyatk/moondream2`** | **0.5B tiny:** `int4` **442 MB**, `int8` **622 MB**<br>**2B:** `int4` **1,22 GB**, `int8` **1,82 GB** | Alleine der komprimierte Download ist 3–10× größer als das Gesamtbudget. | **Ausscheiden.** |
| **`onnx-community/Florence-2-base-ft`** | **~1,23–1,29 GB** gesamt (5 getrennte ONNX-Dateien) | Unverhältnismäßig groß und absturzgefährdet auf Mobilgeräten. | **Ausscheiden.** |

*Hinweis zu Transformers.js v4 (Release Februar 2026):* Die neue C++-WebGPU-Runtime und Sub-Releases (z. B. v4.3.x mit erweiterten Safari-WebGPU-Fixes und strukturiertem JSON-Output) verbessern lokale VLMs auf **Desktop/Mac** spürbar. Auf iOS Safari bleiben die harten Hardware-RAM-/Jetsam- und GPU-Watchdog-Limits der limitierende Faktor für generative VLMs.

---

## 3. Schnelle Label-vs-Objekt-Umschaltung (< 300 ms)

Um ohne Nutzerklick zuverlässig und schnell zu entscheiden, ob ein Foto eine **Verpackung / Nährwerttabelle** oder ein **loses Lebensmittel** zeigt, empfiehlt sich eine **3-stufige Kaskade**:

### Stufe 0: Barcode-Pre-Check (~30–120 ms)
- Auf einem herunterskalierten Frame (`max 960 px`) läuft `barcode-detector` (`zxing-wasm`).
- **Treffer?** → Sofortiger Sprung in die **Express-Spur (Open Food Facts API v2)**. Keine OCR und kein Food-Classifier nötig!

### Stufe 1: Reine Canvas-Heuristik (0 MB Download, **~10–30 ms** auf 256×256 bis 320×320 px)
Auf einem kleinen Offscreen-/HTML5-Canvas per `getImageData()` werden 4 sehr günstige Signale kombiniert:

| Merkmal | Erwartung: Nährwerttabelle / Etikett | Erwartung: Loses Lebensmittel |
| :--- | :--- | :--- |
| **Sobel-Kantendichte** (`3×3` Gradient > Schwelle) | **Sehr hoch** (z. B. `> 0,15–0,20`) durch dichte Textkanten & Tabellenlinien | **Niedrig bis mittel** (weiche Oberflächen, organische Konturen) |
| **Mittlere Farbsättigung (HSV/HSL)** | **Niedrig** (oft schwarz-weiß / geringer Farbanteil auf hellem Grund) | **Mittel bis hoch** (Obst, Gebäck, Schokolade haben typ. kräftigere Farben) |
| **Horizontale/vertikale Projektions-Periodizität** | **Stark ausgeprägt** (regelmäßige Zeilenabstände & Trennlinien erzeugen periodische Peaks in den Zeilensummen) | **Keine / zufällig** |
| **MSER-Proxy / Binär-Komponenten-Gleichförmigkeit** | **Viele** kleine, ähnlich hohe Blobs (Buchstaben/Ziffern) | **Wenige** große, unregelmäßige Flächen |

**Entscheidungslogik:**
- Eindeutiger Label-Score (z. B. `>= 0,70`) → direkt **OCR-Pipeline**.
- Eindeutiger Objekt-Score (z. B. `<= 0,30`) → direkt **MobileCLIP2-S0 Food-Matching**.
- **Grauzone (`0,30–0,70`)** — z. B. buntes Etikett oder Teller mit Serviette/Muster → weiter zu Stufe 2!

### Stufe 2 (nur in der Grauzone, **0 MB extra**): Zero-Shot-Anchor-Check
Wenn MobileCLIP2-S0 für die Food-Erkennung ohnehin geladen wird, kann dasselbe **bereits berechnete Bild-Embedding** in **< 1 ms** gegen 2 zusätzliche vorberechnete Anchor-Vektoren geprüft werden:
- Label-Anchor: `"a close-up photo of a nutrition facts label or ingredient text table on food packaging"`
- Objekt-Anchor: `"a photo of a single loose food item like fruit, pastry, or chocolate"`

**Vorteil:** Null zusätzlicher Modell-Download, kaum Extrazeit (~150–400 ms nur in unklaren Fällen, wobei das Embedding bei „Objekt“ direkt wiederverwendet wird!). **UI-Fallback:** Immer zwei schnelle manuelle Override-Buttons („Etikett scannen“ / „Lebensmittel erkennen“) einblenden, falls ein Motiv gekippt ist.

---

## 4. Konkrete Paket- & Modell-Empfehlung für den initialen Prototyp

### 4.1 Empfohlene npm-Pakete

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

*(Hinweis: `@huggingface/transformers` kann optional ergänzt werden — Stand 2026 ist v4 aktuell — wenn man statt direktem `onnxruntime-web` lieber das Transformers.js-Ökosystem z. B. mit `plhery/mobileclip2-onnx` oder `Xenova/mobilevit-xx-small` nutzen möchte. Für `felixhrdyn/mobileclip2-s0-onnx` mit vorab berechneten Embeddings ist direktes `onnxruntime-web` schlanker und gibt volle Kontrolle über `tensor.dispose()` und Speicherlimits auf iOS Safari!)*

### 4.2 Verifizierte HuggingFace- & CDN-Model-IDs

| Zweck | Exakte ID / Quelle | Datei(en) & Größe | Hinweis |
| :--- | :--- | :--- | :--- |
| **Barcode WASM** | npm `zxing-wasm` (self-hosted oder jsDelivr) | `zxing_reader.wasm` (~1,04 MiB) | Lokal im `/public`-Ordner hosten für sofortiges Offline-Caching. |
| **OCR (Start-Prototyp)** | `tesseract.js` v7 + `tesseract-ocr/tessdata_fast` | `tesseract-core` (~4–4,5 MB) + `deu.traineddata` (~1,5 MB) + `eng.traineddata` (~4,0 MB) | Unbedingt `tessdata_fast` erzwingen & lokal/CDN mit Cache-Header bereitstellen. |
| **OCR (A/B-Upgrade)** | HuggingFace: `monkt/paddleocr-onnx` oder `xberg-io/paddleocr-onnx-models` | `pp-ocrv5_mobile_det.onnx` (~4,6 MB) + `latin_PP-OCRv5_mobile_rec.onnx` (~7,86 MB) + `dict.txt` (1,63 KB) | Vorher `dict.txt` auf `ä, ö, ü, Ä, Ö, Ü, ß` prüfen; auf iOS ohne JSEP-Memory-Leak testen. |
| **Food Zero-Shot (Favorit)** | HuggingFace: `felixhrdyn/mobileclip2-s0-onnx` | `vision_model_quantized.onnx` (**11,3 MB**, INT8) *(A/B: `vision_model.onnx` **43,4 MB**, FP32)* + eigenes `food_embeddings.bin` (~0,3–1 MB) | Build-Script nutzt `text_model.onnx` offline in Node/Python; im Browser wird **nur** der Vision-Encoder geladen. Lizenz `apple-amlr` beachten! |
| **Food Zero-Shot (Alternative für Transformers.js)** | HuggingFace: `plhery/mobileclip2-onnx` | MobileCLIP2 S0/S2/B/L-14 (Transformers.js-Layout) | Falls einheitlich über `@huggingface/transformers` geladen werden soll. |
| **Ultralight Classifier / Backup** | HuggingFace: `Xenova/mobilevit-xx-small` | `onnx/model_quantized.onnx` (**1,92 MB**, INT8) | Nur sinnvoll für groben Test/Vor-Klassifikation (ImageNet-1k). |
| **Food-101 Benchmark-Vergleich** | HuggingFace: `juan1211/pratos-convnext-tiny-food101` | `onnx/model_quantized.onnx` (**~33 MB**, INT8) | Optionaler A/B-Test gegen MobileCLIP2 bei Tellergerichten. |
| **Optionaler Auto-Cropper** | YOLO (`yolov9t` / `yolo11n` ONNX) | FP32 ~8,7–11 MB *(INT8 ~4–6 MB)* | Erst in Iteration 2, falls Hintergrund-Störung bei losen Objekten im Feldtest auffällt. |

### 4.3 Budget-Bilanz des initialen Prototyps (ohne Backend)

- **Start-Stack (Barcode + Tesseract.js v7 DE+EN fast + MobileCLIP2-S0 INT8 Vision + 500 Embeddings):**
  - `1,04 MB + ~9,5–10 MB + 11,3 MB + ~0,5 MB` ≈ **22–23 MB** roh *(gzip/brotli deutlich weniger beim Transfer!)*
- **Erweiterter Test-Stack (+ PP-OCRv5 mobile Latin + MobileCLIP2-S0 FP32 Vision):**
  - `1,04 MB + 12,5 MB + 43,4 MB + ~0,5 MB` ≈ **~57 MB**
- **Reserven zum Zielbudget (100–150 MB):** Über **40–125 MB Puffer** für WASM-Heap, Image-Canvas und zukünftige Features.

### 4.4 Empfohlene A/B-Fragen für den ersten echten iPhone-Test
1. **OCR:** Erreicht `tesseract.js` v7 (`deu+eng`, fast) auf 15–20 echten deutschen Nährwerttabellen (inkl. gekrümmter Beutel, Dosen, spiegelnder Folie) eine nutzbare Quote, oder lohnt der Umstieg auf `PP-OCRv5 mobile` Latin?
2. **Quantisierung Food-Encoder:** Reicht `vision_model_quantized.onnx` (11,3 MB INT8) um *Mandarine vs. Orange*, *Praline vs. Schokokeks* und *Laugenbrezel vs. Brötchen* sauber in den Top-3 zu treffen, oder braucht es `vision_model.onnx` (43,4 MB FP32)?
3. **Router:** Wie oft landet die Canvas-Heuristik in der Grauzone (`0,30–0,70`) und wie sauber löst der MobileCLIP2-Anchor das auf?

---

## Quellen

- **Tesseract.js Releases & Benchmarks:**
  - v6.0.0 Release Notes (`naptha/tesseract.js`): https://github.com/naptha/tesseract.js/releases/tag/v6.0.0 *(über Suche verifiziert)*
  - v7.0.0 Release Notes (Dec 2025, 15–35 % schneller, 311 → 164 MB Worker-RAM): https://github.com/naptha/tesseract.js/releases *(über Suche verifiziert)*
  - `tesseract-ocr/tessdata_fast` (`eng.traineddata` ~3,9–4,1 MB, `deu.traineddata` ~1,5 MB): https://github.com/tesseract-ocr/tessdata_fast
  - `tesseract-core` / npm: https://www.npmjs.com/package/tesseract.js
- **PaddleOCR ONNX Browser & Modelle:**
  - `@gutenye/ocr-browser`: https://www.npmjs.com/package/@gutenye/ocr-browser
  - `ppu-paddle-ocr`: https://www.npmjs.com/package/ppu-paddle-ocr
  - `esearch-ocr`: https://github.com/xushengfeng/eSearch-OCR *(über Suche verifiziert)*
  - `monkt/paddleocr-onnx` (`latin_PP-OCRv5_mobile_rec.onnx` ~7,86 MB, `dict.txt` 1,63 KB): https://huggingface.co/monkt/paddleocr-onnx
  - `xberg-io/paddleocr-onnx-models`: https://huggingface.co/xberg-io/paddleocr-onnx-models
- **Barcode & Open Food Facts API v2:**
  - `barcode-detector` (`3.2.6`): https://www.npmjs.com/package/barcode-detector
  - `zxing-wasm` (`3.1.8`, `zxing_reader.wasm` ~1,04 MiB): https://www.npmjs.com/package/zxing-wasm
  - Open Food Facts API v2 Doku & Rate Limits: https://openfoodfacts.github.io/openfoodfacts-server/api/
- **Zero-Shot-, Classifier-, YOLO- & VLM-Modelle:**
  - Apple MobileCLIP / MobileCLIP2: https://github.com/apple/ml-mobileclip
  - `felixhrdyn/mobileclip2-s0-onnx` (Vision INT8 11,3 MB, FP32 43,4 MB, Text INT8 61,3 MB, 512-dim, 71,5 % Top-1, `apple-amlr`): https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx
  - `plhery/mobileclip2-onnx`: https://huggingface.co/plhery/mobileclip2-onnx
  - `Xenova/clip-vit-base-patch32` (`vision_model_quantized.onnx` 89,1 MB, `text_model_quantized.onnx` 64,5 MB): https://huggingface.co/Xenova/clip-vit-base-patch32
  - `Xenova/siglip-base-patch16-224`: https://huggingface.co/Xenova/siglip-base-patch16-224/tree/main/onnx
  - `Xenova/mobilevit-xx-small` (INT8 1,92 MB) & `Xenova/mobilevit-small` (FP32 22,6 MB): https://huggingface.co/Xenova/mobilevit-xx-small / https://huggingface.co/Xenova/mobilevit-small/tree/main/onnx
  - `juan1211/pratos-convnext-tiny-food101` (FP32 107 MB, INT8 33 MB): https://huggingface.co/juan1211/pratos-convnext-tiny-food101
  - `onnx-community/swin-finetuned-food101-ONNX`: https://huggingface.co/onnx-community/swin-finetuned-food101-ONNX
  - `onnx-community/SmolVLM-256M-Instruct` / `SmolVLM-500M-Instruct`: https://huggingface.co/onnx-community/SmolVLM-256M-Instruct
  - `onnx-community/Florence-2-base-ft`: https://huggingface.co/onnx-community/Florence-2-base-ft
  - `vikhyatk/moondream2`: https://huggingface.co/vikhyatk/moondream2
  - `Xenova/trocr-small-printed`: https://huggingface.co/Xenova/trocr-small-printed
  - Transformers.js v3 / v4 Release-Ankündigungen: https://huggingface.co/blog/transformersjs-v3 *(und v4 Feb 2026 Release über Suche verifiziert)*
