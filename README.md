<img src="assets/icon.svg" width="64" height="64" alt="">

# Broteinheiten (iOS Safari / PWA Prototyp)

Lokale Web-App / PWA zur schnellen **BE/KE-Einschätzung** für Menschen mit Diabetes im direkten 3-Schritte-Flow: **Bild → Vorschläge → Bestätigung („So viele BE sind es“)**.

## Schnellstart
```bash
npm install
npm run dev          # http://localhost:5173
```

## Qualitäts- & Test-Checks
```bash
npm run lint         # ESLint (inkl. TDZ- & React-Hooks-Regeln)
npm run typecheck    # TypeScript strict
npm run test         # Vitest Unit-Tests (BE-Rechner, DE/EN/RU Nährwert-Parser)
npm run test:e2e     # Playwright E2E (Chrome + WebKit/Safari mit echten Food-Fotos & OCR)
npm run build        # Production PWA Build
```

## Dokumentation
- **Für Code-Agenten & Entwickler:** [AGENTS.md](AGENTS.md)
- **iOS Safari & Browser-ML Machbarkeit:** [docs/RESEARCH.md](docs/RESEARCH.md)
- **Deutsche Diabetes-Datenbanken (BLS 4.0) & SQLite:** [docs/research-diabetes-db.md](docs/research-diabetes-db.md)
- **Alltag & „Zu Gast in Deutschland“-Katalog:** [docs/research-de-alltag-gast.md](docs/research-de-alltag-gast.md)
