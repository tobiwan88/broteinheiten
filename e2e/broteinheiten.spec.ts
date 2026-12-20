import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');
const LOCAL_ASSET_RE = /\/(ort|wasm|models)\//;

interface ErrorCollectors {
  pageErrors: string[];
  failedLocalRequests: string[];
}

function attachGlobalGuards(page: Page): ErrorCollectors {
  const collectors: ErrorCollectors = {
    pageErrors: [],
    failedLocalRequests: [],
  };

  page.on('pageerror', (err) => {
    collectors.pageErrors.push(err.message || String(err));
  });

  page.on('requestfailed', (req) => {
    const url = req.url();
    if (!LOCAL_ASSET_RE.test(url)) return;
    const failureText = req.failure()?.errorText ?? 'unknown failure';
    // Ignore benign cancellations triggered by test teardown or navigation.
    if (failureText === 'net::ERR_ABORTED') return;
    collectors.failedLocalRequests.push(`${url} -> ${failureText}`);
  });

  page.on('response', (res) => {
    const url = res.url();
    if (!LOCAL_ASSET_RE.test(url)) return;
    if (res.status() >= 400) {
      collectors.failedLocalRequests.push(`${url} -> HTTP ${res.status()}`);
    }
  });

  return collectors;
}

const errorMap = new WeakMap<Page, ErrorCollectors>();

test.beforeEach(async ({ page }) => {
  errorMap.set(page, attachGlobalGuards(page));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Wie viele BE sind das?' })).toBeVisible();
});

test.afterEach(async ({ page }) => {
  const collectors = errorMap.get(page);
  if (!collectors) return;
  expect(collectors.pageErrors, `Unexpected pageerror(s): ${collectors.pageErrors.join(' | ')}`).toEqual([]);
  expect(
    collectors.failedLocalRequests,
    `Failed local asset request(s): ${collectors.failedLocalRequests.join(' | ')}`
  ).toEqual([]);
});

test('1. Food-Vision End-to-End: Apfel & Banane über MobileCLIP2-S0 WASM', async ({ page }) => {
  test.setTimeout(180_000);

  // Modus "Loses Essen" wählen
  await page.getByRole('radio', { name: 'Loses Essen' }).click();
  await expect(page.getByRole('radio', { name: 'Loses Essen' })).toHaveAttribute('aria-checked', 'true');

  // Apfel-Foto hochladen
  const libraryInput = page.getByLabel('Foto aus Mediathek wählen');
  await libraryInput.setInputFiles(path.join(FIXTURES_DIR, 'apple.jpg'));

  // Warten auf Abschluss der echten MobileCLIP2-S0 WASM-Inferenz
  await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({ timeout: 150_000 });

  // Apfel muss in den Top-3-Vorschlägen erscheinen
  const appleCards = page.locator('.candidate-card');
  await expect(appleCards).toHaveCount(3);
  const appleTop3Names = (await appleCards.locator('.candidate-name').allTextContents()).map((s) => s.trim());
  expect(appleTop3Names, `Top-3 für apple.jpg waren: ${appleTop3Names.join(', ')}`).toContain('Apfel');

  // Apfel auswählen → Schritt 3 („Ergebnis“)
  await appleCards.filter({ hasText: 'Apfel' }).first().click();
  await expect(page.getByLabel('Schritt 3: Ergebnis bestätigen')).toBeVisible();
  await expect(page.locator('.hero-be-unit')).toHaveText('BE');
  // Standard-Portion Mittel (150 g × 11,4 g/100 g = 17,1 g KH → 1,4 BE)
  await expect(page.locator('.hero-be-value')).toHaveText('1,4');
  await expect(page.locator('.hero-be-sub')).toContainText('17,1 g Kohlenhydrate');

  // Portion "Groß" wählen (200 g × 11,4 g/100 g = 22,8 g KH → 1,9 BE)
  await page.getByRole('radio', { name: /Groß/ }).click();
  await expect(page.locator('.hero-be-value')).toHaveText('1,9');
  await expect(page.locator('.hero-be-sub')).toContainText('22,8 g Kohlenhydrate');

  // Zur Mahlzeit hinzufügen & Summenleiste prüfen
  await page.getByRole('button', { name: 'Zur Mahlzeit hinzufügen' }).click();
  const mealBar = page.locator('.meal-bar');
  await expect(mealBar).toBeVisible();
  await expect(mealBar).toContainText('1,9 BE');
  await expect(mealBar).toContainText('1 Teil');

  // Zweiter Durchlauf: Banane im Modus "Loses Essen" (warmes Modell!)
  await page.getByRole('radio', { name: 'Loses Essen' }).click();
  await page.getByLabel('Foto aus Mediathek wählen').setInputFiles(path.join(FIXTURES_DIR, 'banana.jpg'));
  await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({ timeout: 60_000 });

  const bananaCards = page.locator('.candidate-card');
  await expect(bananaCards).toHaveCount(3);
  const bananaTop3Names = (await bananaCards.locator('.candidate-name').allTextContents()).map((s) => s.trim());
  expect(bananaTop3Names, `Top-3 für banana.jpg waren: ${bananaTop3Names.join(', ')}`).toContain('Banane');
});

test('2. Deutsche Nährwerttabelle End-to-End: Tesseract.js v7 OCR erkennt 52 g KH', async ({ page }) => {
  test.setTimeout(150_000);

  // Modus "Etikett / Tabelle" wählen
  await page.getByRole('radio', { name: 'Etikett / Tabelle' }).click();
  await expect(page.getByRole('radio', { name: 'Etikett / Tabelle' })).toHaveAttribute('aria-checked', 'true');

  // Gestochen scharfes deutsches Etikett hochladen
  await page.getByLabel('Foto aus Mediathek wählen').setInputFiles(path.join(FIXTURES_DIR, 'label-de.png'));

  // Warten auf Abschluss der echten OCR
  await expect(
    page.getByRole('heading', { name: /Nährwerte erkannt|Tabelle nicht eindeutig/ })
  ).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('heading', { name: 'Nährwerte erkannt' })).toBeVisible();

  // Prüfe, dass 52 g KH / 100 g erkannt wurden
  const khTile = page.locator('.stat-tile.highlight .stat-tile-value');
  await expect(khTile).toContainText('52');
  const khInput = page.getByLabel('Kohlenhydrate pro 100 g');
  await expect(khInput).toHaveValue(/^52([.,]0)?$/);

  // Weiter zu Schritt 3 und deterministische BE-Berechnung bestätigen (52 g / 12 = 4,3 BE)
  await page.getByRole('button', { name: /Portion & BE (wählen|bestätigen)/ }).click();
  await expect(page.getByLabel('Schritt 3: Ergebnis bestätigen')).toBeVisible();
  await expect(page.locator('.hero-be-value')).toHaveText('4,3');
  await expect(page.locator('.hero-be-unit')).toHaveText('BE');
  await expect(page.locator('.hero-be-sub')).toContainText('52,0 g Kohlenhydrate');
});

test('3. Regional-Paket „Osteuropa / Russisch“ & Praline-Varianten-Rückfragen', async ({ page }) => {
  // Kompakte Paket-Chips prüfen (ohne starre Anzahlen) & einmal umschalten
  const auswaertsChip = page.getByRole('button', { name: /Zu Gast \/ Auswärts/ });
  await expect(auswaertsChip).toHaveAttribute('aria-pressed', 'true');

  const regionChip = page.getByRole('button', { name: /Osteuropa/ });
  await expect(regionChip).toHaveAttribute('aria-pressed', 'true');

  await regionChip.click();
  await expect(regionChip).toHaveAttribute('aria-pressed', 'false');

  await regionChip.click();
  await expect(regionChip).toHaveAttribute('aria-pressed', 'true');

  // Quick-Pick "Praline" öffnen
  await page.getByRole('button', { name: /Oder ohne Foto testen/ }).click();
  await page.locator('.quick-pick-card').filter({ hasText: 'Praline' }).click();

  await expect(page.getByLabel('Schritt 3: Ergebnis bestätigen')).toBeVisible();
  await expect(page.getByText('Welche Füllung hat die Praline?')).toBeVisible();

  // Variante Marzipan (50,0 g KH / 100 g → 13 g = 6,5 g KH → 0,5 BE)
  const marzipanBtn = page.getByRole('radio', { name: /Marzipan/ });
  const nougatBtn = page.getByRole('radio', { name: /Nougat/ });
  const trueffelBtn = page.getByRole('radio', { name: /Trüffel \/ Ganache/ });

  await marzipanBtn.click();
  await expect(page.locator('.badge-teal', { hasText: '50,0 g / 100 g' })).toBeVisible();
  await expect(page.locator('.hero-be-sub')).toContainText('6,5 g Kohlenhydrate');
  await expect(page.locator('.hero-be-value')).toHaveText('0,5');

  // Wechsel zu Nougat (49,0 g KH / 100 g → 13 g = 6,4 g KH)
  await nougatBtn.click();
  await expect(page.locator('.badge-teal', { hasText: '49,0 g / 100 g' })).toBeVisible();
  await expect(page.locator('.hero-be-sub')).toContainText('6,4 g Kohlenhydrate');

  // Wechsel zu Trüffel / Ganache (38,0 g KH / 100 g → 13 g = 4,9 g KH → 0,4 BE)
  await trueffelBtn.click();
  await expect(page.locator('.badge-teal', { hasText: '38,0 g / 100 g' })).toBeVisible();
  await expect(page.locator('.hero-be-sub')).toContainText('4,9 g Kohlenhydrate');
  await expect(page.locator('.hero-be-value')).toHaveText('0,4');
});

test('4. Live-Webcam-Sucher & Labor-Panel (Benchmarks & Cache-Status)', async ({ page, browserName }) => {
  test.setTimeout(150_000);

  if (browserName === 'chromium') {
    // Live-Webcam öffnen (Fake-Media-Stream aktiv)
    await page.getByRole('button', { name: 'Essen fotografieren' }).click();
    const video = page.locator('video.webcam-video');
    await expect(video).toBeVisible();
    await expect(page.getByText('Kamera nicht verfügbar')).toHaveCount(0);

    // Warten bis der Live-Stream echte Frames liefert (videoWidth > 0)
    await expect
      .poll(async () => video.evaluate((el: HTMLVideoElement) => el.videoWidth), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);

    // Live-Erkennung ist standardmäßig aktiv und liefert echte Top-3-Kandidaten + Latenz
    const liveToggle = page.getByRole('button', { name: /Live-Erkennung/ });
    await expect(liveToggle).toHaveAttribute('aria-pressed', 'true');
    const livePills = page.locator('.live-pill');
    await expect(livePills).toHaveCount(3, { timeout: 150_000 });
    await expect(page.locator('.live-ms')).toContainText(/\d+\s*ms/);
    await expect(page.locator('.live-status')).toHaveCount(0);

    const captureBtn = page.getByRole('button', { name: /Auslösen & prüfen/ });
    await expect(captureBtn).toBeEnabled();
    await captureBtn.click();

    // Foto wurde aufgenommen und Schritt 2 geöffnet
    await expect(page.getByLabel('Schritt 2: Vorschläge')).toBeVisible();
    await expect(page.locator('.photo-preview-title')).toContainText(/kamera-.*\.jpg/i);

    // Warten bis die Analyse (inkl. Benchmark-Aufzeichnung) abgeschlossen ist
    await expect(page.locator('.photo-preview-sub')).toContainText(/\d+\s*ms/, {
      timeout: 150_000,
    });
  } else {
    // Fallback für Browser ohne Fake-Video-Device (z. B. WebKit headless):
    // Kurzes Foto aus Mediathek analysieren, damit ein echter Benchmark entsteht.
    await page.getByRole('radio', { name: 'Loses Essen' }).click();
    await page.getByLabel('Foto aus Mediathek wählen').setInputFiles(path.join(FIXTURES_DIR, 'apple.jpg'));
    await expect(page.locator('.photo-preview-sub')).toContainText(/\d+\s*ms/, {
      timeout: 150_000,
    });
  }

  // Labor-Panel öffnen und Benchmarks + Cache-Status prüfen
  await page.getByRole('button', { name: 'Labor und Diagnose öffnen' }).click();
  const dialog = page.getByRole('dialog', { name: /Labor & Diagnose/ });
  await expect(dialog).toBeVisible();

  // Cache-Status geladen & ohne Fehler
  const cacheRow = dialog.locator('.diag-kv').filter({ hasText: 'Modell-Cache' });
  await expect(cacheRow).toBeVisible();
  await expect(cacheRow.locator('.diag-kv-val')).not.toHaveText('Lade…');
  await expect(cacheRow.locator('.diag-kv-val')).toContainText(/OPFS|Cache API|Keiner/);

  // Performance Spans wurden erfasst & angezeigt
  await expect(dialog.getByRole('heading', { name: 'Performance Spans' })).toBeVisible();
  const spansTable = dialog.locator('.spans-table tbody');
  await expect(spansTable.locator('tr').first()).toContainText(/\d+\s*ms/);
  if (browserName === 'chromium') {
    await expect(spansTable).toContainText('vision.live');
  }
  await expect(spansTable).toContainText(/pipeline\./);

  // Mindestens ein echter Benchmark-Lauf aufgezeichnet
  await expect(dialog.getByText(/Benchmark-Historie \([1-9]\d*\)/)).toBeVisible();
  const firstBench = dialog.locator('.bench-card').first();
  await expect(firstBench).toBeVisible();
  await expect(firstBench).toContainText(/Gesamt:\s*\d+\s*ms/);
  await expect(firstBench).not.toContainText('Fehler:');
});

test('5. 1-Tap-Getränke (ml, Normal vs. Zero) & Kategorien-/BLS-4.0-Sheet', async ({ page }) => {
  // 1-Tap "Getränk" öffnen
  await page.getByRole('button', { name: /Getränk/ }).click();
  const drinksDialog = page.getByRole('dialog', { name: /Getränk wählen/ });
  await expect(drinksDialog).toBeVisible();

  // Cola / Limonade wählen → Schritt 3 mit ml-Angaben
  await drinksDialog.locator('.browse-row').filter({ hasText: 'Cola / Limonade' }).first().click();
  await expect(page.getByLabel('Schritt 3: Ergebnis bestätigen')).toBeVisible();
  await expect(page.locator('.hero-be-meta')).toContainText('330 ml');
  await expect(page.locator('.hero-be-unit')).toHaveText('BE');
  // Normal (330 ml × 10,6 g/100 ml = 35,0 g KH → 2,9 BE)
  await expect(page.locator('.hero-be-value')).toHaveText('2,9');
  await expect(page.locator('.hero-be-sub')).toContainText('35,0 g Kohlenhydrate');

  // Wechsel zu Zero / Light → 0,0 BE
  await page.getByRole('radio', { name: /Zero \/ Light/ }).click();
  await expect(page.locator('.hero-be-value')).toHaveText('0,0');
  await expect(page.locator('.hero-be-sub')).toContainText('0,0 g Kohlenhydrate');

  // Zurück zu Schritt 1 & "Kategorien & BLS 4.0" öffnen
  await page.getByRole('button', { name: 'Neues Foto' }).click();
  await expect(page.getByRole('heading', { name: 'Wie viele BE sind das?' })).toBeVisible();

  await page.getByRole('button', { name: /Kategorien & BLS 4\.0/ }).click();
  const browseDialog = page.getByRole('dialog', { name: /Kategorien & BLS 4\.0/ });
  await expect(browseDialog).toBeVisible();

  // Auf Tab "BLS 4.0" wechseln und nach einem Hintergrund-Lebensmittel suchen
  await browseDialog.getByRole('tab', { name: /BLS 4\.0/ }).click();
  const searchInput = browseDialog.getByLabel('Lebensmittel oder Getränke suchen');
  await searchInput.fill('Pumpernickel');

  const blsRow = browseDialog.locator('.browse-row').filter({ hasText: 'Pumpernickel' }).first();
  await expect(blsRow).toBeVisible({ timeout: 10_000 });
  await expect(blsRow).toContainText('BLS 4.0');
  await blsRow.click();

  // Schritt 3 zeigt deterministische BE-Anzeige (50 g × 37,5 g/100 g = 18,8 g KH → 1,6 BE)
  await expect(page.getByLabel('Schritt 3: Ergebnis bestätigen')).toBeVisible();
  await expect(page.locator('.hero-be-unit')).toHaveText('BE');
  await expect(page.locator('.hero-be-value')).toHaveText('1,6');
  await expect(page.locator('.hero-be-sub')).toContainText('18,8 g Kohlenhydrate');
});

test('6. SvelteKit Health-Endpoint antwortet sauber', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.ok()).toBe(true);
  const body = await res.json();
  expect(body).toMatchObject({
    ok: true,
    runtime: 'sveltekit',
  });
});
