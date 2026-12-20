# Offline-Testplan — Broteinheiten

**Ziel:** Belegen, was im Flugmodus wirklich geht — getrennt nach **Warm-Session** (App geladen, dann offline) und **Kaltstart** (App neu geöffnet, direkt offline). **Warmup (einmalig online):** App laden → 1× Foto-Vision (Modell in OPFS/Cache-API) → 1× Etikett-OCR → 1× BLS-Sheet öffnen → Labor-Cache ≠ „Keiner" prüfen. Stand: Code-Audit 20.12.2026. Bestehende E2E ([broteinheiten.spec.ts](./broteinheiten.spec.ts)) laufen nur online — Offline fehlt dort komplett.

---

## 1. Ehrlicher Offline-Ist-Zustand (Code-Audit)

### 1.1 Funktioniert heute offline — wenn gewärmt & gleiche Session

| Funktion | Offline? | Nachweis im Code | Grenze |
|---|---|---|---|
| Vision **MobileCLIP2-S0 FP32** (ONNX-Run, Softmax, Top-3) | **Ja, warm** | `fetchModelWithCache()` OPFS → Cache-API (`broteinheiten-models-v1`), 30-s-Timeout (`cache.ts`); raw RGB `[0,1]`, 256×256 Center-Crop (`vision.ts`) | Erster Download zwingend online von HuggingFace (`vision.worker.ts` MODEL_SPEC) |
| ORT-WASM + Embeddings | **Ja, warm** | `wasmPaths='/ort/'`, `simd=true`, `proxy=false`, iOS `numThreads=1` (`vision.worker.ts`); Embeddings `/models/food-embeddings.json` same-origin | Embeddings nur per `fetch`, kein OPFS/SW-Cache → Kaltstart hängt am HTTP-Cache |
| BE/KE-Rechner, Portionen Klein/Mittel/Groß, Varianten | **Ja, 100 %** | `BE=KH/12`, `KE=KH/10`, deterministisch (`be/calculator.ts`), keine Netz-Calls | — |
| Kuratierter Katalog (Foods/Drinks), Precheck, Live-Vision (72-%-Crop) | **Ja, warm** | Alles lokale JS/Canvas-Heuristik (`pipeline.ts`), keine % -Anzeige | Live-Pills brauchen geladene Vision-Session |
| BLS 4.0 + Fuzzy/Umlaut-Suche (`Kacki → Kaki`) | **Bedingt** | Lazy `fetch('/data/bls4-catalog.json')`, nur In-Memory-Cache (`bls.ts`) | Nach Reload offline ohne HTTP-Cache leer; Fehler = leeres Array, kein Offline-Hinweis |
| Barcode-**Erkennung** (ZXing EAN-8/13, UPC-A/E) | **Ja** | Self-hosted `/wasm/zxing_reader.wasm` (`barcode.ts`) | Nur Erkennung lokal — Produktlookup ist online |
| Nährwert-Parser DE/EN/RU, `isLiquid`, Warnungen | **Ja** | Deterministisch lokal (`nutritionParser.ts`): `100 ml/100 мл` → `isLiquid`; Zucker>KH-Warnung; KH>100 ignoriert + Warnung | Setzt gelungene OCR voraus (s. u.) |

### 1.2 Echte Offline-Lücken (P0 = Kaltstart kaputt)

| Prio | Lücke | Code-Stelle | Auswirkung im Flugmodus |
|---|---|---|---|
| **P0** | **Kein App-Shell-Service-Worker** — `sw.js` deregistriert sich nur, löscht `workbox-*`/`be-*`-Caches, navigiert neu; **keine** SW-Registrierung in `src/` | `static/sw.js`; `app.html` lädt nur Manifest | Kaltstart offline: HTML/JS/CSS + `/ort/*.wasm|mjs`, `/models/food-embeddings.json`, `/data/bls4-catalog.json`, `/wasm/zxing_reader.wasm` nur bei HTTP-Cache-Treffer. OPFS-Modell liegt nutzlos bereit |
| **P0** | **Tesseract lädt von CDNs**: `langPath=https://tessdata.projectnaptha.com/4.0.0_fast` (deu ≈854 KB, eng ≈1,98 MB, rus ≈1,55 MB, gzip); **kein** `workerPath`/`corePath` → Worker+Core-WASM per Default vom jsDelivr-CDN; kein persistentes `cachePath` gesetzt | `ocr.ts` (`createWorker`, tesseract.js ^7) | OCR kalt offline = Hänger/Fehler. Nur warm (gleiche Session / HTTP-Cache) lauffähig |
| **P0** | **Kein Warmup-/Ready-UI, kein `storage.persist()`** | Grep: kein „Warmup" in `src/`; Labor zeigt nur Modell-Cache | Nutzer merkt Offline-Unfähigkeit erst beim Scan. Safari kann OPFS nach ~7 Tagen Inaktivität ohne Persist/PWA-Nutzung evictieren |
| P1 | Embeddings & BLS-Katalog **nicht** im Modell-Cache (OPFS/Cache-API nur für ONNX) | `vision.worker.ts: loadEmbeddings()`; `bls.ts` | Reload-offline trotz warmem Vision-Modell = Vision/BLS tot |
| P1 | **Barcode-Lookup offline zäh, wenn `navigator.onLine=true` aber Netz tot**: Proxy-Timeout 3,5 s, danach OFF direkt 5 s → bis ~8,5 s Hänger vor OCR/Vision-Fallback. Bei echtem `onLine=false` dagegen sofort `source:'offline'` | `barcode.ts` (3,5 s / 5 s; Offline-Check vor+nach Proxy) | Flugmodus meist schnell — Flaky/Captive-Netz langsam. Kein Abbruch/Race gegen Offline-Event |
| P1 | Vision-Modell **nur** von `huggingface.co` (Repo `felixhrdyn/mobileclip2-s0-onnx`), kein Same-Origin-Fallback/Pin | `vision.worker.ts` MODEL_SPEC | Erster Start offline immer tot; Ladezeit/Latenz vom Drittanbieter abhängig |
| P2 | **Kein Offline-UI-Zustand**: „offline" existiert nur in `barcode.ts`; Labor ohne OCR/BLS-Readiness, ohne Vorbereitungs-Button | `src/lib/ui/` (ObservabilitySheet) | Kein Ampel-Status „Vision bereit / OCR nicht bereit" |
| P2 | iOS-PWA-Icon: `apple-touch-icon` zeigt auf `.svg` (iOS braucht PNG 180×180) | `app.html`, `manifest.webmanifest` (nur SVG) | Installierbarkeit auf iPhone schwächer — Kaltstart-Test trotzdem durchführen |

> **Faustregel heute:** Gleiche Session + Warmup + Flugmodus = Vision & BE & Suche laufen, OCR nur wenn Tesseract schon im HTTP-Cache. **App schließen → offline neu öffnen = nicht garantiert** (SW fehlt). Kaltstart-Fälle unten (OC-/V-Klassifikation) müssen als Ist-Fail dokumentiert werden, nicht wegrationalisiert.

---

## 2. Testmatrix: Etiketten & Inhaltsangaben (Offline-OCR)

**Gemeinsame Vorbedingung:** Warmup erledigt → Flugmodus/`context.setOffline(true)` → **ohne Reload** testen; Kaltstart separat (neue Session, direkt offline laden) und als `☒ erwartet FAIL (P0)` markieren. Zeitmessung: Tap auf „Etikett oder Barcode scannen" bis Sheet sichtbar. OCR-Soll warm < 5 s (Labor/Spans `pipeline.ocr`).

| ID | Fall / Fixture | Erwartet (Pass) | Fail-Kriterium |
|---|---|---|---|
| **OC-01** DE Standardtabelle, `100 g` | `label-de.png` (vorhanden): Kohlenhydrate **52 g/100 g**, davon Zucker, Ballaststoffe, kcal; Sheet „Nährwerte erkannt", KH editierbar vorbefüllt, BE = 52/12 → **4,3 BE** (100 g) | Falsche KH ohne Warnung; KH leer ohne Warnung; `%`-Zahl in UI |
| **OC-02** DE Getränke-Etikett, `100 ml` | Neu: `label-de-drink.png` (Cola-ähnlich, `100 ml`, KH 10,6 g). Erwartet: `isLiquid=true`, Warnung „…100 ml (Getränk/Flüssigkeit)", ml-Portionen, Einheiten `ml` statt `g` | Werte als g/100 g interpretiert; keine Liquid-Warnung |
| **OC-03a** Schräg (15–30° gedreht) | Neu: `label-de-skewed.png`. Erwartet: KH korrekt **oder** explizit leer + Warnung „nicht sicher erkannt". **Kein** plausibler Fantasiewert | Falscher KH-Wert (≠52) ohne Warnung übernommen |
| **OC-03b** Kontrastarm / Schatten | Neu: `label-de-lowcontrast.png`. Gleiches Kriterium wie OC-03a | wie OC-03a |
| **OC-03c** Gekrümmt (Dose/Flasche) | Neu: `label-curved.png`. Gleiches Kriterium wie OC-03a; zusätzlich: „Tabelle nicht eindeutig" darf erscheinen | Crash; falscher KH ohne Warnung |
| **OC-04** **Zutatenliste ohne Nährwerttabelle** | Neu: `ingredients-only.png/.jpg` (Zutaten mit „Zucker", „Mehl", **keine** Zahlen). Erwartet: **keine Fantasie-BE**, KH leer, Warnung „Kohlenhydrate pro 100 g konnten nicht sicher erkannt werden", manuelle Eingabe möglich, Zuckerwort ≠ KH | Irgendein KH/BE vorbefüllt; Zucker aus Zutatenliste als KH übernommen |
| **OC-05** Zucker > KH (Plausibilität) | Neu: `label-sugar-gt-carbs.png` (KH 12 g, Zucker 30 g). Erwartet: Warnung „Zuckerwert höher als Kohlenhydrate – bitte kurz prüfen", BE trotzdem aus KH (12 g → 1,0 BE/100 g), beide Werte editierbar | Keine Warnung; BE aus Zucker gerechnet |
| **OC-06** Kyrillisch | `label-ru.png` (vorhanden) mit `ocrRussian=an`: `Углеводы`, `сахара`, `на 100 г`, `ккал` erkannt; ohne RU-Toggle klarer Misserfolg (nur deu+eng geladen) | RU-Werte ohne Toggle „zufällig" aus Vision/BLS; Cyrillic-Zahlen falsch ohne Warnung |
| **OC-07** Barcode im Flugmodus | Neu: `barcode-ean.jpg` (EAN-13 scharf). Erwartet: Erkennung lokal, Lookup sofort `source:'offline'` („Keine Internetverbindung für Open Food Facts"), **Fallback auf OCR/Vision < 2 s** (Ziel), kein 10-s-Hänger. Ist-Risiko s. P1 (bis 8,5 s bei `onLine=true` + totem Netz) | > 2 s bis Sheet (Ist dokumentieren); Sheet nie; Crash |
| **OC-08** Kaltstart Etikett | Kalt (Session neu, offline laden, `label-de.png`): **Heute erwartet FAIL** (SW/Tesseract-CDN). Nach Fix: wie OC-01 | — (Ist-Fail bis P0 behoben) |

**Parser-Eckwerte zum Nachrechnen:** OC-02: 10,6 g/100 ml × 330 ml = 35,0 g → 2,9 BE. OC-05: s. o. OCR-Fehlertoleranz (`O→0`, `l/I→1`, `q→g`, Komma→Punkt) nur in Zahlenkontext.

---

## 3. Testmatrix: Fotos von Lebensmitteln & „Zeug" (Offline-Vision)

**Gemeinsame Vorbedingung:** Warmup (Modell `fromCache=true`), Flugmodus, gleiche Session. **Akzeptanz für alle V-Fälle:** kein Crash/`pageerror`, Sheet per `Abbrechen`/`Escape` schließbar, **0 % -Zahlen**, **Latenz warm: `inferenceMs` < 300 ms** (Labor-Spans/benchmark; 2. Run desselben Fotos), **deterministische BE**: gleiches Foto + gleiche Portion = identischer BE-Wert (Formel `g × KH/100 ÷ 12`, 1 Dezimalstelle). Vision→OCR-Wechsel kalt teurer (Modelle nie gleichzeitig im RAM) — Latenz getrennt notieren.

| ID | Fall / Fixture | Erwartet (Pass) | Fail-Kriterium |
|---|---|---|---|
| **V-01** Apfel lose | `apple.jpg` (vorhanden): Top-3 enthält **Apfel** (Top-1 Ziel), Mittel 150 g × 11,4 g = 17,1 g → **1,4 BE** | Apfel nicht in Top-3; BE ≠ 1,4; `inferenceMs ≥ 300` warm |
| **V-02** Banane lose | `banana.jpg` (vorhanden): Top-3 enthält **Banane**, BE deterministisch bei Wiederholung | wie V-01 |
| **V-03** Brezel lose | `pretzel.jpg` (vorhanden): Top-3 enthält **Brezel** (BLS-ID `brezel`); Salzgebäck nicht mit Süßem verwechselt | Brezel ∉ Top-3 |
| **V-04** Praline lose | `chocolate.jpg` (vorhanden) bzw. neu `praline.jpg`: Top-3 enthält **Praline**; Rückfrage Füllung (Marzipan 50 g/13 g → 0,5 BE) bleibt erreichbar | Crash beim Variantenwechsel; BE springt zwischen Runs |
| **V-05** Kaki lose | Neu: `kaki.jpg`: Top-3 enthält **Kaki / Sharon** | Kaki ∉ Top-3 |
| **V-06** Zitrone lose | Neu: `lemon.jpg`: Top-3 enthält **Zitrone**; saure Frucht nicht als Orange fehlklassiert in Top-1 (Top-3 genügt) | Zitrone ∉ Top-3 |
| **V-07** Objekt **in der Hand**, unruhiger Hintergrund | Neu: `apple-hand-clutter.jpg` (Hand + Handy/Alltag im Hintergrund). Erwartet: 72-%-Center-Crop (Live) bzw. Center-Crop (Foto) → Top-3 enthält Zielobjekt; Latenz wie oben | Hand/Tisch schlägt Objekt in Top-3; Absturz bei Live-Pills |
| **V-08** Nicht-Essen „Zeug": Tasse | Neu: `cup.jpg`. Erwartet: **kein Crash**, Vorschläge nur zur manuellen Auswahl, **kein auto-bestätigter BE**, `Abbrechen` funktioniert; Anchor (`foodSimilarity` < `labelSimilarity`) im Labor sichtbar | BE ohne Nutzer-Tap bestätigt; App hängt; `%`-Anzeige |
| **V-09** Nicht-Essen: Hand / Tisch leer | Neu: `hand-empty.jpg`, `table.jpg`. Wie V-08; Live-Pills dürfen falsch sein, müssen aber verschwinden/ersetzbar sein | Freeze der Live-Erkennung; Scatter-Crash |
| **V-10** Verpackte Tüte (Produktfoto ohne Tabelle) | Neu: `packaged-bag.jpg` (Chips o. ä., keine lesbare Tabelle). Erwartet: Vision-Kandidaten **oder** OCR-Warnung wie OC-04 — nie stillschweigende BE aus der Tüte | Fantasie-BE ohne Auswahl; Barcode-Timeout-Hänger (s. OC-07) |
| **V-11** Kaltstart Vision | Kalt offline öffnen → `apple.jpg`: **Heute erwartet FAIL** (Shell/Embeddings). Nach Fix: wie V-01 | — (Ist-Fail bis P0 behoben) |

**Hinweis V-08–V-10:** Der Worker liefert immer sortierte Kandidaten (Softmax über alle Foods) — „kein Vorschlag" ist heute **nicht** das Kriterium. Geprüft wird: kein Auto-BE, Abbruch möglich, Latenz stabil. Schwelle/Gate für „kein Essen erkannt" ist offene Produktlücke, im Testbericht vermerken.

---

## 4. Flugmodus-Checkliste (echtes Gerät) + Top-3

Vorab iPhone: Flugmodus **an**, WLAN aus (nicht nur WLAN-Knopf), App vom Home-Screen starten. Android: Flugmodus an, Chrome-PWA vom Launcher starten. Labor (`TopOverlay → Labor öffnen`) für Cache-Spans/Latenzen offen halten.

| # | Schritt | iPhone (Safari-PWA) | Android (Chrome-PWA) | Ergebnis |
|---|---|---|---|---|
| F-01 | Online-Warmup: App laden, Vision-Foto, OCR-Etikett, BLS-Sheet öffnen; Labor: Cache = OPFS/Cache-API, Modell > 0 Bytes | ☐ | ☐ | ☐ Pass ☐ Fail |
| F-02 | Flugmodus an → **ohne** App-Neustart: `apple.jpg`-Foto (V-01) + `label-de.png` (OC-01) | ☐ | ☐ | ☐ Pass ☐ Fail |
| F-03 | Flugmodus: Barcode-Foto (OC-07) — Zeit bis Sheet stoppen (< 2 s Ziel) | ☐ | ☐ | ☐ Pass ☐ Fail ___ s |
| F-04 | Flugmodus: BLS-Suche „Kacki" (→ Kaki) + „Pumpernickel"; Drinks ml/Zero | ☐ | ☐ | ☐ Pass ☐ Fail |
| F-05 | Flugmodus: **App schließen → erneut öffnen** → Vision + OCR + BLS (**Kaltstart**, heute P0-Fail erwartet) | ☐ | ☐ | ☐ Pass ☐ Fail (Ist) |
| F-06 | Kamera-Live: Pills ohne %, `vision.live`-Span < 300 ms warm; `Escape` schließt Sheets | ☐ | ☐ | ☐ Pass ☐ Fail |
| F-07 | 2 h / nächster Tag wiederkehren: Cache noch da? (Safari-Eviction-Check) | ☐ | ☐ | ☐ Pass ☐ Fail |

**Playwright-Offline (Ergänzung zu e2e):** `await context.setOffline(true)` **nach** Warmup = Warm-Session-Test (OC/V grün möglich). Reload/New-Context offline = Kaltstart (OC-08/V-11, heute rot). Beide Varianten getrennt ausweisen — nie mischen.

### Top-3-Empfehlungen für echte 100-%-Offline-Fähigkeit

| # | Maßnahme | Behebt | Konkret |
|---|---|---|---|
| **1** | **Echten App-Shell-SW** statt Self-Unregister | P0 Kaltstart | Versionierten SW registrieren (`+layout.svelte`), precachen: HTML/JS/CSS, Icons, `/ort/*`, `/wasm/zxing_reader.wasm`, `/models/food-embeddings.json`, `/data/bls4-catalog.json`; Laufzeit-Cache für `_app/*`. `static/sw.js` ersetzen, nicht löschen ohne Ersatz |
| **2** | **Tesseract & Vision-Modell self-hosten** | P0 OCR, P1 Vision-First-Load | `workerPath`/`corePath`/`langPath` lokal (z. B. `/tesseract/…`), `tessdata_fast` deu+eng (+ rus optional) mitliefern + per SW/OPFS persistent cachen. ONNX optional same-origin unter `/models/` als Prefetch-Quelle, OPFS bleibt Primärcache |
| **3** | **Warmup-/Ready-UX + Persistenz + Barcode-Fast-Fail** | P0/P1/P2 | Button „Offline vorbereiten" (lädt Vision-Modell, OCR-Langs, BLS, Embeddings; Fortschritt + Fehler); `navigator.storage.persist()`; Labor-Ampel Vision/OCR/BLS; Barcode: `offline`-Event + Race (`Abort < 1 s`) statt seriell 3,5 s + 5 s. Icon als PNG 180×180 für iOS ergänzen |

**Abnahme erst, wenn:** F-01–F-06 auf beiden Plattformen grün, OC-01–OC-07 & V-01–V-10 grün, Kaltstart (F-05/OC-08/V-11) grün. Bis dahin gilt: **offline = warm & gleiche Session — nicht „App im Flugmodus öffnen"**.
