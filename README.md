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

## Dokumentation
- **Code-Guide & Architektur:** [AGENTS.md](AGENTS.md)
- **Architektur- & Research-Archiv:** [docs/RESEARCH.md](docs/RESEARCH.md)
- **Testbild-Lizenzen:** [e2e/fixtures/README.md](e2e/fixtures/README.md)
