<img src="static/icon.svg" width="64" height="64" alt="">

# Broteinheiten

Lokale PWA (SvelteKit 3 + Svelte 5) zur schnellen **BE/KE-Einschätzung** für Menschen mit Diabetes im Optic-×-Glas-Design: Live-Kamera mit automatischer Erkennung, Barcode/OCR-Scan, Vorschläge und deterministische Bestätigung (`BE = KH / 12`, `KE = KH / 10`).

## Kommandos
```bash
npm install
npm run dev          # Vite Dev-Server (http://localhost:5173)
npm run check        # svelte-kit sync && svelte-check
npm run lint         # ESLint (TypeScript + Svelte)
npm run test         # Vitest Unit-Tests
npm run test:e2e     # Playwright E2E (Chrome + WebKit)
npm run build        # WASM-Assets + Production-Build
```

## Medizinischer Hinweis
Alle Werte sind Richtwerte und können abweichen. Die App ersetzt keine medizinische Beratung und berechnet keine Insulindosis.

## Dokumentation
- **Code-Guide & Architektur:** [AGENTS.md](AGENTS.md)
- **Architektur- & Research-Archiv:** [docs/RESEARCH.md](docs/RESEARCH.md)
- **Offline-Testplan:** [e2e/OFFLINE-TEST-PLAN.md](e2e/OFFLINE-TEST-PLAN.md)
- **Testbild-Lizenzen:** [e2e/fixtures/README.md](e2e/fixtures/README.md)

## Datenquelle
Lebensmittelsuche: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 — Deutsche Nährstoffdatenbank. Karlsruhe. DOI: [10.25826/Data20251217-134202-0](https://doi.org/10.25826/Data20251217-134202-0), Lizenz [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de).

`static/data/bls4-catalog.json` enthält alle 7.140 Lebensmittel, beschränkt auf Name, verfügbare Kohlenhydrate und Zucker (auf 0,1 g gerundet); Kategorien, Portionsgrößen und Suchwörter sind ergänzt. Neu erzeugen: `BLS_4_0_2025_DE.zip` von [blsdb.de/download](https://blsdb.de/download) entpacken, dann `npm run import:bls4 -- <BLS_4_0_Daten_2025_DE.xlsx>`.
