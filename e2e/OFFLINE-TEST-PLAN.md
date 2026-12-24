# Offline-Testplan — Broteinheiten

**Ziel:** Belegen, was im Flugmodus geht, getrennt nach **Warm-Session** (App geladen, dann offline) und **Kaltstart** (App neu geöffnet, direkt offline).

**Vorbereitung (einmalig online):** Einstellungen → „Offline bereitmachen“ → „Offline bereit“ abwarten (etwa 70 MB). Details je Baustein zeigt das Labor: in den Einstellungen fünfmal auf die Versionsnummer tippen (per Tastatur: fokussieren, fünfmal Enter).

## 1. Was offline verfügbar ist

| Baustein | Quelle und Speicher | Offline ab |
|---|---|---|
| App-Shell, Katalog, Embeddings | Service Worker (`src/service-worker/`), Cache `be-shell-<version>` | Installation des Service Workers |
| ORT-, ZXing- und Tesseract-Dateien | Self-hosted, Cache `broteinheiten-runtime-v1`; ein Inhalts-Hash erneuert sie nach einem Deployment | „Offline bereitmachen“ oder erster Nutzung |
| Vision-Modell MobileCLIP2-S0 FP32 (43,4 MB) | HuggingFace, danach OPFS (Fallback: Cache API) | „Offline bereitmachen“ oder erster Nutzung |
| BLS 4.0 (7.140 Einträge), Suche, BE/KE-Rechner | Lokal | Installation des Service Workers |
| Barcode-Erkennung | Lokal (ZXing) | wie Laufzeitdateien |
| Barcode-**Produktdaten** | Open Food Facts; bekannte Produkte aus `localStorage` | nur für bereits gescannte Produkte |

**Grenzen**
- Der erste Modell-Download braucht `huggingface.co`; es gibt keine Kopie auf dem eigenen Server.
- Meldet der Browser „online“, obwohl das Netz tot ist, wartet der Barcode-Abruf bis zu 3,5 s (Proxy) + 5 s (direkt).
- Safari kann Daten nicht installierter Seiten nach 7 Tagen ohne Nutzung löschen. Die installierte App ist davon ausgenommen.
- Der Dev-Server registriert keinen Service Worker. Kaltstart nur mit Production-Build testen.

## 2. Automatische Tests

| Befehl | Prüft |
|---|---|
| `npm run test:e2e:offline` | Warm-Session: Vision, OCR, BLS-Suche, Getränke, Nicht-Essen (Dev-Server, externe Requests blockiert) |
| `npm run test:e2e:cold-start` | Production-Build: fehlgeschlagener Download, erneuter Versuch, Kaltstart offline mit Suche, Vision und OCR |

## 3. Etiketten (OCR)

Fixtures in `fixtures/` und `fixtures/offline/`. „manuell“ heißt: noch kein Fixture vorhanden.

| ID | Fall | Erwartet | Fehler, wenn |
|---|---|---|---|
| OC-01 | `label-de.png` | KH 52 g/100 g, bei 100 g **4,3 BE** | KH falsch oder leer ohne Hinweis |
| OC-02 | `label-de-drink-ml.png` | 10,6 g/100 ml, Mengen in ml | Werte als g/100 g gedeutet |
| OC-03 | `label-de-tilted.png`; kontrastarm oder gekrümmt: manuell | KH korrekt **oder** leer mit Hinweis | Falscher KH-Wert ohne Hinweis |
| OC-04 | `label-de-ingredients-only.png` | KH leer, manuelle Eingabe möglich | Irgendein KH- oder BE-Wert vorbefüllt |
| OC-05 | Zucker > KH: manuell | Hinweis; BE aus KH, nicht aus Zucker | Kein Hinweis |
| OC-06 | `label-ru.png`, `label-ru-sefir.png` mit „Kyrillische Etiketten (RU)“ an | Werte pro 100 g erkannt | Falscher Wert ohne Hinweis |
| OC-07 | Unbekannter Barcode im Flugmodus: manuell | Kein Warten auf Produktdaten, Etikett oder Foto bleibt nutzbar | Sheet hängt |

## 4. Lebensmittelfotos (Vision)

Immer gilt: keine Prozentzahlen, gleiche Menge ergibt gleiche BE, Sheet per `Escape` schließbar, nie ein BE-Wert ohne Auswahl.

| ID | Fall | Erwartet |
|---|---|---|
| V-01 | `apple.jpg` | Apfel in den Top 3; Mittel (150 g) = **1,4 BE** |
| V-02 | `banana.jpg`, `pretzel.jpg`, `chocolate.jpg` | Banane, Brezel, Praline in den Top 3 |
| V-03 | `kaki.jpg`, `lemon.jpg` | Kaki, Zitrone in den Top 3 |
| V-04 | `nonfood-mug.jpg`, `nonfood-desk-mug.png` | „Kein Lebensmittel erkannt“, manuelle Suche erreichbar |
| V-05 | Lebensmittel in der Hand, unruhiger Hintergrund: manuell | Zielobjekt in den Top 3 |
| V-06 | Verpackung ohne lesbare Tabelle: manuell | Vorschläge oder Hinweis wie OC-04 |

## 5. Checkliste auf echten Geräten

iPhone (Safari, Home-Bildschirm) und Android (Chrome, installiert), jeweils Flugmodus an und WLAN aus.

| # | Schritt | iPhone | Android |
|---|---|---|---|
| F-01 | Online: „Offline bereitmachen“ bis „Offline bereit“ | ☐ | ☐ |
| F-02 | Flugmodus ohne Neustart: V-01 und OC-01 | ☐ | ☐ |
| F-03 | App schließen, im Flugmodus neu öffnen: Vision, OCR, Suche | ☐ | ☐ |
| F-04 | Suche „Kacki“ findet Kaki, „Pumpernickel“ wird gefunden | ☐ | ☐ |
| F-05 | Barcode OC-07, einmal bekannt, einmal unbekannt | ☐ | ☐ |
| F-06 | Live-Kamera: ruhige Vorschläge, kein Absturz über 5 Minuten | ☐ | ☐ |
| F-07 | Nach App-Update online: F-03 wiederholen | ☐ | ☐ |
| F-08 | Nach mehr als 7 Tagen Pause: „Offline bereit“ noch da? | ☐ | ☐ |

**Abnahme:** beide automatischen Tests und F-01 bis F-07 auf beiden Plattformen bestanden.
