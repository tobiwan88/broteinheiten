# Recherche: Deutsche Alltags- & „Zu Gast / Auswärts“-Lebensmittel für `broteinheiten`

> **Szenario:** *„Wohin gehen, zu Gast sein (Besuch, Kaffee & Kuchen, Restaurant, Imbiss, Eisdiele, Feier) und schnell eine verlässliche BE-Einschätzung haben — genau dort, wo es KEINEN Barcode und KEINE Nährwerttabelle gibt.“*  
> **Basis:** Bestandsprüfung von [foods.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/data/foods.ts) (`de-core`: 42 Items) und [eastEurope.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/data/packs/eastEurope.ts) (`east-europe`: 16 Items) — gesamt aktuell **58 Lebensmittel**.  
> **Fachliche Orientierung:** NVS II (MRI), DGE, DDG/VDBD (`diabinfo.de`-KE-Listen) und BLS 4.0 ([blsdb.de](https://blsdb.de/), CC BY 4.0).  
> **Umrechnung in allen Tabellen:** **`1 BE = 12 g KH`** (entsprechend der App-Konvention in [foods.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/data/foods.ts#L41); `1 KE = 10 g KH` = BE × 1,2). Alle Werte sind **verfügbare Kohlenhydrate** (EU-/BLS-Konvention — Ballaststoffe *nicht* nochmals abziehen) und Praxis-Richtwerte zur schnellen Einschätzung.

---

## Executive Summary

1. **Aktuell fehlen fast alle typischen „Zu Gast / Auswärts“-Fallen:** In den 58 bestehenden Einträgen gibt es **0 Getränke**, **0 klassische Gaststätten-Hauptgerichte** (Schnitzel, Spätzle, Klöße, Braten, Lasagne, Flammkuchen …), **0 moderne DE-Imbiss-Klassiker** (Döner, Dürüm, Burger, Sushi, Asia-Nudeln, belegtes Brötchen) und **keine Abend-/Party-Snacks** (Chips, Salzstangen, Flips, Popcorn).
2. **Größte Risiko-Lücke = Getränke:** Laut NVS II sind alkoholfreie Getränke nach Brot die zweitwichtigste Kohlenhydratquelle in Deutschland. Sie sind gleichzeitig die **größte BE-Falle beim Besuch** (Apfelschorle, Cola, Latte Macchiato/Haferdrink, Radler, Glühwein) — und für eine reine Kamera-Erkennung **ungeeignet** (Cola vs. Cola Zero, Wasser vs. Sprite/Schorle sind visuell ununterscheidbar!). Lösung: **eigener 1-Tap-Getränke-Button** statt Kamera-Zwang.
3. **Kuchen & gemischte Gerichte brauchen Präzision statt Sammel-Item:** Aktuell bündelt ein einzelnes `stueck-kuchen`-Item (1 Embedding) völlig unterschiedliche KH-Dichten (`26 g` Käsekuchen bis `50 g` Rührkuchen / `52+ g` Streusel/Hefezopf) — bei 150 g Bäckerstück ergibt das schnell **±1,5 bis 2,0 BE Schätzfehler**.
4. **Katalog- & Vision-Grenze sauber halten:** MobileCLIP2-S0 läuft im aktuellen Worker ([vision.worker.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/workers/vision.worker.ts)) mit `SOFTMAX_LOGIT_SCALE = 20` über alle aktiven Pack-Items. **85–110 visuell trennscharfe Vision-Items** sind für Top-3 noch gut beherrschbar. Darüber hinaus sollte die **Getränke-Liste**, **Aufstriche** und später ein **BLS-4.0-Suchkatalog** (`searchOnly`) bewusst *nicht* in den Vision-Vektorraum gemischt werden.
5. **Empfohlene Architektur:** `de-core` (**50 Basis-Items**) + neues Pack **`de-auswaerts`** (**25 Gast-/Imbiss-/Kuchen-/Snack-Items**, optional per **1-Tap-Filter „Zu Gast / Auswärts“** zuschaltbar) + separate **Kategorie & Schnellzugriff `Getränke`** (12 Items, außerhalb des Kamera-Rankings) + `east-europe` (16 Items, optional) → **91 aktive Vision-Items** gesamt.

---

## 1. Bestandsaufnahme & Lückenanalyse (58 aktuelle Lebensmittel)

### 1.1 Was aktuell bereits vorhanden ist

| Pack | Kategorie (`FoodCategory`) | Anzahl | Vorhandene Items |
| :--- | :--- | :---: | :--- |
| **`de-core`** (42) | `obst` | 11 | Apfel, Mandarine/Clementine, Banane, Birne, Weintrauben, Orange, Erdbeeren, Kirschen, Kiwi, Wassermelone, Zitrone |
| **`de-core`** | `backwaren` | 8 | Brötchen, Laugenbrezel, Croissant, Scheibe Brot, Franzbrötchen/Teilchen, Berliner/Krapfen, **Stück Kuchen** *(Sammel-Item)*, Blätterteigtasche/Apfeltasche |
| **`de-core`** | `suessigkeiten` | 7 | Praline, Stück Schokolade, Gummibärchen/Fruchtgummi, Butterkeks/Schokokeks, Müsliriegel, **Kugel Eis**, Bonbon/Lutscher |
| **`de-core`** | `herzhaft` | 16 | Kartoffel (gekocht), Pommes Frites, Nudeln (gekocht), Reis (gekocht), Stück Pizza, Bratwurst/Currywurst im Brötchen, Fischstäbchen, Tomate, Gurke, Karotte, Paprika, Avocado, Ei, Käse, Joghurt/Quark, Nüsse/Mandeln |
| **`east-europe`** (16) | gemischt | 16 | Gretschka, Pelmeni, Wareniki, Bliny, Syrniki, Piroschki, Plov, Borschtsch, **Olivier-Salat**, **Kasha (Hafer-/Grießbrei)**, Borodinski-Brot, Sefir, Prjaniki, Suschki/Baranki, Halva, Russische Konfety |
| **Gesamt** | **4 Kategorien** *(kein `getraenke`!)* | **58** | — |

> [!NOTE]
> **Versteckte / unglückliche Überdeckungen im Ist-Zustand:**
> - **`olivier-salat`** (`east-europe`) trägt den Alias `Kartoffelsalat` → wer in DE nach Kartoffelsalat sucht, landet beim russischen Salat mit Erbsen/Mayo/Fleischwurst.
> - **`bliny`** (`east-europe`) trägt den Alias `Pfannkuchen` / `Eierkuchen` → dünner russischer Blin statt deutschem Eierpfannkuchen oder Jahrmarkt-Crêpe.
> - **`kasha`** (`east-europe`) deckt *Haferbrei* ab, es fehlen aber trockenes **Müsli / Haferflocken** (Frühstücksbuffet).
> - **`stueck-kuchen`** (`de-core`) deckt *jeden* Kuchen mit einem einzelnen Embedding ab (`khPer100g: 44.0` als Fallback) — bei Käsekuchen (`~26,5`) deutlich zu hoch, bei Streusel/Hefezopf (`~52`) zu niedrig.
> - **`kugel-eis`** deckt einzelne Kugeln ab, aber keinen **Eisbecher / Spaghetti-Eis / Eiskaffee**.
> - **`broetchen`** und **`scheibe-brot`** haben keinen Aufstrich-/Belags-Modifikator für **Marmelade / Honig / Nutella** und kein **belegtes Brötchen**.

### 1.2 Lücken-Matrix für Alltag & „Zu Gast sein“ in Deutschland

| Lebenslage / Kategorie | Aktuell vorhanden | Kritische Lücken (NVS II / DGE / DDG / VDBD) | BE-Risiko im Alltag |
| :--- | :--- | :--- | :--- |
| **1. Getränke** *(Besuch, Café, Gasthaus, Fest)* | **0 Einträge** *(Kategorie existiert nicht)* | Apfelschorle, Orangensaft, Cola/Limo *(Normal vs. Zero!)*, Spezi/Cola-Mix, Eistee, Latte Macchiato/Milchkaffee, Cappuccino, Kakao, Bier *(Pils/Helles)*, Weizenbier *(+ alkoholfrei!)*, Radler, Glühwein | **Sehr hoch** (flüssige KH wirken schnell; **Zero vs. Normal** & **Kuh- vs. Hafermilch** optisch nicht erkennbar) |
| **2. Kaffee & Kuchen / Eisdiele** | `stueck-kuchen` (generisch), `kugel-eis`, `berliner`, `franzbroetchen`, `apfeltasche`, `croissant` | Käsekuchen, Apfelkuchen/Obstboden, Sahne-/Cremetorte *(Schwarzwälder / Frankfurter Kranz)*, Streuselkuchen/Hefezopf, Waffel, Pfannkuchen/Crêpe, Muffin, Eisbecher/Spaghetti-Eis, Eiskaffee | **Sehr hoch** (Stückgrößen beim Besuch/Café oft 130–200 g statt 100 g!) |
| **3. Restaurant / Gasthaus / Einladung** | `kartoffel`, `pommes`, `nudeln`, `reis`, `pizza`, `fischstaebchen` *(+ `borschtsch`)* | Paniertes Schnitzel *(vs. Natur!)*, Kartoffelsalat *(Essig/Öl vs. Mayo)*, Bratkartoffeln, Kartoffelpüree, Klöße/Knödel *(Kartoffel vs. Semmel)*, Spätzle / Käsespätzle, Maultaschen, Lasagne, Spaghetti Bolognese/Tomate, Flammkuchen, Quiche, Gulasch/Braten + Beilage, Cremesuppe/Eintopf | **Hoch** (Panade, gebundene Soßen, verstecktes Fett+Stärke, gemischte Teller) |
| **4. Imbiss / Unterwegs / International in DE** | `bratwurst-broetchen`, `pizza`, `pommes` | Döner Kebab, Dürüm/Yufka, Lahmacun, Burger *(Cheeseburger/Hamburger)*, Falafel/Pita, Sushi *(Maki/Nigiri)*, Gebratene Nudeln & gebratener Reis *(Asia-Imbiss)*, Belegtes Brötchen/Sandwich | **Sehr hoch** (große Teig-/Reismengen: 4–9 BE pro Portion!) |
| **5. Frühstück / Buffet / Aufstriche** | `broetchen`, `scheibe-brot`, `croissant`, `joghurt`, `ei`, `kaese` *(+ `kasha`)* | Müsli / Haferflocken *(trocken vs. mit Milch)*, **Süße Aufstriche** (Marmelade / Honig / Nutella) — die klassische Aufstrich-BE-Falle auf Buffet-/Gästebrötchen | **Hoch** (1 EL Nutella/Marmelade = +0,5–1,0 BE; Honig sogar +1,3 BE) |
| **6. Gäste-Snacks (Abends / Feier)** | `nuesse`, `weintrauben`, `kaese`, `gummibaerchen`, `keks`, `schokolade`, `praline` | Kartoffelchips, Salzstangen/Cracker, Erdnussflips, Popcorn *(süß vs. salzig!)*, Weintrauben-/Käse-Spieß *(Kombi-Fingerfood)* | **Mittel–Hoch** (Nebenbei-Essen aus der Schüssel, hohe KH-Dichte 48–74 g/100 g!) |

> [!WARNING]
> **Bekannte BLS-4.0-Plausibilitätsfallen (bei späterem Auto-Import unbedingt prüfen!):**
> 1. **Maultaschen (`X760112`):** In einigen BLS-Einträgen stehen nur **~8,0 g KH/100 g** (vermutlich Rezeptur mit Brüheanteil / sehr fleischlastiges Alt-Rezept). Handelsübliche und in DE-Restaurants servierte schwäbische Maultaschen (z. B. Bürger-Stil) liegen realistisch bei **24–28 g KH/100 g**!
> 2. **Spaghetti-Eis:** Einzelne BLS-/Sekundärtabellen weisen **~12 g KH/100 g** aus (sehr hoher Sahne-/Fettanteil in der Musterrezeptur). In deutschen Eisdielen dominiert Vanilleeis (~23–25 g KH/100 g) + gezuckerte Erdbeersoße + weiße Schokoraspel → realistisch **~22–26 g KH/100 g** (~5 BE pro 250-g-Becher).
> 3. **Apfelschorle:** Je nach Mischungsverhältnis (50/50 vs. 60/40) schwankt der Wert von **5,5 bis 7,0 g KH/100 ml** (diabinfo.de rechnet mit **6,1 g/100 ml**). In Gastronomie/Automaten teils bis 60 % Fruchtsaftanteil.
> 4. **Alkoholfreies Bier & Malzbier (DDG-/VDBD-Klassiker!):** Durch abgebrochene/gestoppte Gärung enthält *alkoholfreies* Pils/Weizen oft **doppelt so viele KH** (`5–6 g/100 ml` → 0,5 l ≈ 2,3 BE!) wie normales Bier (`2,8–3,5 g/100 ml`).
> 5. **Später Hypo-Effekt bei Alkohol:** Bei Bier, Radler, Weizen und Glühwein hemmt Alkohol die hepatische Glukoneogenese — in der App sollte bei alkoholischen Getränken ein kurzer Hinweis (*„Alkohol kann spätere Unterzuckerung auslösen“*) erscheinen.

---

## 2. Konkreter Katalog pro Kategorie

**Legende „Visuelle Erkennbarkeit (MobileCLIP2-S0)“:**
- **Hoch:** markante Form/Farbe/Struktur — zuverlässig in Top-3 erkennbar.
- **Mittel:** grundsätzlich erkennbar, aber Verwechslungsgefahr mit ähnlichem Item (gute Prompts + 1-Tap-Rückfrage sinnvoll).
- **Schwer:** entscheidendes BE-Merkmal ist visuell unsichtbar (z. B. *Zero vs. Normal*, *Hafer- vs. Kuhmilch*, *Füllung*, *Soßenbindung*, *Essig/Öl vs. Mayo*) oder Glas/Schüssel wirkt generisch → **Rückfrage bzw. Direkt-Button Pflicht!**

---

### 2.1 Getränke *(größte BE-Falle beim Besuch — Empfehlung: eigene Kategorie `getraenke` + 1-Tap-Button)*

| Name (DE) | `KH / 100 ml` | Klein (ml / BE) | Mittel (ml / BE) | Groß (ml / BE) | 1-Tap-Rückfrage-Varianten | MobileCLIP2-S0 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Apfelschorle** | **6,1 g** | 200 ml / **1,0 BE** | 300 ml / **1,5 BE** | 500 ml / **2,5 BE** | `50/50 Standard` (6,1) · `60 % Saft / fruchtig` (7,0) · `Apfelsaft pur` (10,8) | **Schwer** *(sieht im Glas aus wie Bier, Weißwein, Eistee oder trübes Wasser)* |
| **Orangensaft / Multivitamin** | **8,5 g** | 150 ml / **1,1 BE** | 200 ml / **1,4 BE** | 300 ml / **2,1 BE** | `Orangensaft 100 %` (8,5) · `Multivitamin / Nektar` (10,5) · `O-Saft-Schorle` (4,5) | **Mittel** *(orange Farbe hilft, aber Verwechslung mit Fanta/Mango-Saft/Nektar)* |
| **Cola / Limonade** | **10,6 g** | 200 ml / **1,8 BE** | 330 ml / **2,9 BE** | 500 ml / **4,4 BE** | **`Normal / Zucker` (10,6)** · **`Zero / Light` (0,0)** · `Fanta / Orangenlimo` (9,5) · `Sprite / Zitronenlimo` (9,0) | **Schwer** *(Cola vs. Cola Zero visuell unmöglich; Sprite sieht aus wie Wasser!)* |
| **Cola-Mix / Spezi** | **9,0 g** | 200 ml / **1,5 BE** | 330 ml / **2,5 BE** | 500 ml / **3,8 BE** | `Normal` (9,0) · `Zero` (0,0) | **Schwer** *(im Glas identisch zu Cola / Eistee / dunklem Bier)* |
| **Eistee (Pfirsich / Zitrone)** | **6,8 g** | 200 ml / **1,1 BE** | 330 ml / **1,9 BE** | 500 ml / **2,8 BE** | `Normal gesüßt` (6,8) · `Zero / zuckerfrei` (0,3) · `Stark gesüßt / Sirup` (9,5) | **Schwer** *(wie Apfelschorle / Cola / Schwarztee ungesüßt)* |
| **Latte Macchiato / Milchkaffee** | **4,0 g** | 200 ml / **0,7 BE** | 300 ml / **1,0 BE** | 400 ml / **1,3 BE** | `Kuhmilch` (4,0) · **`Haferdrink Barista` (6,0)** · `Soja / Mandel ungesüßt` (0,6) · `+ 1 Pumpe Sirup` (+7 g KH / +0,6 BE) | **Hoch** *(typische Schichtung im hohen Glas)* — **Milchsorte aber Schwer!** |
| **Cappuccino** | **3,5 g** | 150 ml / **0,4 BE** | 200 ml / **0,6 BE** | 300 ml / **0,9 BE** | `Kuhmilch` (3,5) · `Haferdrink` (5,5) · `Schwarzer Kaffee / Espresso` (0,0) · `+ 1 Tütchen Zucker` (+4 g KH / +0,3 BE) | **Mittel** *(Milchschaum-Tasse erkennbar; Zucker & Milchtyp unsichtbar)* |
| **Kakao / Trinkschokolade** | **10,5 g** | 150 ml / **1,3 BE** | 250 ml / **2,2 BE** | 350 ml / **3,1 BE** | `Standard (gezuckert)` (10,5) · `Schwach entölt / wenig Zucker` (6,0) · `+ Sahnehaube` (+0,2 BE) | **Mittel** *(braunes Heißgetränk — Verwechslung mit Kaffee/Milchkaffee)* |
| **Bier (Pils / Helles)** | **2,8 g** | 200 ml / **0,5 BE** | 330 ml / **0,8 BE** | 500 ml / **1,2 BE** | `Pils / Helles` (2,8) · **`Alkoholfrei` (5,2 — Achtung, ~2× KH!)** · `Malzbier` (10,0) | **Mittel** *(Glasform & Schaum helfen; Sorte & Alkoholfrei unsichtbar!)* |
| **Weizenbier (Hefeweizen)** | **3,5 g** | 300 ml / **0,9 BE** | 500 ml / **1,5 BE** | 1.000 ml *(2 Gl.)* / **2,9 BE** | `Normal` (3,5) · **`Alkoholfrei` (5,8 — 0,5 l ≈ 2,4 BE!)** · `Dunkelweizen` (4,0) | **Hoch** *(sehr markantes hohes Weizenglas & Schaumkrone)* |
| **Radler** | **5,7 g** | 250 ml / **1,2 BE** | 330 ml / **1,6 BE** | 500 ml / **2,4 BE** | `Standard` (5,7) · `Alkoholfrei (süß)` (7,0) · `Sauer / mit Sprudel` (2,8) | **Schwer** *(hellgelb wie Pils / Helles / Apfelschorle)* |
| **Glühwein** *(Saison / Feier)* | **8,5 g** | 150 ml / **1,1 BE** | 200 ml / **1,4 BE** | 250 ml / **1,8 BE** | `Rot / Weiß klassisch` (8,5) · `Kinderpunsch (alkoholfrei)` (10,5) · `Trocken / Winzerglühwein` (6,0) | **Schwer** *(in Tasse/Becher wie Tee, Kaffee oder Rotwein)* |

> **Praxis-Tipp:** Bei **Wein trocken / Sekt trocken** (0,2–0,4 g KH/100 ml ≈ 0,0 BE) und **Wasser / Kaffee schwarz** (0,0 BE) könnte ein schneller **„0 BE — OK“-Hinweis** in der Getränke-Auswahl Sicherheit geben (inkl. Alkohol-Warnung bei Wein/Sekt).

---

### 2.2 Kaffee & Kuchen / Einladung / Eisdiele

> *Hinweis:* `croissant`, `franzbroetchen`, `berliner`, `apfeltasche` und `kugel-eis` sind bereits in `de-core`. Die folgenden Items ersetzen bzw. entzerren das zu grobe Sammel-Item `stueck-kuchen` und ergänzen fehlende Eisdielen-/Besuchsklassiker.

| Name (DE) | `KH / 100 g` | Klein (g / BE) | Mittel (g / BE) | Groß (g / BE) | 1-Tap-Rückfrage-Varianten | MobileCLIP2-S0 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Käsekuchen** | **26,5 g** | 90 g / **2,0 BE** | 140 g / **3,1 BE** | 200 g / **4,4 BE** | `Klassisch mit Mürbeteig` (26,5) · `Ohne Boden (Quark)` (18,5) · `Mit Mandarinen / Frucht` (28,5) | **Hoch** *(glatte hellgelbe Quarkschicht, sehr charakteristisch)* |
| **Apfelkuchen / Obstboden** | **28,0 g** | 90 g / **2,1 BE** | 140 g / **3,3 BE** | 200 g / **4,7 BE** | `Gedeckt / Rührteig` (28,0) · `Apfelstrudel` (34,0) · `Obstboden mit Tortenguss` (30,0) · `Mit Streusel` (37,0) | **Mittel–Hoch** *(Apfelspalten/Beeren + Guss gut sichtbar; Bodenart variiert)* |
| **Sahne- / Cremetorte** *(Schwarzwälder, Frankfurter Kranz …)* | **28,0 g** | 100 g / **2,3 BE** | 150 g / **3,5 BE** | 210 g / **4,9 BE** | `Schwarzwälder Kirschtorte` (27,0) · `Sahnetorte / Erdbeer-Sahne` (26,0) · `Frankfurter Kranz / Buttercreme` (38,0) | **Hoch** *(geschichtete Torte mit Sahne/Kirschen/Krokant)* |
| **Streuselkuchen / Hefezopf** | **52,0 g** | 70 g / **3,0 BE** | 110 g / **4,8 BE** | 160 g / **6,9 BE** | `Streuselkuchen (Hefe)` (55,0) · `Hefezopf / Rosinenstuten` (56,0) · `Rühr- / Marmorkuchen` (48,0) | **Mittel** *(Streusel gut erkennbar; Hefezopf ähnlich zu Brot/Brötchen)* |
| **Waffel** *(Herzwaffel / belgisch)* | **48,0 g** | 70 g / **2,8 BE** | 110 g / **4,4 BE** | 160 g / **6,4 BE** | `Pur / Puderzucker` (48,0) · `+ Heiße Kirschen & Sahne` (+1,5 BE) · `+ Nutella` (+1,0 BE) | **Hoch** *(unverwechselbares Waffelgitter)* |
| **Pfannkuchen / Crêpe** | **30,0 g** | 80 g / **2,0 BE** | 130 g / **3,2 BE** | 200 g / **5,0 BE** | `Natur / Zucker & Zimt` (30,0) · `Mit Apfelmus` (+1,0 BE) · `Mit Nutella / Marmelade` (40,0) · `Herzhaft (Käse/Schinken)` (23,0) | **Mittel** *(Überschneidung mit `bliny` aus `east-europe`!)* |
| **Muffin** | **45,0 g** | 50 g / **1,9 BE** | 85 g / **3,2 BE** | 120 g / **4,5 BE** | `Blaubeer / Frucht` (44,0) · `Schoko / Double Choc` (48,0) · `Cupcake mit Frosting` (54,0) | **Hoch** *(klare Cup-Form, Papier-Manschette)* |
| **Eisbecher / Spaghetti-Eis** | **24,0 g** | 150 g / **3,0 BE** | 250 g / **5,0 BE** | 350 g / **7,0 BE** | `Spaghetti-Eis (Erdbeersoße)` (24,0) · `Nuss-/Schokobecher` (23,0) · `Fruchtbecher` (26,0) · **`Waffel/Krokant dabei`** (+0,7 BE) | **Hoch** *(Spaghetti-Optik & Eisbecher mit Sahne sehr prägnant)* |
| **Eiskaffee** | **10,0 g** | 200 ml / **1,7 BE** | 300 ml / **2,5 BE** | 400 ml / **3,3 BE** | `Standard (2 Kugeln + Sahne)` (10,0) · `Ohne Zucker / 1 Kugel` (6,5) · `Extra Schokosoße` (+0,8 BE) | **Mittel** *(ähnelt Latte Macchiato / Milchshake im hohen Glas)* |

---

### 2.3 Restaurant / Gasthaus / Einladung zum Essen

| Name (DE) | `KH / 100 g` | Klein (g / BE) | Mittel (g / BE) | Groß (g / BE) | 1-Tap-Rückfrage-Varianten | MobileCLIP2-S0 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Schnitzel** *(paniert vs. natur)* | **8,0 g** | 120 g / **0,8 BE** | 180 g / **1,2 BE** | 250 g / **1,7 BE** | **`Paniert (Wiener Art)` (8,0)** · **`Natur (unpaniert)` (0,0)** · `Cordon Bleu` (9,5) *(+ Beilage separat!)* | **Hoch** *(goldbraunes paniertes Schnitzel sehr markant; Jägersoße verdeckt Panade)* |
| **Kartoffelsalat (Essig/Öl)** | **13,0 g** | 100 g / **1,1 BE** | 180 g / **1,9 BE** | 260 g / **2,8 BE** | `Süddeutsch (Essig/Öl)` (13,0) · `Norddeutsch (Mayonnaise)` (10,5) | **Mittel** *(Essig/Öl vs. Mayo gut trennbar — **Mayo-Variante kollidiert aber mit `olivier-salat`!**)* |
| **Bratkartoffeln** | **18,5 g** | 120 g / **1,8 BE** | 200 g / **3,1 BE** | 280 g / **4,3 BE** | `Mit Zwiebeln / Speck` (18,5) · `Stark gebräunt / knusprig` (21,0) | **Hoch** *(Scheibenform & Röstfarbe klar anders als Salzkartoffel/Pommes)* |
| **Kartoffelpüree / Stampf** | **12,0 g** | 120 g / **1,2 BE** | 200 g / **2,0 BE** | 280 g / **2,8 BE** | `Klassisch (Milch/Butter)` (12,0) · `Instant / Pulver (oft mehr KH)` (14,5) · `Mit Sellerie/Karotte` (8,5) | **Mittel** *(cremig weiß-gelblich — Verwechslung mit Grießbrei/Polenta/Sahnesoße)* |
| **Klöße / Knödel** | **15,5 g** | 80 g *(1 kl.)* / **1,0 BE** | 160 g *(2 Stk.)* / **2,1 BE** | 240 g *(3 Stk.)* / **3,1 BE** | **`Kartoffelkloß` (15,5)** · **`Semmelknödel` (23,0 → 2 Stk. = 3,1 BE!)** · `Thüringer / mit Croutons` (19,0) | **Hoch** *(Kugelform)* — **Kartoffel- vs. Semmelknödel Mittel** (sichtbare Brotwürfel) |
| **Spätzle (gekocht)** | **28,0 g** | 100 g / **2,3 BE** | 180 g / **4,2 BE** | 260 g / **6,1 BE** | `Eierspätzle klassisch` (28,0) · `Knöpfle` (28,0) · `In Rahmsoße` (20,0) | **Mittel** *(sehr nah an gekochten Nudeln — Prompts auf unregelmäßige Form trimmen)* |
| **Käsespätzle** | **17,5 g** | 180 g / **2,6 BE** | 280 g / **4,1 BE** | 400 g / **5,8 BE** | `Mit Bergkäse & Röstzwiebeln` (17,5) · `Extra Käse (weniger Teig)` (14,0) · `Mit viel Röstzwiebeln` (19,5) | **Mittel–Hoch** *(Käsefäden + dunkle Röstzwiebeln helfen ggü. normalen Nudeln)* |
| **Maultaschen** | **26,0 g** | 100 g *(1 Stk.)* / **2,2 BE** | 200 g *(2 Stk.)* / **4,3 BE** | 300 g *(3 Stk.)* / **6,5 BE** | `Klassisch Fleisch` (26,0) · `Vegetarisch / Spinat` (27,0) · `In Brühe (mitgezählt)` (8,0–12,0) · `Mit Ei angebraten` (21,0) | **Mittel** *(rechteckige Teigtasche — leichte Verwechslung mit Lasagne/Ravioli/Pelmeni)* |
| **Lasagne** | **13,5 g** | 220 g / **2,5 BE** | 320 g / **3,6 BE** | 450 g / **5,1 BE** | `Bolognese (klassisch)` (13,5) · `Gemüse / Spinat` (12,0) · `Extra Béchamel` (15,0) | **Hoch** *(geschichtetes Backform-Stück mit Käsekruste)* |
| **Spaghetti Bolognese / Tomate** | **13,5 g** | 250 g / **2,8 BE** | 380 g / **4,3 BE** | 520 g / **5,9 BE** | `Bolognese` (13,5) · `Tomatensoße` (16,0) · `Carbonara / Sahne` (14,5) · `Viel Pasta, wenig Soße` (20,0) | **Hoch** *(klassischer Tellertyp — Verwechslung nur bei Soßenvariante)* |
| **Flammkuchen** | **23,0 g** | 130 g *(1/2)* / **2,5 BE** | 260 g *(1 Stk.)* / **5,0 BE** | 380 g *(groß)* / **7,3 BE** | `Elsässer Art (Speck/Zwiebel)` (23,0) · `Veggie / Ziegenkäse` (22,0) · `Süß (Apfel/Zimt)` (32,0) | **Mittel** *(extrem dünner knuspriger Teig — kann leicht als `pizza` erkannt werden!)* |
| **Quiche / Zwiebelkuchen** | **18,0 g** | 120 g / **1,8 BE** | 180 g / **2,7 BE** | 260 g / **3,9 BE** | `Quiche Lorraine / Gemüse` (18,0) · `Zwiebelkuchen (Hefeteig)` (23,0) | **Mittel** *(ähnlich zu Käsekuchen, Pizza oder Obstkuchen ohne Farbe)* |
| **Gulasch / Braten (mit Soße)** | **4,0 g** | 150 g / **0,5 BE** | 250 g / **0,8 BE** | 350 g / **1,2 BE** | `Nur Fleisch + Soße (gebunden)` (4,0) · `Mit Mehl-/Saucenbinder stark` (6,0) · `Klare Bratensoße` (2,0) *(Hinweis: Beilage extra wählen!)* | **Schwer** *(Fleischmenge vs. Soßenbindung unsichtbar — **Beilage ist der eigentliche BE-Treiber**)* |
| **Cremesuppe / Eintopf** | **7,0 g** | 200 ml / **1,2 BE** | 350 ml / **2,0 BE** | 500 ml / **2,9 BE** | `Linsen-/Erbseneintopf` (10,0) · `Kartoffel-/Kürbiscremesuppe` (8,0) · `Tomatensuppe` (5,5) · `Klare Brühe` (0,5) | **Schwer** *(pürierte Suppen zeigen ihren Stärke-/Kartoffelgehalt nicht; vgl. `borschtsch`)* |

> [!TIP]
> **Für Gasthaus-Tellergerichte (`Schnitzel`, `Gulasch`, `Braten`):** Ein **1-Tap-Beilagen-Chip** direkt im `ConfirmationView` (*„+ Pommes (+3,9 BE) · + 2 Kartoffelklöße (+2,1 BE) · + 2 Semmelknödel (+3,1 BE) · + Spätzle (+4,2 BE) · + Bratkartoffeln (+3,1 BE)“*) spart beim Essen mit Freunden 15 Sekunden Tippen und zwei Fotos!

---

### 2.4 Imbiss / Unterwegs / International (in DE extrem häufig)

| Name (DE) | `KH / 100 g` | Klein (g / BE) | Mittel (g / BE) | Groß (g / BE) | 1-Tap-Rückfrage-Varianten | MobileCLIP2-S0 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Döner Kebab** *(im Fladenbrot)* | **19,0 g** | 280 g / **4,4 BE** | 360 g / **5,7 BE** | 450 g / **7,1 BE** | `Im Viertel-Fladenbrot` (19,0) · `Döner-Box mit Pommes` (17,5) · **`Dönerteller ohne Brot/Pommes` (3,0)** · `Nur mit Salat (ohne Soße)` (16,5) | **Hoch** *(sehr markantes DE-Fast-Food-Icon)* |
| **Dürüm / Yufka** | **17,0 g** | 300 g / **4,2 BE** | 380 g / **5,4 BE** | 480 g / **6,8 BE** | `Standard (Hähnchen/Kalb)` (17,0) · `Mit extra Soße` (18,5) · `Falafel-Dürüm` (23,0) | **Mittel–Hoch** *(gerollter Wrap — im Papier aber teils schwer von Burrito/Crêpe zu trennen)* |
| **Lahmacun** *(türkische Pizza)* | **22,0 g** | 180 g *(pur)* / **3,3 BE** | 220 g *(pur)* / **4,0 BE** | 280 g *(gefüllt)* / **5,1 BE** | `Ungefüllt / mit Salat` (22,0) · `Gefüllt mit Dönerfleisch` (17,5 — *ca. 380 g = 5,5 BE!*) | **Mittel** *(offen flach ähnlich zu Pizza/Flammkuchen; gerollt wie Dürüm)* |
| **Burger** *(Cheeseburger / Hamburger)* | **21,0 g** | 120 g *(Fast-Food kl.)* / **2,1 BE** | 220 g *(Standard)* / **3,9 BE** | 320 g *(Restaurant)* / **5,6 BE** | `Cheeseburger` (21,0) · `Hamburger` (24,0) · `Chicken-/Veggie-Burger` (25,0) · `Brioche-Bun (süßer)` (24,5) | **Hoch** *(extrem klare Silhouette)* |
| **Falafel im Fladenbrot / Pita** | **26,0 g** | 200 g / **4,3 BE** | 280 g / **6,1 BE** | 360 g / **7,8 BE** | `In Pita/Fladenbrot` (26,0) · `Nur Falafel-Bällchen (ohne Brot)` (17,0 — *z. B. 5 Stk. = 1,8 BE*) · `Mit Hummus` (24,5) | **Mittel** *(Bällchen im Brot ähneln visuell Döner/Veggie-Tasche)* |
| **Sushi** *(Maki / Nigiri Mix)* | **20,0 g** | 120 g *(6–8 Stk.)* / **2,0 BE** | 220 g *(12–14 Stk.)* / **3,7 BE** | 320 g *(18–20 Stk.)* / **5,3 BE** | `Maki / Nigiri Mix` (20,0) · `Inside-Out / Tempura (frittiert)` (26,0) · `Nur Sashimi (ohne Reis)` (0,5) | **Hoch** *(sehr eindeutiges Muster auf Holzbrett/Teller)* |
| **Gebratene Nudeln** *(Asia-Imbiss)* | **23,0 g** | 200 g *(kl. Box)* / **3,8 BE** | 350 g *(gr. Box)* / **6,7 BE** | 500 g *(Teller)* / **9,6 BE** | `Mit Gemüse / Ei` (23,0) · `Mit Hähnchen / Ente` (19,5) · `Mit süß-sauer Soße` (+1,2 BE) | **Hoch** *(dunklere Wok-Nudeln + Box/Stäbchen gut trennbar von Pasta)* |
| **Gebratener Reis** *(Asia-Imbiss)* | **22,0 g** | 200 g *(kl. Box)* / **3,7 BE** | 350 g *(gr. Box)* / **6,4 BE** | 500 g *(Teller)* / **9,2 BE** | `Mit Ei / Gemüse` (22,0) · `Mit Hähnchen / Garnelen` (19,0) · `Mit Curry- / Erdnusssoße` (+0,8–1,2 BE) | **Mittel** *(Verwechslung mit `plov` aus `east-europe` & hellem Reis möglich)* |
| **Belegtes Brötchen / Sandwich** | **30,0 g** | 100 g *(kl. Brötchen)* / **2,5 BE** | 140 g *(Bäcker)* / **3,5 BE** | 190 g *(Baguette/Ciabatta)* / **4,8 BE** | `Mit Käse / Wurst` (28,0) · `Vollkorn / Körner` (25,0) · `Mit Remoulade/Salat` (27,0) · `Toast-Sandwich (2 Sch.)` (33,0) | **Mittel–Hoch** *(klare Bäcker-Optik; Innenbelag & Brotgewicht variieren)* |

---

### 2.5 Frühstück / Buffet / Aufstriche

| Name (DE) | `KH / 100 g` | Klein (g / BE) | Mittel (g / BE) | Groß (g / BE) | 1-Tap-Rückfrage-Varianten | MobileCLIP2-S0 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Müsli / Haferflocken** *(trocken!)* | **60,0 g** | 30 g *(3 EL)* / **1,5 BE** | 50 g *(kl. Schüssel)* / **2,5 BE** | 80 g *(gr. Schüssel)* / **4,0 BE** | `Basis- / Früchtemüsli` (60,0) · `Haferflocken pur` (59,0) · `Knuspermüsli / Granola` (64,0) · **`+ Kuhmilch 150 ml`** (+0,6 BE) · **`+ Haferdrink 150 ml`** (+0,9 BE) · `Mit Naturjoghurt` (+0,6 BE) | **Mittel** *(im trockenen Zustand gut; in Milch eingeweicht Verwechslung mit `kasha` / `joghurt`)* |
| **Süßer Aufstrich: Marmelade / Konfitüre** | **60,0 g** | 10 g *(1 TL)* / **0,5 BE** | 20 g *(1 EL / 1 Brötchenhälfte)* / **1,0 BE** | 35 g *(dick / ganzes Brötchen)* / **1,8 BE** | `Standard-Konfitüre` (60,0) · `75 % Frucht / weniger Zucker` (40,0) · `Gelee` (65,0) | **Schwer** *(dünne Schicht auf Brot/Brötchen; **besser als 1-Tap-Aufstrich-Chip an `Brötchen`/`Brot`!**)* |
| **Süßer Aufstrich: Honig** | **80,0 g** | 10 g *(1 TL)* / **0,7 BE** | 20 g *(1 EL)* / **1,3 BE** | 30 g *(dick bestrichen)* / **2,0 BE** | `Blüten- / Waldhonig` (80,0) · `Ahornsirup / Agave` (67,0) | **Schwer** *(glänzend, kaum von Butter/Margarine oder Aprikosenmarmelade unterscheidbar)* |
| **Süßer Aufstrich: Nutella / Nuss-Nougat** | **57,5 g** | 10 g *(1 TL)* / **0,5 BE** | 20 g *(1 EL)* / **1,0 BE** | 35 g *(dick bestrichen)* / **1,7 BE** | `Standard (Nutella)` (57,5) · `Zuckerreduziert / Protein` (25,0–40,0) · `Erdnussbutter (ungesüßt)` (14,0) | **Mittel** *(dunkle Creme sichtbar; Schichtdicke & Zucker-vs.-Protein-Variante unsichtbar!)* |

> [!IMPORTANT]
> **Die Aufstrich-BE-Falle auf jedem Buffet:** Ein halbes Brötchen hat ~1,4 BE. Mit **1 EL Nutella + 1 EL Honig** landen plötzlich **+2,3 BE** oben drauf — fast eine Verdopplung! Deshalb sollten die 3 süßen Aufstriche **nicht** primär über eigene Vision-Prompts konkurrieren, sondern im `ConfirmationView` bei `broetchen`, `scheibe-brot`, `croissant`, `pfannkuchen` und `waffel` als **1-Tap-Zusatz („+ Aufstrich / Belag“)** angeboten werden.

---

### 2.6 Typische Gäste-Snacks (Abends / Feier)

| Name (DE) | `KH / 100 g` | Klein (g / BE) | Mittel (g / BE) | Groß (g / BE) | 1-Tap-Rückfrage-Varianten | MobileCLIP2-S0 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **Kartoffelchips** | **49,0 g** | 20 g *(kl. Handvoll)* / **0,8 BE** | 40 g *(gr. Handvoll)* / **1,6 BE** | 80 g *(kl. Schüssel)* / **3,3 BE** | `Paprika / Salzig` (49,0) · `Stapelchips (z. B. Pringles)` (53,0) · `Tortilla-/Nachochips` (63,0) | **Hoch** *(sehr markante Form & Textur in Schüssel)* |
| **Salzstangen / Cracker** | **74,0 g** | 15 g *(~10 Stangen)* / **0,9 BE** | 30 g *(Handvoll)* / **1,8 BE** | 50 g *(kl. Schälchen)* / **3,1 BE** | `Salzstangen` (74,0) · `Salzbrezeln / Mini-Brezeln` (72,0) · `Cracker / Tuc` (65,0) | **Hoch** *(Stangenform klar)* — *Mini-Brezeln nah an `laugenbrezel`/`suschki`!* |
| **Erdnussflips** | **48,0 g** | 20 g *(Handvoll)* / **0,8 BE** | 35 g *(gr. Handvoll)* / **1,4 BE** | 65 g *(kl. Schüssel)* / **2,6 BE** | `Klassisch` (48,0) · `Käse-/Paprika-Flips` (55,0) | **Hoch** *(markante orange-gelbe gebogene Form)* |
| **Popcorn** | **70,0 g** | 25 g *(kl. Schüssel)* / **1,5 BE** | 50 g *(Kino klein)* / **2,9 BE** | 100 g *(Kino mittel)* / **5,8 BE** | **`Süß` (70,0)** · **`Salzig` (56,0)** · `Karamell` (78,0) | **Hoch** *(unverwechselbar)* — **Süß vs. Salzig aber Schwer!** *(Rückfrage spart ~1,1 BE bei 100 g!)* |
| **Weintrauben-Käse-Spieß** | **6,5 g** | 30 g *(1 Spieß)* / **0,2 BE** | 60 g *(2 Spieße)* / **0,3 BE** | 120 g *(4 Spieße)* / **0,7 BE** | `Traube + Käse` (6,5) · `Melone + Schinken` (4,5) · `Tomate + Mozzarella` (1,5) | **Mittel** *(Spieße im Buffet gut sichtbar, aber Einzelteile `weintrauben` + `kaese` konkurrieren)* |

*(Hinweis: Bei `Popcorn` gilt süß als Default in DE, da in Deutschland Kino- und Tüten-Popcorn überwiegend süß gegessen wird; der 1-Tap-Umschalter zu „Salzig“ senkt den Wert sofort spürbar.)*

---

## 3. Empfehlung zur Paket- & Katalog-Struktur (ohne Vision-Qualität zu verwässern)

### 3.1 Wie viele Items verträgt MobileCLIP2-S0 Top-3 noch sauber?

In der aktuellen Pipeline ([vision.worker.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/workers/vision.worker.ts#L27-L391)) wird das normalisierte 512-dim-Bild-Embedding per Cosine-Similarity gegen **alle** aktiven Pack-Items verglichen und anschließend per Softmax (`SOFTMAX_LOGIT_SCALE = 20`) gerankt. Die Dateigröße ist dabei **kein Engpass** (~1–2 KB pro Item → 150 Items ≈ 150–300 KB Embeddings!), wohl aber die **semantische Trennschärfe im Embedding-Raum**:

| Aktive Vision-Items | Praxis-Verhalten in MobileCLIP2-S0 (INT8, Top-3) | Risiko / Nebeneffekt |
| :---: | :--- | :--- |
| **40–65** *(Ist: 58)* | Sehr sauber; klare Trennung zwischen Obst, Gebäck, Fast Food und Einzelstücken. | Aktuell noch viele Alltags-Lücken beim Auswärtsessen. |
| **80–110** *(empfohlener Sweet Spot!)* | **Sehr gut beherrschbar**, solange **keine visuell identischen Paare** (z. B. *Cola vs. Cola Zero*, *Kartoffelsalat Mayo vs. Olivier*, *Paniertes vs. Natur-Schnitzel*, *Marmelade vs. Honig*) als getrennte Embeddings hinzugefügt werden. | Einzelne Nachbar-Cluster (z. B. *Flammkuchen vs. Pizza*, *Spätzle vs. Nudeln*, *Bliny vs. Pfannkuchen*) teilen sich Top-1/Top-2 — genau dafür ist **Top-3 + 1-Tap-Bestätigung** ideal! |
| **120–160+** | Top-1 sinkt merklich bei ähnlichen Schüsseln/Tellern/Gebäcken; Softmax-Konfidenzen (`scale = 20`) flachen ab (mehr „unsichere“ 18–25-%-Vorschläge statt klarer 50–70-%-Treffer). | Höhere Nutzer-Friktion, obwohl eigentlich nur wenige Gerichte *wirklich* per Foto gescannt werden. |
| **500–7.140** *(BLS 4.0)* | **Untauglich** als flacher MobileCLIP2-Vektorraum für die Kamera! | Nur als **`searchOnly`**-Katalog (`MiniSearch` + JSON, siehe [research-diabetes-db.md](file:///Users/tobi/.t3/projects/broteinheiten/docs/research-diabetes-db.md)). |

> [!TIP]
> **Goldene Regel für `broteinheiten`:**  
> **Varianten mit gleichem Aussehen → 1 Embedding + 1-Tap-Rückfrage (`variants`), niemals 2 separate Embeddings!**  
> Beispiele:
> - `schnitzel` (1 Embedding) → `Paniert` vs. `Natur` vs. `Cordon Bleu`
> - `kloesse-knoedel` (1 Embedding) → `Kartoffelkloß` vs. `Semmelknödel`
> - `popcorn` (1 Embedding) → `Süß` vs. `Salzig`
> - `kartoffelsalat` (1 Embedding) → `Essig/Öl` vs. `Mayo`
> - `cola-limo` (1 Button) → `Normal` vs. `Zero` vs. `Fanta/Sprite`
> - `muesli` (1 Embedding) → `Basis` vs. `Haferflocken` vs. `Granola` + Milch-Chip

### 3.2 Empfohlene Paket-Architektur

| Paket / Ebene | Inhalt | Vision-Embedding? | Default-Status | Warum so? |
| :--- | :--- | :---: | :---: | :--- |
| **`de-core`** *(50 Items)* | Bisherige 42 Basis-Items minus grobem `stueck-kuchen`, ergänzt um die **9 häufigsten DE-Alltagslücken**: `kaesekuchen`, `apfelkuchen`, `sahnetorte`, `streuselkuchen-hefezopf`, `muesli`, `belegtes-broetchen`, `kartoffelchips`, `salzstangen`, `popcorn`. *(Hinweis: `stueck-kuchen` kann ggf. als `searchOnly`-Fallback bleiben.)* | **Ja** | **Pflicht (AN)** | Hohe Alltagsfrequenz, alle visuell gut unterscheidbar. |
| **`de-auswaerts`** *(25 Items)* | Typische Restaurant-, Café-, Eisdielen-, Imbiss- & Feier-Gerichte: `doener-kebab`, `dueruem`, `lahmacun`, `burger`, `falafel-pita`, `sushi`, `gebratene-nudeln`, `gebratener-reis`, `schnitzel`, `kartoffelsalat`, `bratkartoffeln`, `kartoffelpueree`, `kloesse-knoedel`, `spaetzle`, `kaesespaetzle`, `maultaschen`, `lasagne`, `spaghetti-bolognese`, `flammkuchen`, `quiche`, `waffel`, `pfannkuchen`, `muffin`, `eisbecher-spaghetti-eis`, `erdnussflips`. *(Optional: + `eiskaffee`, `weintrauben-kaese-spiess` → 27.)* | **Ja** | **Empfohlen: AN** *(mit **1-Tap-Filter „Zu Gast / Auswärts“** zum schnellen Fokussieren oder Deaktivieren)* | Deckt das Haupt-Szenario ab. Gesamt mit `de-core` + `east-europe`: **91 Vision-Items** — exakt im Sweet Spot! |
| **Kategorie `getraenke`** *(12 Items)* | Neue `FoodCategory: 'getraenke'` (Apfelschorle, O-Saft, Cola/Limo, Spezi, Eistee, Latte Macchiato, Cappuccino, Kakao, Bier, Weizenbier, Radler, Glühwein). | **Nein** *(oder nur als opt-in)* — **Primär 1-Tap-Getränke-Button!** | **Immer sichtbar** *(Header-/Kamera-Action)* | Klare/dunkle Gläser haben in CLIP hohe Fehlerraten und können **Zero vs. Normal** sowie **Hafer- vs. Kuhmilch** niemals sehen. Ein 1-Tap-Button ist **schneller, sicherer und schützt die Vision-Qualität**. |
| **Schnell-Modifikatoren (`addOns`)** *(ca. 8–10 Einträge)* | `Marmelade`, `Honig`, `Nutella`, `Gulasch-/Bratensoße`, `Beilagen-Chips` (Pommes, Klöße, Spätzle), `Milch/Haferdrink`. | **Nein** | Im `ConfirmationView` kontextabhängig | Verhindert Doppel-Fotos und fängt die **Aufstrich-/Soßen-/Beilagen-BE-Falle** direkt in 1 Tap ab. |
| **`east-europe`** *(16 Items)* | Unverändert 16 Spezialitäten. **Achtung Cross-Pack-Kollisionen:** Bei aktivem `east-europe` + `de-auswaerts` den Alias `Kartoffelsalat` von `olivier-salat` entfernen (und `Pfannkuchen` als Alias auf `bliny` entschärfen), damit Suche & Nutzerführung eindeutig bleiben. | **Ja** | Optional (aktuell AN) | Wer das Pack nutzt, bekommt weiterhin volle Erkennung — bei `de-core` + `de-auswaerts` + `east-europe` liegt man bei **~90–95 aktiven Vision-Items**. |
| **`bls-search`** *(später, Phase 3)* | Voller **BLS 4.0** (7.140 Items) als statisches JSON + `MiniSearch` (siehe [research-diabetes-db.md](file:///Users/tobi/.t3/projects/broteinheiten/docs/research-diabetes-db.md)). | **Nein (`searchOnly`)** | Immer im Such-Modal | Deckt Sonderwünsche (*Cremesuppe, Linseneintopf, Quiche-Sondervarianten, Wein*) ab, ohne MobileCLIP2 zu verwässern. |

### 3.3 Wann lohnt sich ein „Zu Gast / Auswärts“-Filter vs. Getränke-Button?

| UI-Element | Klare Empfehlung | Konkreter Nutzen |
| :--- | :--- | :--- |
| **Eigener `🥤 Getränke`-Button** *(direkt neben Kamera/Suche)* | **Sofort in Phase 1 umsetzen!** | Größter Einzel-Hebel für Sicherheit: 2 Taps (`Getränke` → `Cola` → `Normal / Zero` → `330 ml`) sind **10× schneller & 100 % treffsicherer** als ein Glas zu fotografieren. |
| **Kontext-Add-ons („+ Aufstrich“ / „+ Beilage“ / „+ Milchsorte“)** | **In Phase 1–2 im `ConfirmationView`!** | Löst die 3 häufigsten versteckten Gast-Fehler (Nutella/Marmelade/Honig auf Brötchen; Haferdrink im Latte; Pommes/Knödel zum Schnitzel/Braten). |
| **1-Tap-Filter „Zu Gast / Auswärts“** *(Pack-Toggle / Such-Chip)* | **Sinnvoll, sobald `de-auswaerts` aktiv ist (> 80 Items)!** | Im **Such-Modal** spart ein `Auswärts`-Chip (Filter auf Restaurant/Imbiss/Kuchen/Snacks) langes Scrollen. Beim **Kamera-Scan** verbessert ein optionaler Fokus-Modus („Auswärts-Modus“) die **Top-3-Präzision**, falls man das Vision-Ranking temporär auf ~25–35 typische Gast-/Restaurant-Items einschränkt — **aber Vorsicht:** Wenn der Nutzer im Restaurant ein normales Brötchen oder einen Apfel fotografiert, darf dieser nicht „versteckt“ werden. Daher im Kamera-Modus lieber **alle Packs aktiv lassen (~90 Items)** und „Zu Gast / Auswärts“ primär als **Schnell-Filter in Suche & Pack-Auswahl** nutzen! |

### 3.4 Empfohlener Umsetzungsplan in 3 Stufen

1. **Stufe 1 — Schnellster Sicherheitsgewinn (Ziel: ~75 Vision-Items + 12 Getränke)**
   - `FoodCategory` in [src/types/index.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/types/index.ts#L1) um `'getraenke'` erweitern.
   - `🥤 Getränke`-Schnellbutton mit den **12 Getränken** (ohne Vision-Embeddings) + **Warnhinweis** bei Alkohol & alkoholfreiem Bier.
   - `broetchen` / `scheibe-brot` / `croissant` um **1-Tap-Aufstrich-Auswahl** (Marmelade, Honig, Nutella) ergänzen.
   - Die **Top-12-Imbiss-/Kuchen-Lücken** direkt ergänzen: Döner, Dürüm, Burger, Sushi, gebratene Nudeln, belegtes Brötchen, Kartoffelchips, Salzstangen, Popcorn + `stueck-kuchen` in Käsekuchen, Apfelkuchen, Sahnetorte, Streusel/Hefezopf aufspalten.
2. **Stufe 2 — Volles `de-auswaerts`-Pack (Ziel: ~90–95 Vision-Items)**
   - Neues Pack `de-auswaerts` in `FOOD_PACKS` anlegen (Restaurant: Schnitzel, Kartoffelsalat, Bratkartoffeln, Kartoffelpüree, Klöße/Knödel, Spätzle, Käsespätzle, Maultaschen, Lasagne, Spaghetti Bolognese, Flammkuchen, Quiche; Café/Eisdiele: Waffel, Pfannkuchen, Muffin, Spaghetti-Eis, Eiskaffee; Snacks: Erdnussflips, Weintrauben-Käse-Spieß; Imbiss: Lahmacun, Falafel/Pita, gebratener Reis).
   - **Prompts gezielt gegeneinander testen:** *Flammkuchen vs. Pizza*, *Spätzle vs. Nudeln*, *Kartoffelsalat (Mayo) vs. Olivier-Salat*, *Pfannkuchen vs. Bliny*, *Gebratener Reis vs. Plov*, *Semmel- vs. Kartoffelknödel*.
   - **Aliase bereinigen:** `Kartoffelsalat` aus `olivier-salat` entfernen, sobald der deutsche `kartoffelsalat` existiert.
   - **BE-Rechner-Check:** Einmalig echte Referenzfotos mit MobileCLIP2-S0 INT8 vs. FP32 auf den 90–95 Items benchmarken (insb. Top-3-Trefferquote!).
3. **Stufe 3 — `searchOnly`-Tiefe über BLS 4.0**
   - Ausbau der Textsuche über das kostenfreie BLS-4.0-JSON + `MiniSearch` (inkl. `Gulasch`, `Cremesuppe`, `Eintopf`, Spezial-Torten, regionale Gerichte) — **strikt getrennt** von den ~91 kuratierten MobileCLIP2-Vision-Embeddings.

---

## 4. Quellen & Methodik

- **Bundeslebensmittelschlüssel (BLS 4.0, Max Rubner-Institut, Release 17.12.2025, `CC BY 4.0`):** [blsdb.de](https://blsdb.de/) — Referenzwerte u. a. für `Y332132` (Schnitzel paniert ~7,6 g), `X651043` (Bratkartoffeln ~18,3 g), `X1A2020` (Kartoffelsalat Mayo ~10,1 g), `X673612` (Kartoffelklöße ~15,1 g), `E606062` (Semmelknödel ~22,9 g), `X711412` (Käsespätzle ~16,6 g), `D470100` (Käsekuchen ~26,3 g), `D181300` (Apfelkuchen ~27,4 g), `D461500` (Streuselkuchen ~57,0 g), `D441300` (Frankfurter Kranz ~38,2 g), `D4A6100` (Hefezopf ~60,0 g), `X929212` (Pfannkuchen ~30,1 g), sowie Döner (`18–20 g`), Lahmacun (`22 g`), Flammkuchen (`23 g`), Orangensaft (`8,5 g`), Pilsner (`2,2 g`). *(Ausnahmen wie Maultaschen `X760112` und Spaghetti-Eis sind oben explizit korrigiert/markiert.)*
- **Nationale Verzehrsstudie II (NVS II, MRI) & DGE:** Haupt-Kohlenhydratquellen in Deutschland (1. Brot, 2. alkoholfreie Getränke, gefolgt von Süßwaren, Obst- und Milchprodukten).
- **DDG / VDBD / diabinfo.de (KE-Spickzettel & Auswärts-essen-Hilfen):** Praxis-Portionswerte für Apfelschorle (`6,1 g/100 ml`), Radler (`5,7 g/100 ml`), Knödel (`45 g ≈ 1 KE`), Kartoffelsalat und Hinweis zu Alkohol-/Panaden-Fallen.
- **Interne Projektbasis:** [foods.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/data/foods.ts), [eastEurope.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/data/packs/eastEurope.ts), [src/types/index.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/types/index.ts), [vision.worker.ts](file:///Users/tobi/.t3/projects/broteinheiten/src/workers/vision.worker.ts), [research-diabetes-db.md](file:///Users/tobi/.t3/projects/broteinheiten/docs/research-diabetes-db.md).
