import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

const LOCAL_ASSET_PREFIXES = ['/ort/', '/wasm/', '/models/'];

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
    const failureText = req.failure()?.errorText ?? '';
    if (failureText.includes('ERR_ABORTED') || failureText.toLowerCase().includes('cancelled')) {
      return;
    }
    const url = req.url();
    if (LOCAL_ASSET_PREFIXES.some((prefix) => url.includes(prefix))) {
      collectors.failedLocalRequests.push(`${req.method()} ${url} -> ${failureText || 'failed'}`);
    }
  });

  page.on('response', (res) => {
    const url = res.url();
    if (LOCAL_ASSET_PREFIXES.some((prefix) => url.includes(prefix)) && res.status() >= 400) {
      collectors.failedLocalRequests.push(`${res.status()} ${url}`);
    }
  });

  return collectors;
}

const errorMap = new WeakMap<Page, ErrorCollectors>();

test.beforeEach(async ({ page }) => {
  errorMap.set(page, attachGlobalGuards(page));
  await page.goto('/');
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

test('1. Food-Vision End-to-End (Auto-Mode): Apfel & Banane über MobileCLIP2-S0 WASM', async ({ page }) => {
  test.setTimeout(180_000);

  // Apfel-Foto über TopOverlay hochladen (Auto-Modus erkennt loses Essen über Anchor!)
  await page.locator('input[type="file"][aria-label="Foto aus Mediathek wählen"]').first().setInputFiles(path.join(FIXTURES_DIR, 'apple.jpg'));

  // Warten auf Abschluss der echten MobileCLIP2-S0 WASM-Inferenz
  await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({ timeout: 150_000 });

  // Apfel muss in den Top-3-Vorschlägen erscheinen (und KEINE Prozentzahlen!)
  const appleCards = page.locator('.candidate-card');
  await expect(appleCards).toHaveCount(3);
  const appleTop3Names = (await appleCards.locator('.candidate-name').allTextContents()).map((s) => s.trim());
  expect(appleTop3Names, `Top-3 für apple.jpg waren: ${appleTop3Names.join(', ')}`).toContain('Apfel');
  await expect(appleCards.first()).not.toContainText('%');

  // Apfel auswählen → ResultSheet
  await appleCards.filter({ hasText: 'Apfel' }).first().click();
  await expect(page.locator('.hero-be-unit')).toHaveText('BE');
  // Standard-Portion Mittel (150 g × 11,4 g/100 g = 17,1 g KH → 1,4 BE)
  await expect(page.locator('.hero-be-value')).toHaveText('1,4');
  await expect(page.locator('.hero-be-sub')).toContainText('17,1 g Kohlenhydrate');

  // Portion "Groß" wählen (200 g × 11,4 g/100 g = 22,8 g KH → 1,9 BE)
  await page.getByRole('radio', { name: /Groß/ }).click();
  await expect(page.locator('.hero-be-value')).toHaveText('1,9');
  await expect(page.locator('.hero-be-sub')).toContainText('22,8 g Kohlenhydrate');

  // Bestätigen → springt direkt zurück zur Kamera & zeigt die schwebende Mahlzeit-Pill
  await page.getByRole('button', { name: /Bestätigen · ~1,9 BE/ }).click();
  await expect(page.locator('.camera-meal-pill')).toContainText(/Mahlzeit · ~1,9 BE \(1 Teil\)/);

  // Direkt nächstes Foto (Banane) hochladen (warmes Modell!)
  await page.locator('input[type="file"][aria-label="Foto aus Mediathek wählen"]').first().setInputFiles(path.join(FIXTURES_DIR, 'banana.jpg'));
  await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({ timeout: 60_000 });

  const bananaCards = page.locator('.candidate-card');
  await expect(bananaCards).toHaveCount(3);
  const bananaTop3Names = (await bananaCards.locator('.candidate-name').allTextContents()).map((s) => s.trim());
  expect(bananaTop3Names, `Top-3 für banana.jpg waren: ${bananaTop3Names.join(', ')}`).toContain('Banane');
});

test('2. Deutsche Nährwerttabelle End-to-End (Auto-Mode): Tesseract.js v7 OCR erkennt 52 g KH', async ({ page }) => {
  test.setTimeout(150_000);

  // Gestochen scharfes deutsches Etikett hochladen (Auto-Precheck routet direkt zu OCR!)
  await page.locator('input[type="file"][aria-label="Foto aus Mediathek wählen"]').first().setInputFiles(path.join(FIXTURES_DIR, 'label-de.png'));

  // Warten auf Abschluss der echten OCR
  await expect(page.getByRole('heading', { name: 'Nährwerte erkannt' })).toBeVisible({ timeout: 120_000 });

  // Prüfe, dass 52 g KH / 100 g erkannt wurden
  const khTile = page.locator('.stat-tile.highlight');
  await expect(khTile).toContainText('52');
  const khInput = page.getByLabel('Kohlenhydrate pro 100 g');
  await expect(khInput).toHaveValue(/^52([.,]0)?$/);

  // Das Etikett nennt keine Portion: ohne gewählte Menge weder BE-Wert noch Bestätigung
  await page.getByRole('button', { name: /Portion & BE wählen/ }).click();
  await expect(page.locator('.hero-be-value')).toHaveText('–');
  await expect(page.locator('.hero-be-sub')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();

  // 100 g × 52 g/100 g = 52 g KH → 52 / 12 = 4,3 BE
  await page.getByRole('radio', { name: '100 g', exact: true }).click();
  await expect(page.locator('.hero-be-value')).toHaveText('4,3');
  await expect(page.locator('.hero-be-unit')).toHaveText('BE');
  await expect(page.locator('.hero-be-sub')).toContainText('52,0 g Kohlenhydrate');
});

test('3. Praline-Varianten-Rückfragen & Fuzzy-Tippfehler-Suche (Kacki -> Kaki)', async ({ page }) => {
  // Suche öffnen und Praline per Suche wählen
  await page.getByRole('button', { name: 'Suche', exact: true }).click();
  const browseDialog = page.getByRole('dialog', { name: 'Lebensmittel suchen' });
  await expect(browseDialog).toBeVisible();

  // Tippfehler-Test: "Kacki" findet "Kaki / Sharon"
  const searchInput = browseDialog.getByRole('searchbox');
  await searchInput.fill('Kacki');
  await expect(browseDialog.locator('.browse-row').filter({ hasText: 'Kaki / Sharon' }).first()).toBeVisible();

  // Praline suchen & öffnen
  await searchInput.fill('Praline');
  await browseDialog.locator('.browse-row').filter({ hasText: 'Praline' }).first().click();

  await expect(page.getByText('Welche Füllung hat die Praline?')).toBeVisible();

  // Variante Marzipan (50,0 g KH / 100 g → 13 g = 6,5 g KH → 0,5 BE)
  await page.getByRole('radio', { name: /Marzipan/ }).click();
  await expect(page.locator('.hero-be-sub')).toContainText('6,5 g Kohlenhydrate');
  await expect(page.locator('.hero-be-value')).toHaveText('0,5');

  // Wechsel zu Nougat (49,0 g KH / 100 g → 13 g = 6,4 g KH)
  await page.getByRole('radio', { name: /Nougat/ }).click();
  await expect(page.locator('.hero-be-sub')).toContainText('6,4 g Kohlenhydrate');

  // Wechsel zu Trüffel / Ganache (38,0 g KH / 100 g → 13 g = 4,9 g KH → 0,4 BE)
  await page.getByRole('radio', { name: /Trüffel \/ Ganache/ }).click();
  await expect(page.locator('.hero-be-sub')).toContainText('4,9 g Kohlenhydrate');
  await expect(page.locator('.hero-be-value')).toHaveText('0,4');
});

test('4. Fullscreen-Live-Kamera, Live-Pills & Labor-Panel (Spans & Cache)', async ({ page, browserName }) => {
  test.setTimeout(150_000);

  if (browserName === 'chromium') {
    // Fullscreen-Kamera startet automatisch beim Laden der App
    const video = page.locator('video');
    await expect(video).toBeVisible();

    await expect
      .poll(async () => video.evaluate((el: HTMLVideoElement) => el.videoWidth), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);

    // Live-Erkennung läuft standardmäßig und rendert entweder max. 3 ruhige Glas-Pills ohne %
    // oder bei Nicht-Essen (Fake-Webcam-Testbild) den ruhigen Hinweis „Essen in den Rahmen halten“
    const livePills = page.locator('.live-pill');
    const liveHint = page.locator('.live-hint');
    await expect(livePills.first().or(liveHint)).toBeVisible({ timeout: 150_000 });

    if (await liveHint.isVisible()) {
      await expect(liveHint).toContainText('Essen in den Rahmen halten');
      await expect(liveHint).not.toContainText('%');
      await expect(livePills).toHaveCount(0);
    } else {
      await expect(livePills).toHaveCount(3);
      await expect(livePills.first()).toContainText(/~\d+,\d+\s*(BE|KE)/);
      await expect(livePills.first()).not.toContainText('%');
    }
    await expect(page.locator('.live-status')).toHaveCount(0);

    // Etikett/Barcode-Scan im BottomDock auslösen
    await page.getByRole('button', { name: /Etikett oder Barcode scannen/ }).click();

    // Warten bis Analyse abgeschlossen ist (Vision-Kandidaten, Non-Food-Hinweis oder OCR)
    await expect(
      page.getByRole('heading', {
        name: /Was ist das\?|Kein Lebensmittel erkannt|Nährwerte erkannt|Tabelle nicht eindeutig/,
      })
    ).toBeVisible({ timeout: 150_000 });

    // Sheet schließen und Einstellungen öffnen
    await page.keyboard.press('Escape');
  } else {
    // Fallback für WebKit headless (ohne Fake-Kamera): kurzes Foto analysieren
    await page.locator('input[type="file"][aria-label="Foto aus Mediathek wählen"]').first().setInputFiles(path.join(FIXTURES_DIR, 'apple.jpg'));
    await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({ timeout: 150_000 });
    await page.keyboard.press('Escape');
  }

  // Technische Diagnose liegt in den Einstellungen.
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.locator('.version').click({ clickCount: 5 });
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

test('5. 1-Tap-Getränke (ml, Normal vs. Zero) & BLS-4.0-Sheet', async ({ page }) => {
  // 1-Tap "Getränk" im BottomDock öffnen
  await page.getByRole('button', { name: /Getränk/ }).click();
  const drinksDialog = page.getByRole('dialog', { name: /Getränk wählen/ });
  await expect(drinksDialog).toBeVisible();

  // Cola / Limonade wählen → ResultSheet mit ml-Angaben
  await drinksDialog.locator('.browse-row').filter({ hasText: 'Cola / Limonade' }).first().click();
  await expect(page.locator('.hero-be-sub')).toContainText('ml');

  // Normal (10,6 g KH / 100 ml × 330 ml = 35,0 g KH → 2,9 BE)
  await expect(page.locator('.hero-be-value')).toHaveText('2,9');
  await expect(page.locator('.hero-be-sub')).toContainText('35,0 g Kohlenhydrate');

  // Umschalten auf Zero / Light → 0,0 BE
  await page.getByRole('radio', { name: /Zero \/ Light/ }).click();
  await expect(page.locator('.hero-be-value')).toHaveText('0,0');
  await expect(page.locator('.hero-be-sub')).toContainText('0,0 g Kohlenhydrate');

  // Abbrechen führt zurück zur Getränkeauswahl; von dort zur Kamera und "Suche" öffnen
  await page.getByRole('button', { name: /Abbrechen/ }).click();
  await expect(drinksDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Suche', exact: true }).click();
  const blsDialog = page.getByRole('dialog', { name: 'Lebensmittel suchen' });
  await expect(blsDialog).toBeVisible();

  // Tab "Datenbank" auswählen und nach Pumpernickel suchen
  await blsDialog.getByRole('tab', { name: 'Datenbank' }).click();
  await blsDialog.getByRole('searchbox').fill('Pumpernickel');
  const pumpernickelRow = blsDialog.locator('.browse-row').filter({ hasText: 'Pumpernickel' }).first();
  await expect(pumpernickelRow).toBeVisible();
  await pumpernickelRow.click();

  // ResultSheet zeigt deterministische BE-Berechnung für BLS-Eintrag (50 g × 31,1 g/100 g = 15,55 g → 1,3 BE)
  await expect(page.locator('.hero-be-value')).toHaveText('1,3');
  await expect(page.locator('.hero-be-sub')).toContainText('15,6 g Kohlenhydrate');
});

test('6. SvelteKit Health-Endpoint antwortet sauber', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { ok?: boolean; runtime?: string };
  expect(body.ok).toBe(true);
  expect(body.runtime).toBe('sveltekit');
});
