# iOS Safari & WebKit Infrastruktur-Recherche (`broteinheiten`)

> **Kontext:** Client-seitige Web-App / PWA zur Erkennung von Lebensmitteln, Nährwerttabellen und Barcodes (Budget: idealerweise < 100–150 MB Download & kompaktes RAM-Profil) mit Zielplattform **iOS Safari** und **installierter Home-Screen-PWA**.  
> **Stand der Recherche:** 2025/2026 (inkl. Safari 26 / iOS 26).  
> **Hinweis zu Zahlen:** Apple veröffentlicht keine verbindlichen, gerätespezifischen Jetsam-Tab-Limits. Die unten genannten MB/GB-Werte sind empirisch beobachtete Praxis-Richtwerte aus WebKit-Bugreports, GitHub-Issues und Crash-Logs (`JetsamEvent-*.ips`).

---

## Executive Summary & Konkrete Backend-Empfehlung

Für den initialen Prototyp auf iOS Safari lautet die stabilste, reproduzierbare Architektur:

1. **Standard-Backend (iOS Safari & PWA): Single-Threaded `wasm` (`numThreads = 1`, `simd = true`) in einem eigenen Web Worker** (ohne `SharedArrayBuffer`, ohne COOP/COEP-Pflicht, ohne JSEP).
2. **Kein globales `ort.env.wasm.proxy = true` in Kombination mit parallelen Sessions / WebGPU**, solange Modelle gewechselt werden – stattdessen den gesamten ML-Stack in **einem eigenen dedizierten Web Worker** kapseln und Sessions aktiv recyclen oder explizit über Worker-Neustart (`worker.terminate()`) vollständig freigeben.
3. **WebGPU nur als optionales Opt-in / A/B-Experiment ab iOS 26 / Safari 26** (und dort strikt hinter Feature-Check + Fallback auf `wasm`, niemals als Default für alle iOS-Versionen).
4. **Offline-Caching:** **OPFS** (Origin Private File System) für große ONNX-Dateien (> 20 MB) per Streaming im Worker **oder** klassische **Cache API** für kompakte Assets (< 50–100 MB pro Datei). Bei **Transformers.js v3** unter iOS unbedingt Dateien **< 200 MB** halten (wegen Speicherverdopplung beim `Cache.put()`).
5. **Persistenz:** Nutzer aktiv zur **Home-Screen-Installation (PWA)** führen – nur das umgeht zuverlässig die 7-Tage-ITP-Löschregel und aktiviert WebKits Heuristik für `navigator.storage.persist() === true`.
6. **Hybrid-Check (Option B):** Ein kleiner Cloud-Vision-Call (z. B. `gemini-2.5-flash-lite` oder `gemini-2.5-flash` ohne Thinking-Budget) kostet nur **ca. 0,10–0,50 USD pro 1.000 Bilder** und schlägt lokale Browser-WASM-Modelle bei losen Lebensmitteln, Mischgerichten und stark gekrümmten/spiegelnden Etiketten deutlich. Lokal lohnt sich für **Barcode + sauberes Etikett + Offline-Fähigkeit + Datenschutz**; Cloud als explizit wählbare Option B (Opt-in / Fallback bei niedriger lokaler Konfidenz).

---

## 1. iOS Safari / WebKit Limits (Stand 2025/2026)

### 1.1 Reale RAM-Limits: Safari-Tab vs. installierte PWA (Jetsam)

Jeder Safari-Tab und jede Home-Screen-PWA läuft in einem isolierten `com.apple.WebKit.WebContent`-Prozess. Überschreitet dieser Prozess sein Limit (oder erzeugt das System Speicherdruck), beendet iOS' Kernel-Daemon **Jetsam** den Prozess sofort und lautlos (`per-process-limit` / `ActiveHard`, `SIGKILL`/`SIGBUS`). JavaScript-Error-Handler (`window.onerror`, `try/catch`) **feuern dabei nicht** – für den Nutzer lädt die Seite abrupt neu (*„Bei dieser Webseite ist wiederholt ein Problem aufgetreten“*).

| Gerät / Klasse | Physischer RAM | Praktisch sicheres Arbeitsbudget (`WebContent`) | Empirische Jetsam-Obergrenze (`ActiveHard` / Crash) | Besonderheiten |
| :--- | :--- | :--- | :--- | :--- |
| **iPhone 13 / 14** (Standard) | 4 GB / 6 GB | **≤ 300–500 MB** (konservativ) | ~1,0–1,5 GB (bei Systemdruck auch deutlich darunter) | Hintergrund-Apps drücken Budget spürbar; WASM-Kompilierungsspitzen killen schnell |
| **iPhone 14 Pro / 15** | 6 GB | **≤ 500–700 MB** | ~1,2–1,8 GB | Deutlich stabiler für Modelle < 150 MB |
| **iPhone 15 Pro / 16 / 16 Pro** | 8 GB | **≤ 700–1.000 MB** | **~1,5–2,0 GB** (`ActiveHard 2048 MB` in iOS-Logs dokumentiert) | Auch bei 8 GB RAM bleibt ein einzelner Tab konservativ gedeckelt |
| **Home-Screen-PWA** | identisch zum Gerät | **identisch zum Safari-Tab** | **identisch (`WebContent`-Prozess)** | **Kein** höheres RAM-Limit gegenüber regulärem Tab – nur Speicher-Persistenz/ITP unterscheidet sich! |

> **Wichtige Speicherfalle:** In `WebContent` zählt **alles** zusammen: DOM, JS-Heap, Canvas/ImageBitmap-Backings, WebAssembly-Linear-Memory, WASM-Kompilierungspuffer **und** temporäre `ArrayBuffer`/`Uint8Array`-Kopien beim Download oder `Cache.put()`. Ein 150-MB-Modell kann beim Laden/Initialisieren kurzzeitig **350–600 MB** belegen.

**WebAssembly Linear Memory & Fragmentierung:**
- Obwohl Wasm32 bis zu 4 GB adressieren darf, führen große Vorab-Reservierungen (z. B. Emscripten-Defaults wie `-sMAXIMUM_MEMORY=2GB`) oder `shared: true` in WebKit schnell zu sofortigem `RangeError: Out of memory`.
- Ursache ist unter anderem WebKits **Gigacage** und virtuelle Adressraum-Fragmentierung – getrackt in [WebKit Bug 269937](https://bugs.webkit.org/show_bug.cgi?id=269937) (*MegaBug: WASM memory, SAB and Gigacage fragmentation*).
- Bei Page-Reloads kann verfügbarer Wasm-Speicher unter Umständen schrumpfen ([WebKit Bug 222097](https://bugs.webkit.org/show_bug.cgi?id=222097)), und `memory.grow()` kann die Seite ohne sauber fangbaren Fehler in den Jetsam-Crash treiben ([WebKit Bug 221530](https://bugs.webkit.org/show_bug.cgi?id=221530), [WebKit Bug 291677](https://bugs.webkit.org/show_bug.cgi?id=291677)).

**WebGPU / WebGL Buffer-Limits auf iOS:**
- **iOS 17 / iOS 18:** WebGPU war **nicht standardmäßig aktiv**, sondern nur hinter experimentellen Feature-Flags (*Settings → Safari → Advanced → Feature Flags*) vorhanden – unvollständig und für Produktion ungeeignet.
- **iOS 26 / Safari 26 (Release September 2025):** WebGPU ist erstmals **standardmäßig aktiviert** und setzt auf Apple **Metal** auf ([WebKit Blog: WebKit Features in Safari 26.0](https://webkit.org/blog/16834/webkit-features-in-safari-26-0/)).
- **WebGPU-Default-Limits:** Konservative Basiswerte starten bei **128–256 MB** (`maxBufferSize` / `maxStorageBufferBindingSize`). Höhere Werte müssen aktiv über `adapter.limits` in `requestDevice({ requiredLimits })` angefragt werden – und sind auf dem iPhone trotzdem durch das globale `WebContent`/GPU-Prozess-Limit begrenzt (zu große Single-Buffer oder riesige Single-Pass-Dispatches führen zum Crash von `com.apple.WebKit.GPU` bzw. Watchdog-Timeouts).

---

### 1.2 Aktuelle Probleme mit `onnxruntime-web`, `Transformers.js v3`, `SharedArrayBuffer`, JSEP, Asyncify & WebGPU

| Bereich | Konkretes Problem in iOS Safari / WebKit | Betroffene Komponente | Referenzen (Issues / Bugs) |
| :--- | :--- | :--- | :--- |
| **`SharedArrayBuffer` / COOP+COEP / `numThreads > 1`** | Multithreaded WASM erfordert `COOP: same-origin` + `COEP: require-corp` (**`COEP: credentialless` wird von Safari/iOS weiterhin NICHT unterstützt!**). Außerdem allokiert der Pthread-Pool viel Vorab-Speicher, führt mit `shared: true` zu sofortigem OOM oder Crashes bei großen WASM-Modulen in Workern. | `onnxruntime-web` WASM threaded, Emscripten pthreads | [onnxruntime#22086](https://github.com/microsoft/onnxruntime/issues/22086), [WebKit Bug 255103](https://bugs.webkit.org/show_bug.cgi?id=255103), [WebKit Bug 314551](https://bugs.webkit.org/show_bug.cgi?id=314551) |
| **JSEP-Modus in Safari / WebKit 26** | Massive CPU-Spitzen (400 %+) und unkontrolliertes Speicherwachstum (multi-GB auf Desktop, sofortiger Kill auf iOS) nach Inferenz – Profiler zeigen Endlosschleife/Überlast im WebKit-Compiler (`JSC::Wasm::parseAndCompileOMG()` / B3 Stack-Allocation). Betraf v. a. ORT-Web 1.20–1.23 im JSEP-Pfad. | `onnxruntime-web` (JSEP) | [onnxruntime#26827](https://github.com/microsoft/onnxruntime/issues/26827), [WebKit Bug 304810](https://bugs.webkit.org/show_bug.cgi?id=304810) |
| **WebGPU `InferenceSession.release()` Leak** | Im WebGPU-EP gibt `buffer_manager.cc` Puffer mit `wgpuBufferRelease` statt `wgpuBufferDestroy` frei. Solange eine andere Session auf demselben Device aktiv ist (z. B. OCR- + Klassifizierungs-Modell), bleibt VRAM/Unified Memory belegt, weil JS-GC im Worker kaum läuft. | `onnxruntime-web` WebGPU EP (bes. mit Proxy-Worker) | [onnxruntime#34237](https://github.com/microsoft/onnxruntime/issues/34237), Tracking: [onnxruntime#15796](https://github.com/microsoft/onnxruntime/issues/15796) |
| **Asyncify & Buffer-Verdopplung beim Laden** | Der Asyncify-Build + WebKits `Cache.put()` bei großen `.onnx_data`-Dateien halten die Gewichtsdatei temporär **~2× gleichzeitig im Speicher** (Download in `Uint8Array` + Kopie beim `Cache.put()`), was auf iOS ab ca. 0,75–1 GB unweigerlich zu `ActiveHard 2048 MB` oder `SIGBUS` führt. | `@huggingface/transformers` v3 + `onnxruntime-web` | [transformers.js#1827](https://github.com/huggingface/transformers.js/issues/1827) |
| **WebGPU Single-Pass-Last / Throttling** | Große Single-Pass-Dispatches (z. B. VLM-/LLM-Prefill) triggern GPU-Prozess-Abstürze oder Watchdog-Timeouts (~3 s); dauerhafte Vision-Schleifen drosseln nach ~10 s stark (SoC Thermal Throttling). | `Transformers.js` v3 / `onnxruntime-web` WebGPU | [transformers.js#1827](https://github.com/huggingface/transformers.js/issues/1827) (und verwandte iOS-WebGPU-Reports) |
| **Fehlende Memory-APIs** | Weder `navigator.deviceMemory` noch `performance.memory` noch `performance.measureUserAgentSpecificMemory()` werden in iOS Safari unterstützt (Datenschutz/Fingerprinting). | Web-Plattform allgemein | MDN / CanIUse (`deviceMemory`: `undefined`) |

> **Wichtiger Architekturtipp zu ORT-Web:** Der ältere **JSEP**-Pfad wird schrittweise vom nativen C++-WebGPU-EP (`ort.webgpu.bundle.min.mjs`) abgelöst. Trotzdem bleibt auf iOS die Kombination **kleine quantisierte Modelle + eigenes Single-Thread-WASM** aktuell die mit Abstand wartungs- und ausfallsicherste Lösung.

---

### 1.3 Nachweislich stabilste Einstellungen für iOS Safari

```ts
import * as ort from 'onnxruntime-web';

const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// 1. Threading: Auf iOS zwingend Single-Thread!
//    Vermeidet SharedArrayBuffer, COOP/COEP-Probleme (credentialless fehlt in Safari)
//    und Pthread-OOM-Crashes in WebKit.
ort.env.wasm.numThreads = isIOS ? 1 : Math.min(4, navigator.hardwareConcurrency || 2);

// 2. SIMD: In modernen iOS-Versionen (16.4+) stabil & deutlich schneller als scalar.
//    Nur als Notfall-Fallback abschalten.
ort.env.wasm.simd = true;

// 3. Proxy-Flag: FALSE, wenn die App bereits in einem eigenen Web Worker läuft!
//    (Doppel-Worker verkompliziert Fehlerbehandlung und Speicherfreigabe.)
ort.env.wasm.proxy = false;

// 4. Explizite lokale WASM-Pfade (offline-/PWA-sicher, kein externes CDN nötig)
ort.env.wasm.wasmPaths = '/ort/';

// 5. Execution Provider: Standard auf iOS = 'wasm'.
//    'webgpu' nur optional per Feature-Flag ab iOS 26 / Safari 26 testen!
const executionProviders: ort.InferenceSession.ExecutionProviderConfig[] = ['wasm'];

const session = await ort.InferenceSession.create(modelBuffer, {
  executionProviders,
  graphOptimizationLevel: 'all',
  // Speicherspitzen leicht reduzieren bei sehr kleinen Geräten:
  enableCpuMemArena: !isIOS,
});

// 6. Speicherfreigabe nach Benutzung:
//    - session.release() aufrufen, wenn Modell gewechselt wird.
//    - Bei WebGPU (oder nach mehreren Modellwechseln) im Zweifel den
//      dedizierten Worker komplett beenden (worker.terminate()),
//      weil nur das garantiert WASM-Heap + GPU-Puffer sofort freigibt.
await session.release();
```

**Kurzregeln für maximale Stabilität:**
- **Ein Modell gleichzeitig geladen halten** (nicht OCR + Classifier + Detektor parallel im RAM halten).
- **Quantisierung konsequent nutzen:** `int8` / `q8` (bzw. `q4f16` nur bei WebGPU, sofern stabil).
- **Eingabebilder sofort herunterskalieren** (z. B. auf Modellauflösung oder max. 1280 px Kante für OCR) und `ImageBitmap.close()` bzw. temporäre `<canvas>`-Dimensionen auf `0×0` zurücksetzen, um GPU-Backing-Stores sofort freizugeben.
- **Kein `COOP`/`COEP`-Zwang** im Prototyp: spart Ärger mit Open Food Facts / externen Ressourcen / Safari-`credentialless`-Lücke.

---

## 2. Offline-Caching & Persistenz auf iOS Safari (Q4)

### 2.1 Cache API vs. OPFS vs. IndexedDB für große ML-Modelle (20–150 MB)

| Kriterium | Cache API | OPFS (Origin Private File System) | IndexedDB |
| :--- | :--- | :--- | :--- |
| **Einsatz bei 20–150 MB Modellen** | **Gut bis ~50–100 MB/Datei**, einfachstes API | **Am besten für große Binärdateien (50–150 MB+)** | **Schlecht für große Gewichte** (Structured-Clone-/Serialisierungs-Overhead) |
| **Streaming-Schreiben (ohne RAM-Verdopplung)** | **Kritisch in WebKit:** `Cache.put()` puffert gestreamte Bodies oft komplett im `WebContent`-Prozess → Risiko RAM-Verdopplung ([transformers.js#1827](https://github.com/huggingface/transformers.js/issues/1827)) | **Sehr gut:** Im Web Worker über `createSyncAccessHandle()` bzw. `FileSystemWritableFileStream` echtes Chunk-Streaming direkt auf Disk | Ungeeignet (Blobs/ArrayBuffers müssen oft am Stück transaktional übergeben werden) |
| **Lesegeschwindigkeit (Warm Start)** | Hoch (direkt `response.arrayBuffer()`) | **Am höchsten** (direkter Byte-/Range-Zugriff, synchron im Worker möglich) | Mittel (Deserialisierungskosten) |
| **Service-Worker-Integration** | Nativ (`caches.match()` / SW-Interception) | Nur indirekt (über JS/Worker-Adapter) | Nur indirekt |
| **Default-Nutzung durch ML-Libs** | **Transformers.js v3** (Standard) | Custom Adapter (`env.customCache`, z. B. OPFS-Wrapper) | **Tesseract.js** (Standard für `.traineddata`) |
| **Unterliegt iOS Storage Quota & ITP?** | **Ja** | **Ja** | **Ja** |

### 2.2 Storage Quota, 7-Tage-ITP-Regel & `navigator.storage.persist()`

Laut offiziellem WebKit-Policy-Update ab **iOS 17 / Safari 17** ([WebKit Blog #14403: Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)) und der ITP-Spezifikation ([WebKit Blog #10218](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)):

| Szenario | Maximale Origin Quota | 7-Tage-ITP-Löschregel | `navigator.storage.persist()` | LRU-Eviction bei Speichermangel |
| :--- | :--- | :--- | :--- | :--- |
| **Regulärer Safari-Tab** | Bis **60 %** des gesamten Gerätespeichers (Gesamtlimit aller Origins: 80 %) | **Aktiv!** Nach **7 Tagen Safari-Nutzung ohne User-Interaktion** (Tap/Klick/Eingabe) werden IndexedDB, Cache API, OPFS, LocalStorage & Service Worker **lautlos gelöscht** | Meist **`false`** (keine automatische Freigabe ohne Heuristik) | Möglich, sobald Gesamtlimit erreicht ist |
| **Installierte Home-Screen-PWA** | Bis **60 %** des gesamten Gerätespeichers (eigener Container) | **Ausgenommen!** Home-Screen-Web-Apps haben einen eigenen Speichercontainer & eigenen Zähler und werden von ITPs 7-Tage-Löschung übersprungen | Häufig **`true`** ohne Benutzerdialog (WebKit-Heuristik für Home-Screen-Apps) | Nur bei extremem System-Speicherdruck oder expliziter Löschung durch Nutzer |
| **Non-Browser-WebKit-App (In-App-WebView)** | Bis **15 %** (Gesamtlimit: 20 %) | Eingeschränkt / App-abhängig | Typischerweise `false` | Aggressiver |

> **Wichtige Einsicht:** Es gibt **keinen 100-%-Schutz** gegen Storage-Eviction (z. B. wenn das iPhone fast voll ist oder der Nutzer Website-Daten löscht). Jedes Caching muss deshalb **rehydratisierbar** sein: vor dem Modell-Start prüfen, ob alle Dateien/Hashes noch lokal vorliegen, sonst mit Fortschrittsbalken sauber nachladen.

**Praktisches Pattern für Persistenz-Anfrage:**
```ts
async function ensurePersistentStorage(): Promise<{ supported: boolean; persisted: boolean }> {
  if (!navigator.storage?.persisted || !navigator.storage?.persist) {
    return { supported: false, persisted: false };
  }
  let persisted = await navigator.storage.persisted();
  if (!persisted) {
    persisted = await navigator.storage.persist();
  }
  return { supported: true, persisted };
}
```

### 2.3 Wie cachen `Transformers.js`, `onnxruntime-web` & `tesseract.js` sauber offline?

| Bibliothek | Standard-Cache | Empfehlung für iOS-Offline-PWA |
| :--- | :--- | :--- |
| **`@huggingface/transformers` (v3)** | **Cache API** (`env.useBrowserCache = true`, Cache-Key `'transformers-cache'`) | Für Modelle < 100 MB funktioniert Cache API gut. Für größere Dateien (> 100 MB) oder RAM-sparendes Streaming: `env.useBrowserCache = false`, `env.useCustomCache = true` und `env.customCache` mit einem **OPFS-Adapter** befüllen. Außerdem `env.allowRemoteModels = false` / `env.localModelPath` nutzen, sobald gebündelt/offline ausgeliefert. |
| **`onnxruntime-web`** | **Kein eingebauter persistenter Cache!** (`InferenceSession.create(url)` lädt immer wieder neu, falls kein HTTP-/SW-Cache greift) | Selbst cachen: Einmalig per `fetch()` als Stream in **OPFS** (oder Cache API für < 50 MB) speichern, bei Warm Start als `Uint8Array`/`ArrayBuffer` (oder `Blob`) an `ort.InferenceSession.create(buffer, opts)` übergeben. Bei Split-Modellen `externalData`-Option verwenden. |
| **`tesseract.js`** | **IndexedDB** (`cacheMethod: 'write'`, `gzip: true` – lädt `.traineddata.gz` und entpackt lokal) | Standard beibehalten für `.traineddata`, aber **Core-WASM & Worker-Dateien** (`tesseract-core*.wasm.js`, `worker.min.js`) zwingend im **Service Worker / Cache API** precachen und lokal hosten (kein CDN-Zwang offline). |

---

## 3. Hybrid-Check / Cloud-API-Schwelle (Q5)

### 3.1 Kostenvergleich pro 1.000 Bilder (Vision + strukturiertes JSON)

**Annahme für Vergleichbarkeit:** 1.000 Einzelbilder (typischer Smartphone-Crop **768×768 bis 1024×1024 px**), Systemprompt + JSON-Schema (**~150 Input-Text-Tokens**) und kompaktes JSON-Output für Top-3 + Portionsoptionen (**~150 Output-Tokens**). *Preise USD, Stand 2025/2026.*

| Modell | API-Tarif (Input / Output je 1M Tokens) | Bild-Token-Berechnung | Gesch. Bild-Tokens (≈ 768–1024 px) | **Kosten / 1.000 Bilder (inkl. Prompt + JSON)** | Typische Latenz (E2E) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`gemini-2.5-flash-lite`** | $0,10 / $0,40 | Fix ~258 Tokens/Bild (Standard) | ~258 Tokens | **≈ $0,10** | sehr niedrig (~0,5–1,2 s) |
| **`gemini-2.5-flash`** *(ohne Thinking)* | $0,30 / $2,50 | Fix ~258 Tokens/Bild | ~258 Tokens | **≈ $0,50** *(mit Thinking deutlich höher!)* | niedrig (~0,8–1,8 s) |
| **`gpt-4.1-mini`** | $0,40 / $1,60 | 32×32-Patches × **1,62** Faktor | ~934 (768²) bis ~1.659 (1024²) | **≈ $0,67 – $0,96** | niedrig (~0,8–1,8 s) |
| **`gpt-4o-mini`** *(Achtung: Mini-Faktor!)* | $0,15 / $0,60 | Base/Tiles × **~33,33** Billing-Faktor (`high`: 2.833 + 5.667/Tile; `low`: 2.833 fix) | ~2.833 (`low`) bis ~25.501 (`high`, 4 Tiles) | **≈ $0,54 (`low`) / $3,94 (`high`)** | niedrig (~0,8–1,8 s) |
| **`claude-haiku-4-5`** | $1,00 / $5,00 | `(W × H) / 750` | ~787 (768²) bis ~1.398 (1024²) | **≈ $1,69 – $2,30** | niedrig (~0,8–2,0 s) |

> **Achtung – `gpt-4o-mini` Kostenfalle:** Viele Drittanbieter-Rechner zeigen fälschlich 85/765 Tokens (~$0,11/1.000 Bilder). Durch OpenAIs internen **~33,33× Billing-Multiplikator** für `gpt-4o-mini`-Vision entstehen bei `detail: "high"` (1024×1024 → 4 Tiles) tatsächlich **~25.501 Bild-Tokens (~$3,83 nur fürs Bild)**. `gpt-4.1-mini` oder `gemini-2.5-flash-lite` sind hier klar berechenbarer und günstiger.

### 3.2 Wann lohnt sich Option B (Cloud-Vision) gegenüber rein lokalem WASM?

| Kriterium | Rein lokal (iOS Safari WASM) | Hybrid / Option B (kleiner Cloud-Vision-Call) |
| :--- | :--- | :--- |
| **Grenzkosten bei 10.000 Scans/Monat** | **$0,00** (nur einmaliges Hosting/CDN für Modell-Download) | **≈ $1,00 (`gemini-2.5-flash-lite`) bis $5,00 (`gemini-2.5-flash`)** |
| **Latenz nach Warm Start** | Barcode: < 100 ms; leichtes Label/Classifier: ~0,3–2 s | Netzwerk + API: **~0,7–2,0 s** (ohne Download-Wartezeit von 30–100 MB!) |
| **Erstnutzung (Cold Start)** | **Schlecht** auf Mobilfunk (Download 30–100+ MB + WASM-Compile) | **Sofort einsatzbereit** (nur ~50–150 KB JPEG Upload) |
| **Gekrümmte, kleine, glänzende DE-Etiketten** | Schwach–Mittel (OCR-Rauschen, Spalten verrutschen leicht) | **Sehr stark** (liest Kontext + korrigiert k/g/mg-Einheiten direkt in JSON) |
| **Lose Lebensmittel / Gebäck / Portionsabschätzung** | Begrenzt auf feste Klassen oder grobes Zero-Shot-Matching; **keine echte Grammschätzung** | **Sehr stark** (Top-3 Kandidaten + realistische Portionsvorschläge in g/Stück/BE) |
| **Offline-Fähigkeit** | **100 % offline** (sobald gecached & PWA installiert) | Nicht offline nutzbar |
| **Datenschutz / Architektur** | **Bilder verlassen nie das Gerät**; kein API-Key/Proxy nötig | Foto geht an Cloud-Provider; **benötigt Proxy-Backend** (API-Key darf nicht im Client liegen!) + Einwilligung |

### 3.3 Klare Entscheidungsschwelle für `broteinheiten`
- **Rein lokal bleibt Pflichtspur für:** (1) Barcode-Scan + Open Food Facts, (2) Offline-Modus, (3) Datenschutz-Voreinstellung, (4) einfache/klare Etiketten und einfache Obst-/Standardobjekte.
- **Option B (Cloud-Vision) lohnt sich sofort ab dem Moment, wo:**
  - die lokale Konfidenz niedrig ist (z. B. gekrümmte/unscharfe Nährwerttabelle oder mehrdeutiges Foto),
  - der Nutzer ein loses/gemischtes Lebensmittel mit realistischer **Portionsschätzung** erfassen will,
  - oder der App-Prototyp auf einem älteren iPhone zu langsam / instabil läuft.
- **Wichtig:** Da **ca. 10.000 Scans/Monat nur ~$1–$5** kosten, liegt die eigentliche Hürde **nicht bei den API-Kosten**, sondern bei **Datenschutz-UX (Opt-in), Offline-Garantie und dem dünnen Serverless-Proxy** für den API-Key.

---

## 4. iPhone-Benchmark-Checkliste (direkt im Prototyp-UI erfassen)

Weil iOS Safari **keine** JS-Memory-APIs bereitstellt und Jetsam-Kills das JS-Logging überspringen, sollte der Prototyp ein kompaktes, einklappbares **Debug-/Benchmark-Panel** (mit „Copy JSON“-Button) direkt in der UI anbieten:

| Messwert | Warum wichtig? | Erfassung / iOS-Besonderheit |
| :--- | :--- | :--- |
| **Gerätekontext & Modus** | Vergleichbarkeit zwischen Tab, PWA und Desktop | `navigator.userAgent`, `maxTouchPoints`, `hardwareConcurrency`, `window.matchMedia('(display-mode: standalone)').matches`, `self.crossOriginIsolated` |
| **`deviceMemory` & Heap-APIs** | Zeigt sofort, welche APIs auf iOS fehlen | `navigator.deviceMemory ?? 'unsupported'`, `performance.memory?.usedJSHeapSize ?? 'unsupported'` |
| **Backend-Konfiguration** | Verifiziert echte Runtime-Flags statt Annahmen | Aktives EP (`wasm` / `webgpu`), `numThreads`, `simd`, `proxy`, WebGPU-Check (`Boolean(navigator.gpu)`) + ggf. `adapter.limits.maxBufferSize` & `maxStorageBufferBindingSize` |
| **Download-Dauer & Bytegröße** | Misst Mobilfunk-/CDN-Hürde beim Cold Start | `downloadMs`, `bytesTotal`, `cacheHit` (`true`/`false`), verwendeter Store (`opfs` / `cache-api` / `indexeddb`) |
| **Cold Start (Session Init)** | Spiegelt echte Wartezeit + Compile-Spitze wider | `sessionCreateMs` (von Buffer-Übergabe bis `InferenceSession.create()` fertig) |
| **Warm Start (Session Reuse / Reload)** | Prüft Nutzen des Offline-Caches | `warmLoadMs` (aus OPFS/Cache lesen + `create()`) getrennt von Cold Start speichern |
| **Inferenzzeit (Min / Median / P95 / Max)** | Erkennt Thermal Throttling & GC-Spikes | `performance.now()` rund um `session.run()` für Lauf 1 (Warmup) **und** Läufe 2–N getrennt loggen |
| **Bild-Vorverarbeitung** | Oft heimlicher Flaschenhals auf iPhone | `preprocessMs` (Resize, Canvas-Export, Tensor-Erstellung) + Eingabeauflösung (`W×H`) |
| **Storage-Belegung & Persistenz** | Erkennt drohende 7-Tage-Eviction / Quota-Fehler | `navigator.storage.estimate()` (`usage`, `quota`), `navigator.storage.persisted()` |
| **OOM- / Tab-Reload-Erkennung** *(Heartbeat-Trick!)* | Einzige clientseitige Erkennung für Jetsam-Kills! | Vor Start schwerer Operation (`download` / `compile` / `infer`) ein Flag `{ phase, model, ts, runId }` in `localStorage` setzen → nach Erfolg löschen → beim nächsten App-Start prüfen: **existiert noch ein offenes Flag? ⇒ Sehr wahrscheinlicher Jetsam-/Tab-Crash!** |
| **Ergebnis-Qualität (Label/Food)** | Verknüpft Tempo mit echtem Nutzen | Modus (`barcode` / `ocr` / `classifier` / `cloud`), Top-1-Konfidenz, Laufzeit bis zum ersten nutzbaren UI-Ergebnis |

### Minimal-Rezept für Crash-Erkennung auf iOS (ohne Backend)

```ts
const MARKER_KEY = 'broteinheiten_active_phase';

// Beim App-Start auslesen:
const crashedRun = localStorage.getItem(MARKER_KEY);
if (crashedRun) {
  console.warn('Vorheriger Lauf wurde vermutlich von Jetsam/Tab-Reload beendet:', JSON.parse(crashedRun));
  // Im Debug-UI als Badge anzeigen + in Crash-Historie sichern
}

// Vor kritischer Operation (Download, Session-Create, Inferenz):
async function runWithCrashMarker<T>(phase: string, model: string, fn: () => Promise<T>): Promise<T> {
  localStorage.setItem(MARKER_KEY, JSON.stringify({ phase, model, ts: Date.now() }));
  try {
    return await fn();
  } finally {
    localStorage.removeItem(MARKER_KEY);
  }
}
```

**Zusätzliche manuelle Prüfung auf echtem iPhone (mit Mac):**
- **Safari Web Inspector** (*Entwickler → [iPhone] → Timelines / Memory*) während 5–10 aufeinanderfolgenden Scans beobachten (steigt die Kurve linear? → Leak).
- Bei Tab-Reload auf dem iPhone: *Einstellungen → Datenschutz & Sicherheit → Analyse & Verbesserungen → Analysedaten* → nach `JetsamEvent-*.ips` suchen und `com.apple.WebKit.WebContent` prüfen.

---

## 5. Quellen & Referenzen

### WebKit & Safari (offizielle Blogs & Bugzilla)
- WebKit Blog – *Updates to Storage Policy* (iOS 17+, 60%-Quota, `navigator.storage.persist()`): <https://webkit.org/blog/14403/updates-to-storage-policy/>
- WebKit Blog – *WebKit Features in Safari 26.0* (WebGPU standardmäßig aktiv): <https://webkit.org/blog/16834/webkit-features-in-safari-26-0/>
- WebKit Blog – *Full Third-Party Cookie Blocking and More* (7-Tage-Cap script-writable Storage): <https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/>
- WebKit Bug 269937 – *MegaBug: WASM memory, SAB and Gigacage fragmentation*: <https://bugs.webkit.org/show_bug.cgi?id=269937>
- WebKit Bug 255103 – *REGRESSION (iOS 16.4): WASM Out Of Memory with `shared=true`*: <https://bugs.webkit.org/show_bug.cgi?id=255103>
- WebKit Bug 221530 – *Safari browser fails to set boundaries to Wasm application memory*: <https://bugs.webkit.org/show_bug.cgi?id=221530>
- WebKit Bug 222097 – *Reloading web page with Wasm causes Wasm to have less and less memory*: <https://bugs.webkit.org/show_bug.cgi?id=222097>
- WebKit Bug 291677 – *Memory Exceedance and Page Reload During WASM Compilation on iOS*: <https://bugs.webkit.org/show_bug.cgi?id=291677>
- WebKit Bug 304810 – *WebKit/Safari Speicher-/Compiler-Probleme im Zusammenhang mit ORT-Web JSEP*: <https://bugs.webkit.org/show_bug.cgi?id=304810>
- WebKit Bug 314551 – *Large WebAssembly files crash the browser tab on iOS Safari with multithreading*: <https://bugs.webkit.org/show_bug.cgi?id=314551>

### ONNX Runtime Web & Transformers.js (GitHub Issues)
- `microsoft/onnxruntime#22086` – iOS/Safari WASM-/Threading-Kompatibilität: <https://github.com/microsoft/onnxruntime/issues/22086>
- `microsoft/onnxruntime#26827` – *Severe CPU and memory issues in Safari/WebKit 26 with JSEP mode*: <https://github.com/microsoft/onnxruntime/issues/26827>
- `microsoft/onnxruntime#34237` – *WebGPU: `InferenceSession.release()` frees no GPU memory while another session is alive*: <https://github.com/microsoft/onnxruntime/issues/34237>
- `microsoft/onnxruntime#15796` – WebGPU Tracking Issue: <https://github.com/microsoft/onnxruntime/issues/15796>
- `huggingface/transformers.js#1827` – *iOS Safari: tab is killed at the end of the first download of a large `.onnx_data` file (`ActiveHard 2048 MB` / `SIGBUS`)*: <https://github.com/huggingface/transformers.js/issues/1827>

### Browser-APIs & Standards (CanIUse / MDN)
- `navigator.deviceMemory`: nicht unterstützt in Safari / iOS Safari (`undefined`)
- `performance.measureUserAgentSpecificMemory()` & `performance.memory`: nicht unterstützt in Safari / iOS Safari
- `Cross-Origin-Embedder-Policy: credentialless`: nicht unterstützt in Safari / iOS Safari (für `SharedArrayBuffer` zwingend `require-corp` + CORP/CORS auf allen Subressourcen erforderlich)
