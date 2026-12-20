# Recherche: Nährwert- & BE/KE-Datenbanken sowie Browser-SQLite-Architektur (`broteinheiten`)

> **Zielrahmen:** Unabhängige Client-Side Diabetes-PWA für den deutschsprachigen Raum (Desktop + iOS Safari / Home-Screen-PWA), bestehend aus Barcode-Scan, OCR, losem Food-Zero-Shot (MobileCLIP2-S0) und lokaler Volltextsuche mit Portions-/Stückgewichten (`Klein / Mittel / Groß`).  
> **Stand der Recherche:** 2025/2026 (insb. **BLS 4.0**, Release 17. Dezember 2025; Open Food Facts API v2/v3; Schweizer Nährwertdatenbank V7.1; SQLite WASM / `opfs-sahpool` in iOS Safari 17–26).  
> **Methodischer Hinweis:** Lizenzdetails, Umfänge, Paketgrößen und URLs stammen aus den verlinkten Primärquellen. Die DB-Dateigrößen in Abschnitt 2.2 sind **empirisch mit Python/`sqlite3` 3.50.4 (FTS5) gemessen** und zusätzlich um eine realistische Korrekturspanne für natürliche BLS-Namen ergänzt.

---

## Executive Summary & Klare Empfehlung

1. **Datenbasis (Gamechanger 2025/2026):** **BLS 4.0 (Bundeslebensmittelschlüssel, Max Rubner-Institut)** ist seit **Dezember 2025** erstmals **vollständig kostenfrei und lizenzfrei als Open Data (`CC BY 4.0`)** verfügbar (7.140 Lebensmittel, 138 Nährstoffe, inkl. verfügbarer Kohlenhydrate `CHO` und aktualisierter Ballaststoffe `FIBT`). Die früheren teuren BLS-3.02-Lizenzhürden sind damit komplett weggefallen.
2. **Optimaler Daten-Mix für `broteinheiten`:**
   - **Primärkern (generische DE-Lebensmittel):** **BLS 4.0 (`CC BY 4.0`)**
   - **Ergänzung & DACH-Abgleich:** **Schweizer Nährwertdatenbank V7.1 (BLV, frei inkl. kommerziell mit Quellenangabe)** + `menuCH`-Portionsdaten
   - **Stückgewichte / Haushaltsmaße (Seed-Mapping):** **USDA FoodData Central `food_portion` (`CC0`)** als Ausgangsbasis + manuelle Kuration für DE-Alltagsobjekte (*Apfel, Mandarine, Brötchen, Laugenbrezel, Praline, Stück Schokolade*) — **niemals** ungefiltert US-`Total Carbohydrate` übernehmen!
   - **Verpackte Barcode-Produkte (Live):** **Open Food Facts API v2/v3 (`ODbL`)** (optional später lokaler DE-Snapshot)
3. **Browser-Datenbank & Suche (iOS Safari PWA):**
   - **Empfehlung für v1 (1.000–15.000 Lebensmittel, read-only Katalog):** **Statisches JSON (gzip) + `MiniSearch` (~5,6 kB min+gzip)** für die Katalog-Volltextsuche + **IndexedDB** für Nutzerdaten (Favoriten, eigene Lebensmittel, Verlauf). Null WASM-Overhead, null `COOP/COEP`, null iOS-Safari-`opfs-sahpool`-Lock-Risiko, schnellster Cold-Start (< 50 ms Parse).
   - **Wann SQLite WASM sinnvoll wird:** Erst ab **> 30.000–100.000 Produkten** (z. B. lokaler Offline-Open-Food-Facts-DE-Dump) oder komplexen relationalen Abfragen/Rezept-Joins. Dann **`@sqlite.org/sqlite-wasm` mit `opfs-sahpool` VFS** (funktioniert in iOS Safari **ohne `COOP/COEP` und ohne `SharedArrayBuffer`**, aber mit Single-Tab-Lock und Lifecycle-Handling!).
   - **Achtung bei `sql.js`:** Der Standard-Build von `sql.js` enthält **kein FTS5** — wer `sql.js` mit Volltextsuche will, braucht einen Custom-/Fork-Build (`sql.js-fts5`).
4. **Regionale Zusatzpakete (`de-core`, `east-europe`, `turkish-oriental`, `asian`):** Schlankes Dual-Asset-Pack pro Region (kompaktes Daten-File + optionales binäres `Float16`-MobileCLIP2-Embedding-File, **~100–250 KB** pro 100–250 Spezialitäten), dynamisch nachladbar und lokal in Cache API/OPFS speicherbar — ohne separate App-Builds.

---

## 1. Nährwert- & Broteinheiten-Datenbanken für Deutschland

### 1.1 Großer Datenbank-Vergleich (Lizenz, Qualität, Stückgewichte, BE/KE)

| Datenbank / Quelle | Aktueller Stand & Umfang | Lizenz & Kosten (unabhängige Web-App) | DE-Alltagsqualität | Stückgewichte (`Klein / Mittel / Groß`) | Kohlenhydrate / BE / KE |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **BLS 4.0** (Max Rubner-Institut, [blsdb.de](https://blsdb.de/)) | **Version 4.0** (Release **17.12.2025**), **7.140 Lebensmittel & Gerichte**, **138 Nährstoffe** ([DOI](https://doi.org/10.25826/Data20251217-134202-0)) | **CC BY 4.0 — 0 €**, erstmals komplett lizenzfrei inkl. kommerzieller Nutzung (nur MRI-Quellenangabe). *(Alt: BLS 3.02 hatte ~14.800 Einträge, war lizenzpflichtig.)* | **Referenz-Goldstandard** für DE (inkl. Pflanzendrinks, Pseudogetreide, Gerichte, Zubereitungen) | Primär **pro 100 g** (7. Stelle = Verzehrsgewicht mit/ohne Küchenabfall); **keine vollständige `S/M/L`-Stückgewicht-Tabelle** frei out of the box | **Optimal:** `CHO` = **verfügbare KH** (ohne Ballaststoffe: Zucker + Stärke + Oligosaccharide + Polyole); `FIBT` nach AOAC modernisiert. `KE = CHO/10`, `BE = CHO/12` direkt ableitbar |
| **Open Food Facts** ([world.openfoodfacts.org](https://world.openfoodfacts.org/)) | Global **~4,8–4,97 Mio.** Produkte (DE: mehrere Hunderttausend); API v2/v3 + nächtliche CSV/Parquet/Mongo-Dumps ([/data](https://world.openfoodfacts.org/data)) | **ODbL** (Daten: **0 €**, Attribution + Share-Alike), Bilder **CC BY-SA** | **Sehr stark für Marken-/Supermarktware & EAN-Barcodes**; schwankende Crowdsourcing-Qualität (Duplikate, Tippfehler, z. T. fehlende Werte) | Häufig `serving_size` / `serving_quantity` (z. B. *„1 Riegel (30 g)“*), **selten** `Klein / Mittel / Groß` für lose Ware | `carbohydrates_100g`, `sugars_100g`, `fiber_100g`, `carbohydrates_serving`. **Prüfen:** Einzelne US-Importe folgen FDA-Konvention! |
| **Schweizer Nährwertdatenbank** (BLV, [naehrwertdaten.ch](https://naehrwertdaten.ch/)) | **V7.1** (4 Sprachen: DE/FR/IT/EN), **> 1.200 generische Lebensmittel** + einzelne Markenprodukte; Excel + API | **Kostenlos & kommerziell frei nutzbar**, Pflicht zur Quellenangabe (*BLV / Schweizer Nährwertdatenbank V7.1*) | **Sehr hoch**, besonders als Zweitquelle/Plausibilitätscheck (Achtung: CH-Begriffe wie *Peperoni, Rahm, Topfen, Brötli*) | Nährwert-DB pro 100 g/ml; **ergänzend `menuCH`-Portionsgrößen** als XLS/CSV auf [opendata.swiss](https://opendata.swiss/) | Makros inkl. Zucker, Nahrungsfasern (Ballaststoffe), Stärke; EU/CH-Konvention (**verfügbare KH**, Ballaststoffe separat) |
| **USDA FoodData Central** ([fdc.nal.usda.gov](https://fdc.nal.usda.gov/)) | **Foundation Foods** (aktiv gepflegt) & **SR Legacy** (historische Basis, nicht mehr aktualisiert) | **Public Domain / CC0 1.0** — **0 €**, uneingeschränkt (Quellenangabe erbeten) | Mittel (englischsprachig; US-Brote, Süßwaren & Fertiggerichte weichen von DE ab) | **Sehr stark:** strukturierte `food_portion`-Tabelle mit Haushaltsmaßen (*small / medium / large piece, slice, cup, tbsp*) inkl. Gramm-Gewicht | **Achtung US-Falle:** `Total Carbohydrate` **enthält** Ballaststoffe! Vor BE/KE-Berechnung zwingend `available = Total - Fiber` berechnen |
| **„Kalorien mundgerecht“ / DDG / VDBD** ([diabinfo.de](https://www.diabinfo.de/), [vdbd.de](https://www.vdbd.de/)) | Praxis-Standardwerk (Umschau Buchverlag) + kostenlose VDBD/diabinfo-KE-PDF-Tabellen | **Urheberrechtlich geschützt** (Buch/Verlagsdaten **nicht** frei für eigene App-Datenbank kopierbar; PDFs nur zum persönlichen Download) | **Praxis-Goldstandard** für deutsche Patientenschulung & typische Portionen | **Sehr gut** (*„mundgerechte“* Portionen, Scheiben, Stück, BE/KE direkt aufgedruckt) | Basiert fachlich oft auf **BLS + redaktioneller Portionsaufbereitung**; eigene App darf die **Konzepte/Umrechnung**, aber nicht die Verlagsdatenbank übernehmen |
| **Fddb** ([fddb.info](https://fddb.info/)) | Sehr große DE-Community-Datenbank (Marken, Supermärkte, Gastronomie) | **Proprietär** — Scraping / automatisierte API-Nutzung ohne Lizenzvertrag **untersagt** | **Exzellent** für DE-Marken & Alltag | Sehr gut (Nutzer-gepflegte Portionen) | Keine legale freie Nutzung für unabhängiges Projekt |
| **FatSecret Platform API** ([platform.fatsecret.com](https://platform.fatsecret.com/)) | Global (62+ Länder, 26 Sprachen) | **Basic (5k/Tag) & Premier Free (< $1 Mio.) nur US-Daten!** Für **Deutschland**: kostenpflichtige **Premier Edition** (Preis auf Anfrage) + strikte Attributionspflicht (*„Powered by FatSecret“*) | Sehr gut (im bezahlten DE-Tarif) | Gut (`serving_description`, `metric_serving_amount`) | Für unabhängige, kostenlose Offline-PWA **unattraktiv** (Laufzeitkosten, Online-Zwang, Attribution) |

> [!TIP]
> **BLS 3.02 vs. BLS 4.0:** Viele ältere Blogs, Apps und Software-Datenblätter nennen noch „~14.800 Einträge“ und „kostenpflichtige Lizenz“ — das bezieht sich auf **BLS 3.02**. Seit dem **17. Dezember 2025** ist **BLS 4.0** (7.140 modernisierte, bereinigte Lebensmittel, 138 Nährstoffe, 13 dokumentierte Herkunftsarten) über [blsdb.de](https://blsdb.de/) und [OpenAgrar](https://www.openagrar.de/) unter **CC BY 4.0** frei abrufbar.

### 1.2 Welche Daten nutzen bekannte deutsche Diabetes- & Ernährungs-Apps?

| App / System | Fokus | Öffentlich dokumentierte Datenbasis | Lizenzmodell / Transparenz |
| :--- | :--- | :--- | :--- |
| **mySugr** (Roche) | Diabetes-Tagebuch (Typ 1/2) | Eigene/integrierte Lebensmittel- & Favoritensuche, Fotos, manuelle KH-Eingabe; exakte DE-Datenquellen nicht im Detail offengelegt | Proprietär |
| **SiDiary** (SINOVO) | Diabetes-Management (PC/Web/App) | Historisch u. a. auf **USDA National Nutrient Database** aufgebaut, ergänzt durch Ländertabellen & eigene Nutzereinträge | Proprietär (geschlossenes DB-Format) |
| **Esysta** (Emperra) | Telemedizin / Smart-Insulin-Pen (MDR) | Fokus auf Blutzucker-/Insulin-Dokumentation; KH primär über Nutzereingabe / Schnittstellen, keine große eigene Food-DB im Vordergrund | Proprietär (Medizinprodukt) |
| **SNAQ** (SNAQ AG, CH) | KI-Foto-KH-Schätzung für Diabetes | Proprietäre, in Studien als nicht offengelegt beschriebene Nährwert- & Volumen-/Dichtedatenbank | Proprietär |
| **Yazio** | Kalorien- & Ernährungstracking | Proprietäre Misch-Datenbank: Herstellerdaten, generische Basisdaten, kuratiertes Crowdsourcing | Proprietär |
| **Fddb** | DE-Kalorientabelle & Tagebuch | Proprietäre Food-Database-GmbH-Daten (Hersteller, Community-Scans, KI-Scan, Moderation) | Proprietär |

**Fazit:** Kein etablierter Anbieter nutzt eine einzelne „Zauber-Datenbank“ — alle mischen **amtliche Referenztabellen** (wie BLS, BLV oder USDA) mit **Markendaten/Crowdsourcing** und **eigenen Portions-/Haushaltsmaß-Tabellen**. Durch **BLS 4.0 (`CC BY 4.0`) + Open Food Facts (`ODbL`)** hat ein unabhängiges Web-Projekt 2026 erstmals eine professionelle, lizenzsaubere Ausgangsbasis zum Nulltarif.

### 1.3 Kritische Falle bei BE/KE-Berechnung: EU-LMIV / BLS vs. US-FDA / USDA

> [!CAUTION]
> **Ballaststoffe NICHT doppelt abziehen!** In Deutschland/EU (LMIV, VO (EU) Nr. 1169/2011), im **BLS 4.0** und in der **Schweizer Nährwertdatenbank (BLV)** sind die angegebenen Kohlenhydrate bereits **verfügbare (resorbierbare) Kohlenhydrate** — Ballaststoffe stehen separat und dürfen **nicht** subtrahiert werden!

| Konvention | Enthält `Kohlenhydrate` Ballaststoffe? | Formel für `carbs_avail_100g` | Quellen |
| :--- | :--- | :--- | :--- |
| **EU / DACH** (LMIV 1169/2011) | **Nein** (Ballaststoffe separat) | `CHO` direkt übernehmen (`carbs_100g`) | **BLS 4.0** (`CHO`), **BLV**, EU-Verpackungsetiketten, die meisten DE-Einträge in OFF |
| **USA** (FDA *Nutrition Facts*) | **Ja** (`Total Carbohydrate` = Bruttowert) | `Total Carbohydrate - Dietary Fiber` *(Polyole separat prüfen)* | **USDA FDC**, US-Importprodukte auf OFF |

**BE vs. KE im Datenmodell:**
- Speichere in der DB **ausschließlich `carbs_avail_100g` (g)** (plus optional `sugar_100g`, `fiber_100g`, `polyols_100g`, `fat_100g`, `protein_100g`, `kcal_100g`).
- Berechne erst im UI/Logik-Layer dynamisch:
  - **KE (Kohlenhydrateinheit, empfohlen nach VDBD / diabinfo.de):** `portion_g * carbs_avail_100g / 100 / 10`
  - **BE (Broteinheit, traditionell in DE):** `portion_g * carbs_avail_100g / 100 / 12`
- **UX-Schutz:** Ein Umschalter `KE (10 g)` / `BE (12 g)` / `g KH` sollte beim Wechsel explizit darauf hinweisen, dass der persönliche Insulin-Faktor (IE/KE vs. IE/BE) nicht identisch ist.

**Strategie für Stückgewichte (`Klein / Mittel / Groß`):**
Da weder BLS 4.0 noch BLV eine vollständige `S/M/L`-Datenbank für lose Alltagsobjekte mitliefern, empfiehlt sich ein zweistufiger Aufbau in der Build-Pipeline:
1. **Top 300–500 Alltags-Items** (Obst, Brötchen, Gebäck, Süßwaren, Snacks, Fast Food): **kuratierte Stückgewichte** (`klein`, `mittel`, `groß`, `1 Stück`, `1 Scheibe`, `1 Riegel`) — orientiert an realen Supermarktgewichten, `menuCH`-Richtwerten und **USDA `food_portion`** (nur die Gramm-Gewichte, *nicht* die US-KH-Werte!).
2. **Restliche ~6.600 BLS-Einträge:** Standard-Fallback auf `100 g` + generische Haushaltsmaße pro Kategorie (z. B. Getränke `200 ml / 250 ml / 330 ml`, Saucen/Aufstriche `1 TL (10 g) / 1 EL (20 g)`, Brot `1 Scheibe (45 g)`).

---

## 2. Interne Datenbank im Browser (iOS Safari PWA)

### 2.1 Vergleich: `sql.js` vs. `@sqlite.org/sqlite-wasm` vs. JSON + `MiniSearch` (+ IndexedDB)

| Kriterium | **`sql.js`** (Standard-WASM) | **`@sqlite.org/sqlite-wasm`** (`opfs-sahpool`) | **Statisches JSON + `MiniSearch`** (+ IndexedDB) |
| :--- | :--- | :--- | :--- |
| **JS + WASM Download (min+gzip)** | JS ~19 kB + `sql-wasm.wasm` ~370–400 kB → **~420 kB** | JS ~61–64 kB + `sqlite3.wasm` ~500–600 kB → **~560–660 kB** | **`MiniSearch`: ~5,6 kB** (kein WASM!) |
| **COOP / COEP / `SharedArrayBuffer`** | **Nicht nötig** | **`opfs-sahpool`: Nicht nötig!** *(Nur Standard-`opfs`-VFS braucht COOP/COEP — `COEP: credentialless` fehlt in Safari/iOS weiterhin!)* | **Nicht nötig** |
| **Persistenz** | **Nur In-Memory!** Änderungen müssen als kompletter `Uint8Array`-Export in IndexedDB/OPFS geschrieben werden | **Nativ persistent in OPFS** (`FileSystemSyncAccessHandle`-Pool, nur im Web Worker) | Katalog in **Cache API** (unveränderlich/versioniert); Nutzerdaten (Favoriten, eigene Items, Verlauf) in **IndexedDB** |
| **FTS5-Volltextsuche** | **Standard-Build: NEIN!** Erfordert Custom-Build (z. B. `sql.js-fts5` / eigenes Emscripten-Compile mit `-DSQLITE_ENABLE_FTS5`) | **JA**, out of the box inkl. `unicode61 remove_diacritics 2` & BM25-Ranking | **Ja (JS-FTS):** Prefix-, Fuzzy-Suche (Tippfehler!), Field-Boosting (`name > synonyms > category`) |
| **Multi-Tab-Sicherheit (iOS Safari)** | **Unkritisch** (jeder Tab hat seine Read-only In-Memory-Kopie) | **Kritisch:** `opfs-sahpool` hält einen **exklusiven Lock**! Zweiter Tab/Worker schlägt fehl (`SQLITE_BUSY`). Bei aggressivem **iOS-Tab-Freezing** werden Web Locks / SyncHandles teils verzögert freigegeben → Risiko von Hängern nach Backgrounding | **Unkritisch** (Cache API + IndexedDB sind nativ Multi-Tab-sicher) |
| **Dateisystem-Transparenz / `ATTACH`** | `ATTACH` nur auf In-Memory-/geladenen Buffern mit Mehraufwand | `ATTACH` im selben Pool via URI `file:/databases/pack.db?vfs=opfs-sahpool` möglich (gleiche Single-Connection-Lock-Regeln, Rollback-Journal statt WAL!) | Packs werden einfach per `miniSearch.addAll(packFoods)` dazugemischt |
| **RAM- & Cold-Start-Profil (10k Items)** | ~0,4 MB WASM + DB-Buffer im WASM-Heap (kompakt) | ~0,6 MB WASM + kleiner Page-Cache (sehr sparsam bei sehr großen DBs > 50 MB) | JSON-Parse + Indexaufbau für 7–15k Items typ. **< 50–120 ms**, ~5–15 MB JS-Heap (bei 100k+ Items zunehmend träge) |
| **Empfohlener Einsatzzweck** | Read-only Spezial-DB mit SQL-Bedarf ohne OPFS-Lock-Risiko | Große lokale Offline-DB (**> 30k–100k+ Items**, z. B. OFF-DE-Dump) oder komplexe Offline-Analysen/Rezept-Joins | **Ideal für v1 von `broteinheiten` (1.000–15.000 Items)** |

> [!WARNING]
> **Konkrete iOS-Safari-Fallstricke bei `opfs-sahpool` (Stand iOS 17–26):**
> 1. **`FileSystemSyncAccessHandle` läuft ausschließlich im Web Worker** (nicht im Main Thread).
> 2. **Exklusiver Lock + Tab Suspension:** Friert iOS Safari eine PWA oder einen Hintergrund-Tab ein, feuert `visibilitychange` teils unzuverlässig — der Lock bleibt kurzzeitig belegt, was beim Re-Open `SQLITE_BUSY` / I/O-Fehler auslösen kann.
> 3. **Keine WAL-Semantik & opake Dateinamen:** `opfs-sahpool` nutzt Rollback-Journaling (`DELETE`), erfordert **absolute Pfade** (`/databases/...`) und verwaltet Dateien intern in einem Pool statt 1:1 sichtbar im OPFS.
> 4. **Größere DB-Expansionen** (Bulk-Inserts) können auf Safari/WebKit kurzzeitige UI/Worker-Hänger verursachen. Daher vorab gebaute `.sqlite`-Files einlesen statt 10.000+ Zeilen im Browser zu inserten!
> 5. **Speicher-Eviction:** Frühzeitig `navigator.storage.persist()` anfragen und Nutzer zur Home-Screen-Installation (PWA) führen (siehe [research-ios-infra.md](file:///Users/tobi/.t3/projects/broteinheiten/docs/research-ios-infra.md)).

### 2.2 Empirische Größenmessung: Basis-Nährwert-DB (1.000 bis 15.000 Lebensmittel)

Gemessen mit Python 3 / `sqlite3` **3.50.4**, Schema: `foods` (16 Spalten inkl. BLS-Code, Quelle, Pack-ID, Name, Synonyme, Kategorie, Makros, Polyole, Default-Portion) + `portions` (3 Einträge `S/M/L` pro Food + Index) + **`foods_fts` (`fts5`, `unicode61 remove_diacritics 2`)** nach `VACUUM`:

| Umfang | SQLite + Portionen + FTS5 (**roh**) | SQLite + FTS5 (**gzip -9**, gemessen)* | SQLite + FTS5 (**realistische Praxis-Schätzung**)** | Kompaktes JSON (**roh**) | Kompaktes JSON (**gzip -9**, gemessen)* |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **1.000 Foods** (+ 3.000 Portionen) | **0,38 MB** | **0,11 MB** | ~0,15–0,25 MB | 0,17 MB | **0,03 MB** |
| **7.140 Foods** *(≈ voller **BLS 4.0**!)* | **2,37 MB** | **0,63 MB** | **~0,9–1,5 MB** | 1,23 MB | **0,23 MB** |
| **15.000 Foods** *(BLS 4.0 + BLV + Packs + OFF-Top)* | **4,94 MB** | **1,31 MB** | **~1,9–3,0 MB** | 2,58 MB | **0,48 MB** |

*\*Synthetisches Benchmark-Vokabular mit realistischer Feldstruktur (komprimiert durch sich wiederholende Token ca. 3,8×).*  
*\*\*Konservative Korrektur (×1,5–2,3) für längere, vielfältige deutsche BLS-Namen, Rezeptbeschreibungen und mehrsprachige Synonyme (z. B. kyrillisch/türkisch/asiatisch in Zusatzpaketen).*

**Einordnung ins `broteinheiten`-Budget (100–150 MB):**
- Selbst der **komplette BLS 4.0 (7.140 Lebensmittel) inkl. Portionen und FTS5-Index** wiegt übertragen nur **~0,9–1,5 MB gzip** (als kompaktes JSON sogar nur **~0,3–0,6 MB gzip**!) — das ist **weniger als 1–2 % des Budgets**.
- Für die **MobileCLIP2-S0 Embeddings** kommen bei **512 Dimensionen** nur hinzu:
  - `Float32`: `512 × 4 Byte = 2 KB` pro Lebensmittel → **500 Items = 1,0 MB roh**
  - `Float16` (empfohlen für Packs!): `512 × 2 Byte = 1 KB` pro Lebensmittel → **500 Items = 0,5 MB roh** (~0,35 MB gzip!)

### 2.3 Architektur-Vorschlag: Modulare regionale Zusatzpakete (`de-core` + Packs)

Die Codebasis besitzt bereits einen ersten regionalen Ansatz (`src/data/foods.ts` + `src/data/packs/eastEurope.ts` + `scripts/build-embeddings.mjs`). Dieses Prinzip lässt sich sauber auf **optionale, nachladbare Dual-Asset-Pakete** skalieren — ohne eigene App pro Zielgruppe:

```mermaid
flowchart LR
    subgraph Build["Build-Pipeline (Node/Python, offline)"]
        BLS["BLS 4.0 (CC BY 4.0)"] --> B1["de-core Pack"]
        BLV["BLV V7.1 + menuCH"] --> B1
        USDA["USDA food_portion (CC0)"] --> B1
        PACKS["Kuratierte Pack-Listen (east-europe, turkish-oriental, asian)"] --> B2["Optionale Packs"]
        B1 --> CLIP["MobileCLIP2-S0 Text-Encoder (Build-Time!)"]
        B2 --> CLIP
        CLIP --> OUT["manifest.json + je Pack: data.{json|sqlite} + embeddings.f16.bin"]
    end

    subgraph Browser["Client PWA (iOS Safari, 1 Vision-Worker)"]
        CORE["de-core (Standard, gecacht)"] --> IDX["Suche: MiniSearch (v1) / SQLite ATTACH (v2)"]
        OPT["Nachgeladene Packs (Cache API / OPFS)"] --> IDX
        CORE_E["de-core embeddings.f16.bin"] --> VEC["Normierte Float32-Matrix im Worker"]
        OPT_E["Pack embeddings.f16.bin"] --> VEC
        IMG["Kamerabild -> MobileCLIP2 Vision"] --> VEC
        VEC --> TOP3["Top-3 Food-Treffer (< 2 ms!)"]
    end
```

#### Konkretes Dateiformat pro Pack (`public/packs/`)

```text
public/packs/
├── manifest.json                         # Registry aller verfügbaren Packs
├── de-core/
│   ├── foods.v1.json                     # ~300–500 Top-Items mit Visual-Prompts + S/M/L (oder 7.140 BLS 4.0)
│   └── embeddings.v1.f16.bin             # N × 512 Float16 (L2-normiert) + embedding-ids.json
├── east-europe/                          # z. B. Pelmeni, Wareniki, Syrniki, Gretschka, Kwas, Halva …
│   ├── foods.v1.json                     # ~100–250 Einträge inkl. RU/PL/UK- & Transliterations-Synonymen
│   └── embeddings.v1.f16.bin             # ~100–250 KB roh!
├── turkish-oriental/                     # z. B. Börek, Simit, Baklava, Bulgur, Lahmacun, Ayran, Menemen …
│   ├── foods.v1.json
│   └── embeddings.v1.f16.bin
└── asian/                                # z. B. Baozi, Gyoza, Onigiri, Ramen, Pho, Mochi, Sommerrollen …
    ├── foods.v1.json
    └── embeddings.v1.f16.bin
```

**Schema-Auszug für `manifest.json`:**

```json
{
  "schemaVersion": 1,
  "embeddingModel": "mobileclip2-s0-512-l2",
  "packs": [
    {
      "id": "east-europe",
      "label": "Osteuropa (Pelmeni, Wareniki, Syrniki …)",
      "version": "1.0.0",
      "defaultEnabled": false,
      "foodCount": 120,
      "embeddingCount": 60,
      "dataUrl": "/packs/east-europe/foods.v1.json",
      "embeddingsUrl": "/packs/east-europe/embeddings.v1.f16.bin",
      "totalBytesGzip": 115000,
      "sources": ["bls4", "manual-curated"],
      "sha256": "..."
    }
  ]
}
```

**Wichtige Design-Regeln:**
1. **Globale, eindeutige IDs mit Pack-Präfix** (`bls:B102000`, `ee:pelmeni_beef`, `tr:simit`, `as:onigiri_salmon`) — verhindert ID-Kollisionen beim Aktivieren/Deaktivieren von Packs oder beim späteren `ATTACH` in SQLite.
2. **Transliteration & Mehrsprach-Synonyme im Suchindex:** z. B. `Pelmeni / Пельмени / Pierogi`, `Börek / Borek / Sigara Böreği`, `Syrniki / сырники / Quarkpuffer` — `MiniSearch` und SQLite FTS5 (`unicode61 remove_diacritics 2`) finden sofort auch ohne Umlaute/Sonderzeichen.
3. **Embedding-Versionierung koppeln:** Im Manifest immer `embeddingModel` prüfen — wechselt man irgendwann auf ein neues Vision-Modell (z. B. SigLIP 2), werden alle Pack-Embeddings über dasselbe Build-Skript deterministisch neu generiert.
4. **Vision-Worker dynamisch erweitern:** Bei Pack-Aktivierung werden die neuen `Float16`-Vektoren nach `Float32` dekodiert und einfach an die In-Memory-Matrix angehängt (und bei Deaktivierung gefiltert). Selbst bei 1.500 aktiven Foto-Klassen braucht ein Kosinus-Vergleich in JavaScript **< 2 ms**.
5. **Reibungsloser Upgrade-Pfad v1 → v2:**
   - **v1:** `foods.<pack>.json` → geladen aus Cache API → indiziert in `MiniSearch`. Eigene/gespeicherte Favoriten liegen in `IndexedDB`.
   - **v2 (optional, erst bei > 30k–100k Produkten):** Build-Skript exportiert *dieselben* Quelldaten als `de-core.sqlite` + `<pack>.sqlite`, geöffnet über `@sqlite.org/sqlite-wasm` (`opfs-sahpool`) + `ATTACH DATABASE 'file:/databases/east-europe.sqlite?vfs=opfs-sahpool' AS east_europe;`. Die Pack-Manifest-Struktur und das `embeddings.f16.bin`-Format bleiben **100 % unverändert**.

---

## 3. Konkrete Roadmap für die Umsetzung

| Schritt | Maßnahme | Aufwand | Nutzen |
| :---: | :--- | :---: | :--- |
| **1** | **BLS 4.0** von [blsdb.de](https://blsdb.de/) laden, Lizenz-Attribution (`CC BY 4.0`, MRI) in den App-Einstellungen/Impressum verankern | Klein | Lizenzsichere, aktuelle deutsche Referenzdatenbank (0 €) |
| **2** | Build-Skript erweitern: BLS-4.0-Export → kompaktes `de-core`-JSON (`carbs_avail_100g` direkt aus `CHO`, *ohne* Ballaststoffe abzuziehen!) + bestehende kuratierte `S/M/L`-Stückgewichte mergen | Mittel | ~7.140 Suchtreffer + präzise Stückgewichte für Alltagsobjekte |
| **3** | `MiniSearch` (~5,6 kB) für Katalogsuche mit Diakritika-Normalisierung & Synonym-Boost + `IndexedDB` für Favoriten/Verlauf | Klein | Sofortige Offline-Suche (< 50 ms) ohne WASM-/Safari-Lock-Risiken |
| **4** | `scripts/build-embeddings.mjs` auf Pack-Ausgabe umstellen (`public/packs/<id>/` + `manifest.json` + `Float16`-Vektoren) | Klein | Nachladbare Regionen (`east-europe`, `turkish-oriental`, `asian`) im UI ein-/ausschaltbar |
| **5** | Optional (v2): Erst falls ein lokaler Offline-**Open-Food-Facts-DE**-Snapshot (> 30k–100k EANs) gewünscht wird, auf `@sqlite.org/sqlite-wasm` (`opfs-sahpool`, ohne COOP/COEP) mit Retry-Logik für iOS-Tab-Locks migrieren | Groß | Skalierung auf Hunderttausende Barcode-Produkte komplett offline |

---

## 4. Quellen & Referenzen

- **Bundeslebensmittelschlüssel (BLS) 4.0:**
  - Offizielles Portal & Download: [https://blsdb.de/](https://blsdb.de/)
  - OpenAgrar-Eintrag & DOI (`CC BY 4.0`, 17.12.2025): [https://doi.org/10.25826/Data20251217-134202-0](https://doi.org/10.25826/Data20251217-134202-0) / [https://www.openagrar.de/](https://www.openagrar.de/)
  - MRI / BMLEH Pressemitteilungen zur Open-Data-Freigabe & Ballaststoff-Methodik (`FIBT` nach AOAC)
- **Schweizer Nährwertdatenbank (BLV) & `menuCH`:**
  - Portal & Excel/API-Download (V7.1, Quellenangabe): [https://naehrwertdaten.ch/](https://naehrwertdaten.ch/)
  - Portions-/Verzehrsdaten (`menuCH`): [https://opendata.swiss/](https://opendata.swiss/)
- **Open Food Facts (`ODbL`):**
  - Hauptseite & Produktanzahl: [https://world.openfoodfacts.org/](https://world.openfoodfacts.org/)
  - Bulk-Dumps (CSV / Parquet / MongoDB): [https://world.openfoodfacts.org/data](https://world.openfoodfacts.org/data)
  - API-Dokumentation (v2/v3): [https://openfoodfacts.github.io/openfoodfacts-server/api/](https://openfoodfacts.github.io/openfoodfacts-server/api/)
- **USDA FoodData Central (`CC0` / Public Domain):**
  - Portal, Foundation Foods, SR Legacy & `food_portion`: [https://fdc.nal.usda.gov/](https://fdc.nal.usda.gov/)
- **Diabetes-Standards & BE/KE in Deutschland:**
  - diabinfo.de (KE-Tabelle / Berechnung): [https://www.diabinfo.de/](https://www.diabinfo.de/)
  - VDBD (Verband der Diabetes-Beratungs- und Schulungsberufe): [https://www.vdbd.de/](https://www.vdbd.de/)
  - EU-LMIV Verordnung (EU) Nr. 1169/2011 (verfügbare Kohlenhydrate vs. US-FDA *Total Carbohydrate*)
- **FatSecret Platform API:**
  - Tarife, Länderbeschränkung (US-only im Free Tier) & Attribution: [https://platform.fatsecret.com/](https://platform.fatsecret.com/)
- **SQLite WASM, `opfs-sahpool`, `sql.js` & `MiniSearch`:**
  - Offizielle SQLite-WASM-Dokumentation (OPFS & `opfs-sahpool`): [https://sqlite.org/wasm/doc/trunk/persistence.md](https://sqlite.org/wasm/doc/trunk/persistence.md)
  - `@sqlite.org/sqlite-wasm` (npm): [https://www.npmjs.com/package/@sqlite.org/sqlite-wasm](https://www.npmjs.com/package/@sqlite.org/sqlite-wasm)
  - `sql.js` Repository (Hinweis: Standard-WASM ohne FTS5): [https://github.com/sql-js/sql.js](https://github.com/sql-js/sql.js)
  - `MiniSearch` Bundlephobia (~5,6 kB min+gzip): [https://bundlephobia.com/package/minisearch](https://bundlephobia.com/package/minisearch)
  - Projekt-Kontext iOS-Safari-Infrastruktur: [research-ios-infra.md](file:///Users/tobi/.t3/projects/broteinheiten/docs/research-ios-infra.md)
  - Projekt-Kontext MobileCLIP2-S0 & Barcode/OCR: [research-models.md](file:///Users/tobi/.t3/projects/broteinheiten/docs/research-models.md)
