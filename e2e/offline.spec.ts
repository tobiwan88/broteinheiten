import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const OFFLINE_FIXTURES_DIR = path.join(FIXTURES_DIR, 'offline');
const FILE_INPUT_SELECTOR = 'input[type="file"][aria-label="Foto aus Mediathek wählen"]';

interface ErrorCollectors {
	pageErrors: string[];
	failedLocalRequests: string[];
}

interface OfflineGuard {
	blockedExternalUrls: string[];
	restore: () => Promise<void>;
}

const LOCAL_ASSET_PREFIXES = ['/ort/', '/wasm/', '/models/', '/data/', '/tesseract/', '/tessdata/'];

function isLocalHttpUrl(rawUrl: string): boolean {
	try {
		const parsed = new URL(rawUrl);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return true;
		}
		return (
			parsed.protocol === 'http:' &&
			(parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
		);
	} catch {
		return false;
	}
}

const errorMap = new WeakMap<Page, ErrorCollectors>();
const offlineMap = new WeakMap<Page, OfflineGuard>();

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
		const isOfflineNow = offlineMap.has(page);
		if (
			failureText.includes('ERR_ABORTED') ||
			failureText.includes('ERR_INTERNET_DISCONNECTED') ||
			failureText.toLowerCase().includes('cancelled') ||
			// WebKit reports a lost connection only as an internal error
			(isOfflineNow && /ERR_FAILED|WebKit encountered an internal error/.test(failureText))
		) {
			return;
		}
		const url = req.url();
		if (isLocalHttpUrl(url) && LOCAL_ASSET_PREFIXES.some((prefix) => url.includes(prefix))) {
			collectors.failedLocalRequests.push(`${req.method()} ${url} -> ${failureText || 'failed'}`);
		}
	});

	page.on('response', (res) => {
		const url = res.url();
		if (
			isLocalHttpUrl(url) &&
			LOCAL_ASSET_PREFIXES.some((prefix) => url.includes(prefix)) &&
			res.status() >= 400
		) {
			collectors.failedLocalRequests.push(`${res.status()} ${url}`);
		}
	});

	return collectors;
}

/**
 * Strikte Offline-Simulation:
 * 1. Schaltet den Playwright BrowserContext offline (`setOffline(true)`).
 * 2. Blockiert zusätzlich jeden Request außerhalb von `http://127.0.0.1:*` / `http://localhost:*`
 *    sofort mit `route.abort('internetdisconnected')` und protokolliert ihn transparent.
 */
async function goStrictlyOffline(page: Page, context: BrowserContext): Promise<OfflineGuard> {
	const blockedExternalUrls: string[] = [];

	const handler = async (route: Parameters<Parameters<Page['route']>[1]>[0]) => {
		const url = route.request().url();
		if (isLocalHttpUrl(url)) {
			await route.continue();
			return;
		}
		blockedExternalUrls.push(url);
		await route.abort('internetdisconnected');
	};

	const guard: OfflineGuard = {
		blockedExternalUrls,
		restore: async () => {
			offlineMap.delete(page);
			await context.setOffline(false);
			await page.unroute('**/*', handler);
		},
	};

	await page.route('**/*', handler);
	offlineMap.set(page, guard);
	await context.setOffline(true);

	return guard;
}

function parseDeNumber(text: string): number {
	return Number(text.trim().replace(',', '.'));
}

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

async function uploadFixture(page: Page, filePath: string): Promise<void> {
	await page.locator(FILE_INPUT_SELECTOR).first().setInputFiles(filePath);
}

test.beforeEach(async ({ page }) => {
	errorMap.set(page, attachGlobalGuards(page));
	await page.goto('/');
});

test.afterEach(async ({ page }, testInfo) => {
	const offline = offlineMap.get(page);
	if (offline) {
		await testInfo.attach('blocked-external-urls.json', {
			body: JSON.stringify(offline.blockedExternalUrls, null, 2),
			contentType: 'application/json',
		});
		if (offline.blockedExternalUrls.length > 0) {
			console.log(
				`[offline] ${testInfo.title} — blockierte externe URLs (${offline.blockedExternalUrls.length}):`,
				offline.blockedExternalUrls
			);
		}
		await offline.restore();
		offlineMap.delete(page);
	}

	const collectors = errorMap.get(page);
	if (!collectors) return;
	expect(
		collectors.pageErrors,
		`Unexpected pageerror(s): ${collectors.pageErrors.join(' | ')}`
	).toEqual([]);
	expect(
		collectors.failedLocalRequests,
		`Failed local asset request(s): ${collectors.failedLocalRequests.join(' | ')}`
	).toEqual([]);
});

test('1. Offline Food-Vision nach Warmup: Banane, Brezel, Praline (+ Kaki, Zitrone)', async ({
	page,
	context,
}) => {
	test.setTimeout(240_000);

	// 1. Online-Warmup: MobileCLIP2-S0 einmal über apple.jpg in OPFS/Worker-Cache laden
	await uploadFixture(page, path.join(FIXTURES_DIR, 'apple.jpg'));
	await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
		timeout: 150_000,
	});
	const appleTop3 = (await page.locator('.candidate-card .candidate-name').allTextContents()).map(
		(s) => s.trim()
	);
	expect(appleTop3, `Online-Warmup Top-3 für apple.jpg: ${appleTop3.join(', ')}`).toContain('Apfel');

	// 2. Strikten Offline-Modus aktivieren
	const offline = await goStrictlyOffline(page, context);
	offlineMap.set(page, offline);

	// 3. Offline: Banane erkennen + deterministische BE-Berechnung im ResultSheet
	await uploadFixture(page, path.join(FIXTURES_DIR, 'banana.jpg'));
	await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
		timeout: 60_000,
	});
	const bananaCards = page.locator('.candidate-card');
	await expect(bananaCards).toHaveCount(3);
	const bananaTop3 = (await bananaCards.locator('.candidate-name').allTextContents()).map((s) =>
		s.trim()
	);
	expect(bananaTop3, `Offline Top-3 für banana.jpg: ${bananaTop3.join(', ')}`).toContain('Banane');
	for (let i = 0; i < 3; i++) {
		await expect(bananaCards.nth(i)).not.toContainText('%');
	}

	await bananaCards.filter({ hasText: 'Banane' }).first().click();
	await expect(page.locator('.hero-be-unit')).toHaveText('BE');
	// Mittel: 120 g × 20,0 g KH/100 g = 24,0 g KH → 2,0 BE
	await expect(page.locator('.hero-be-value')).toHaveText('2,0');
	await expect(page.locator('.hero-be-sub')).toContainText('24,0 g Kohlenhydrate');

	// 4. Offline: Laugenbrezel erkennen + deterministische BE-Berechnung im ResultSheet
	await uploadFixture(page, path.join(FIXTURES_DIR, 'pretzel.jpg'));
	await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
		timeout: 60_000,
	});
	const pretzelCards = page.locator('.candidate-card');
	await expect(pretzelCards).toHaveCount(3);
	const pretzelTop3 = (await pretzelCards.locator('.candidate-name').allTextContents()).map((s) =>
		s.trim()
	);
	expect(pretzelTop3, `Offline Top-3 für pretzel.jpg: ${pretzelTop3.join(', ')}`).toContain(
		'Laugenbrezel'
	);
	for (let i = 0; i < 3; i++) {
		await expect(pretzelCards.nth(i)).not.toContainText('%');
	}

	await pretzelCards.filter({ hasText: 'Laugenbrezel' }).first().click();
	await expect(page.locator('.hero-be-unit')).toHaveText('BE');
	// Mittel: 85 g × 50,0 g KH/100 g = 42,5 g KH → 3,5 BE
	await expect(page.locator('.hero-be-value')).toHaveText('3,5');
	await expect(page.locator('.hero-be-sub')).toContainText('42,5 g Kohlenhydrate');

	// 5. Offline: Praline / Schokolade erkennen
	await uploadFixture(page, path.join(FIXTURES_DIR, 'chocolate.jpg'));
	await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
		timeout: 60_000,
	});
	const chocolateCards = page.locator('.candidate-card');
	await expect(chocolateCards).toHaveCount(3);
	const chocolateTop3 = (await chocolateCards.locator('.candidate-name').allTextContents()).map(
		(s) => s.trim()
	);
	expect(
		chocolateTop3.some((name) => name === 'Praline' || name === 'Stück Schokolade'),
		`Offline Top-3 für chocolate.jpg: ${chocolateTop3.join(', ')}`
	).toBe(true);

	await chocolateCards
		.filter({ hasText: /Praline|Stück Schokolade/ })
		.first()
		.click();
	await expect(page.locator('.hero-be-unit')).toHaveText('BE');
	await expect(page.locator('.hero-be-value')).toHaveText(/^\d+,\d+$/);

	// 6. Optional Offline: Kaki / Sharon (falls Fixture existiert)
	const kakiPath = path.join(OFFLINE_FIXTURES_DIR, 'kaki.jpg');
	if (existsSync(kakiPath)) {
		await uploadFixture(page, kakiPath);
		await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
			timeout: 60_000,
		});
		const kakiCards = page.locator('.candidate-card');
		await expect(kakiCards).toHaveCount(3);
		const kakiTop3 = (await kakiCards.locator('.candidate-name').allTextContents()).map((s) =>
			s.trim()
		);
		expect(kakiTop3, `Offline Top-3 für kaki.jpg: ${kakiTop3.join(', ')}`).toContain(
			'Kaki / Sharon'
		);

		await kakiCards.filter({ hasText: 'Kaki / Sharon' }).first().click();
		await expect(page.locator('.hero-be-unit')).toHaveText('BE');
		// Mittel: 180 g × 16,0 g KH/100 g = 28,8 g KH → 2,4 BE
		await expect(page.locator('.hero-be-value')).toHaveText('2,4');
		await expect(page.locator('.hero-be-sub')).toContainText('28,8 g Kohlenhydrate');
	}

	// 7. Optional Offline: Zitrone (Low-Carb, ~0,2 BE bei Mittel-Portion)
	const lemonPath = path.join(OFFLINE_FIXTURES_DIR, 'lemon.jpg');
	if (existsSync(lemonPath)) {
		await uploadFixture(page, lemonPath);
		await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
			timeout: 60_000,
		});
		const lemonCards = page.locator('.candidate-card');
		await expect(lemonCards).toHaveCount(3);
		const lemonTop3 = (await lemonCards.locator('.candidate-name').allTextContents()).map(
			(s) => s.trim()
		);
		expect(lemonTop3, `Offline Top-3 für lemon.jpg: ${lemonTop3.join(', ')}`).toContain(
			'Zitrone'
		);
		for (let i = 0; i < 3; i++) {
			await expect(lemonCards.nth(i)).not.toContainText('%');
		}

		await lemonCards.filter({ hasText: 'Zitrone' }).first().click();
		await expect(page.locator('.hero-be-unit')).toHaveText('BE');
		// Mittel: 85 g × 3,2 g KH/100 g = 2,7 g KH → 0,2 BE (Low-Carb)
		await expect(page.locator('.hero-be-value')).toHaveText('0,2');
		await expect(page.locator('.hero-be-sub')).toContainText('2,7 g Kohlenhydrate');
	}

	// Bestätigen aus dem letzten ResultSheet → Mahlzeit-Pill erscheint offline
	const lastBeText = (await page.locator('.hero-be-value').textContent())?.trim() ?? '';
	await page.getByRole('button', { name: new RegExp(`Bestätigen · ~${lastBeText} BE`) }).click();
	await expect(page.locator('.camera-meal-pill')).toContainText(
		`Mahlzeit · ~${lastBeText} BE (1 Teil)`
	);
});

test('2. Offline Etiketten & Inhaltsangaben (OCR)', async ({ page, context }) => {
	test.setTimeout(240_000);

	// 1. Online-Warmup: Tesseract.js v7 (deu+eng) einmal über label-de.png laden
	await uploadFixture(page, path.join(FIXTURES_DIR, 'label-de.png'));
	await expect(page.getByRole('heading', { name: 'Nährwerte erkannt' })).toBeVisible({
		timeout: 120_000,
	});
	await expect(page.locator('.stat-tile.highlight')).toContainText('52');
	await expect(page.locator('#suggestions-kh-input')).toHaveValue(/^52([.,]0)?$/);

	// 2. Strikten Offline-Modus aktivieren (Sheet bleibt offen → Live-Vision startet nicht dazwischen)
	const offline = await goStrictlyOffline(page, context);
	offlineMap.set(page, offline);

	// 3. Offline: label-de.png erneut prüfen → warmes OCR + 4,3 BE im ResultSheet
	await uploadFixture(page, path.join(FIXTURES_DIR, 'label-de.png'));
	await expect(page.getByRole('heading', { name: 'Nährwerte erkannt' })).toBeVisible({
		timeout: 60_000,
	});
	await expect(page.locator('.stat-tile.highlight')).toContainText('52');
	await expect(page.locator('#suggestions-kh-input')).toHaveValue(/^52([.,]0)?$/);

	// Keine Portion auf dem Etikett: Die Menge muss gewählt werden (100 g → 52 g KH → 4,3 BE)
	await page.getByRole('button', { name: /Portion & BE wählen/ }).click();
	await expect(page.locator('.hero-be-value')).toHaveText('–');
	await page.getByRole('radio', { name: '100 g', exact: true }).click();
	await expect(page.locator('.hero-be-value')).toHaveText('4,3');
	await expect(page.locator('.hero-be-unit')).toHaveText('BE');
	await expect(page.locator('.hero-be-sub')).toContainText('52,0 g Kohlenhydrate');

	// 4. Optional Offline: Deutsches Getränke-Etikett (10,6 g KH / 100 ml)
	const drinkLabelPath = path.join(OFFLINE_FIXTURES_DIR, 'label-de-drink-ml.png');
	if (existsSync(drinkLabelPath)) {
		await uploadFixture(page, drinkLabelPath);
		await expect(page.getByRole('heading', { name: 'Nährwerte erkannt' })).toBeVisible({
			timeout: 60_000,
		});
		const khTile = page.locator('.stat-tile.highlight');
		await expect(khTile).toContainText('100 ml');
		await expect(khTile).toContainText('10,6');
		await expect(page.locator('#suggestions-kh-input')).toHaveValue(/^10[.,]6$/);
		await expect(page.locator('.edit-kh-unit')).toContainText('100 ml');

		await page.getByRole('button', { name: /Portion & BE wählen/ }).click();
		await expect(page.locator('.kh-meta')).toContainText('10,6 g KH / 100 ml');
		await expect(page.locator('.hero-be-unit')).toHaveText('BE');
		await expect(page.locator('.hero-be-value')).toHaveText('–');
		await page.getByRole('radio', { name: '200 ml', exact: true }).click();

		const subText = (await page.locator('.hero-be-sub').textContent()) ?? '';
		expect(subText, `ResultSheet muss ml anzeigen, erhielt: "${subText}"`).toContain('ml');
		const match = subText.match(/([\d,]+)\s*g Kohlenhydrate\s*·\s*(\d+)\s*ml/);
		expect(match, `Unerwartetes Format in hero-be-sub: "${subText}"`).not.toBeNull();
		const displayedKh = parseDeNumber(match?.[1] ?? '0');
		const displayedMl = Number(match?.[2] ?? '0');
		expect(displayedKh).toBe(round1((displayedMl * 10.6) / 100));
		const displayedBe = parseDeNumber((await page.locator('.hero-be-value').textContent()) ?? '0');
		expect(displayedBe).toBe(round1(displayedKh / 12));
	}

	// 5. Optional Offline: Reine Zutatenliste ohne Nährwerttabelle → keine Fantasie-KH!
	const ingredientsOnlyPath = path.join(OFFLINE_FIXTURES_DIR, 'label-de-ingredients-only.png');
	if (existsSync(ingredientsOnlyPath)) {
		await uploadFixture(page, ingredientsOnlyPath);
		await expect(
			page.getByRole('heading', { name: /Tabelle nicht eindeutig|Nährwerte erkannt/ })
		).toBeVisible({ timeout: 60_000 });

		const headingText =
			(await page.getByRole('heading', { name: /Tabelle nicht eindeutig|Nährwerte erkannt/ }).textContent())?.trim() ??
			'';
		const khInputValue = (await page.locator('#suggestions-kh-input').inputValue()).trim();

		expect(
			headingText === 'Tabelle nicht eindeutig' || khInputValue === '',
			`Reine Zutatenliste darf keine Fantasie-KH erzeugen (Heading="${headingText}", KH="${khInputValue}")`
		).toBe(true);

		if (headingText === 'Tabelle nicht eindeutig') {
			await expect(page.locator('#suggestions-kh-input')).toHaveValue('');
			await expect(page.getByRole('button', { name: /Portion & BE wählen/ })).toBeDisabled();
		}
	}

	// 6. Optional Offline: ~5° gedrehtes, kontrastärmeres Etikett (64,2 g KH)
	// Akzeptanz (OFFLINE-TEST-PLAN): sauber erkanntes 64,2 ODER klare Warnung /
	// „Tabelle nicht eindeutig" mit leerem KH-Feld — niemals ein falscher Fantasie-KH-Wert!
	const tiltedPath = path.join(OFFLINE_FIXTURES_DIR, 'label-de-tilted.png');
	if (existsSync(tiltedPath)) {
		await uploadFixture(page, tiltedPath);
		await expect(
			page.getByRole('heading', { name: /Tabelle nicht eindeutig|Nährwerte erkannt/ })
		).toBeVisible({ timeout: 60_000 });

		const tiltedHeadingText =
			(
				await page
					.getByRole('heading', { name: /Tabelle nicht eindeutig|Nährwerte erkannt/ })
					.textContent()
			)?.trim() ?? '';
		const tiltedKhValue = (await page.locator('#suggestions-kh-input').inputValue()).trim();
		const tiltedWarnings = (
			await page.locator('.ocr-warning-line').allTextContents()
		)
			.map((s) => s.trim())
			.filter(Boolean)
			.join(' ');

		const parsedTiltedKh = Number(tiltedKhValue.replace(',', '.'));
		const recognizedApprox64_2 =
			tiltedKhValue.length > 0 &&
			Number.isFinite(parsedTiltedKh) &&
			Math.abs(parsedTiltedKh - 64.2) <= 0.5;
		const clearWarning =
			tiltedHeadingText === 'Tabelle nicht eindeutig' || tiltedWarnings.length > 0;

		expect(
			recognizedApprox64_2 || (clearWarning && tiltedKhValue === ''),
			`Gedrehtes Etikett muss ~64,2 (±0,5 g) erkennen ODER klar warnen/leer bleiben (Heading="${tiltedHeadingText}", KH="${tiltedKhValue}", Warnungen="${tiltedWarnings}")`
		).toBe(true);

		if (recognizedApprox64_2) {
			await expect(page.locator('.stat-tile.highlight')).toContainText(/6[34][.,]\d/);
		} else {
			await expect(page.locator('#suggestions-kh-input')).toHaveValue('');
		}
	}
});

test('3. Offline BLS 4.0, 1-Tap-Getränke & Tippfehler-Suche (Kacki, Pumpernikel)', async ({
	page,
	context,
}) => {
	// 1. BLS-4.0-Katalog einmal online von localhost (/data/bls4-catalog.json) vorladen
	await page.getByRole('button', { name: 'Suche', exact: true }).click();
	const browseWarmupDialog = page.getByRole('dialog', { name: 'Lebensmittel suchen' });
	await expect(browseWarmupDialog).toBeVisible();
	await browseWarmupDialog.getByRole('tab', { name: 'Datenbank' }).click();
	await expect(browseWarmupDialog.locator('.browse-row').first()).toBeVisible();
	await page.keyboard.press('Escape');

	// 2. Strikten Offline-Modus aktivieren
	const offline = await goStrictlyOffline(page, context);
	offlineMap.set(page, offline);

	// 3. 1-Tap-Getränk offline: Cola / Limonade (Normal vs. Zero) + zur Mahlzeit hinzufügen
	await page.getByRole('button', { name: /Getränk/ }).click();
	const drinksDialog = page.getByRole('dialog', { name: /Getränk wählen/ });
	await expect(drinksDialog).toBeVisible();
	await drinksDialog.locator('.browse-row').filter({ hasText: 'Cola / Limonade' }).first().click();

	await expect(page.locator('.hero-be-sub')).toContainText('ml');
	await expect(page.locator('.hero-be-value')).toHaveText('2,9');
	await expect(page.locator('.hero-be-sub')).toContainText('35,0 g Kohlenhydrate');

	await page.getByRole('radio', { name: /Zero \/ Light/ }).click();
	await expect(page.locator('.hero-be-value')).toHaveText('0,0');
	await expect(page.locator('.hero-be-sub')).toContainText('0,0 g Kohlenhydrate');

	await page.getByRole('radio', { name: /Normal/ }).click();
	await expect(page.locator('.hero-be-value')).toHaveText('2,9');
	await page.getByRole('button', { name: /Bestätigen · ~2,9 BE/ }).click();
	await expect(page.locator('.camera-meal-pill')).toContainText(/Mahlzeit · ~2,9 BE \(1 Teil\)/);

	// 4. Tippfehler-Suche offline: "Kacki" -> "Kaki / Sharon", "Pumpernikel" -> "Pumpernickel"
	await page.getByRole('button', { name: 'Suche', exact: true }).click();
	const browseDialog = page.getByRole('dialog', { name: 'Lebensmittel suchen' });
	await expect(browseDialog).toBeVisible();

	const searchInput = browseDialog.getByRole('searchbox');
	await searchInput.fill('Kacki');
	await expect(
		browseDialog.locator('.browse-row').filter({ hasText: 'Kaki / Sharon' }).first()
	).toBeVisible();

	await searchInput.fill('Pumpernikel');
	const pumpernickelRow = browseDialog
		.locator('.browse-row')
		.filter({ hasText: 'Pumpernickel' })
		.first();
	await expect(pumpernickelRow).toBeVisible();
	await pumpernickelRow.click();

	// Deterministische BE-Berechnung für BLS-Eintrag (50 g × 31,1 g/100 g = 15,55 g → 1,3 BE)
	await expect(page.locator('.hero-be-value')).toHaveText('1,3');
	await expect(page.locator('.hero-be-sub')).toContainText('15,6 g Kohlenhydrate');
	await page.getByRole('button', { name: /Bestätigen · ~1,3 BE/ }).click();

	// 5. Mahlzeit-Sammelkorb offline prüfen (34,98 + 15,55 = 50,53 g KH → 4,2 BE)
	const mealPill = page.locator('.camera-meal-pill');
	await expect(mealPill).toContainText(/Mahlzeit · ~4,2 BE \(2 Teile\)/);
	await mealPill.click();

	const mealDialog = page.getByRole('dialog', { name: 'Mahlzeit' });
	await expect(mealDialog).toBeVisible();
	await expect(mealDialog.locator('.total-number')).toHaveText('4,2');
	await expect(mealDialog.locator('.total-meta')).toContainText('50,5 g KH');
	await expect(mealDialog.locator('.entry-row')).toHaveCount(2);
	await expect(mealDialog).toContainText('Cola / Limonade');
	await expect(mealDialog).toContainText('330 ml');
	await expect(mealDialog).toContainText('Pumpernickel');
	await expect(mealDialog).toContainText('50 g');

	// Einzelnen Eintrag entfernen & danach komplett leeren
	await mealDialog.getByRole('button', { name: 'Pumpernickel entfernen' }).click();
	await expect(mealDialog.locator('.total-number')).toHaveText('2,9');
	await expect(mealDialog.locator('.entry-row')).toHaveCount(1);

	await mealDialog.getByRole('button', { name: 'Leeren' }).click();
	await expect(mealDialog).toContainText('Noch nichts hinzugefügt.');
});

test('4. Offline Nicht-Essen / „Zeug“ (nonfood-mug.jpg & nonfood-desk-mug.png)', async ({
	page,
	context,
}) => {
	test.setTimeout(240_000);

	// 1. Online-Warmup: MobileCLIP2-S0 einmal über apple.jpg laden (wie Test 1)
	await uploadFixture(page, path.join(FIXTURES_DIR, 'apple.jpg'));
	await expect(page.getByRole('heading', { name: 'Was ist das?' })).toBeVisible({
		timeout: 150_000,
	});

	// 2. Strikten Offline-Modus aktivieren
	const offline = await goStrictlyOffline(page, context);
	offlineMap.set(page, offline);

	// 3. Offline: beide Nicht-Essen-Bilder prüfen — kein Crash, keine %-Zahlen,
	//    kein auto-bestätigter BE, Sheet per Escape sauber zurück in den Kamerasucher
	for (const fixtureName of ['nonfood-mug.jpg', 'nonfood-desk-mug.png'] as const) {
		await uploadFixture(page, path.join(OFFLINE_FIXTURES_DIR, fixtureName));
		await expect(
			page.getByRole('heading', { name: 'Kein Lebensmittel erkannt' })
		).toBeVisible({ timeout: 60_000 });

		const sheet = page.locator('.bs-docked');
		await expect(sheet).toBeVisible();
		await expect(sheet).not.toContainText('%');
		// Kein Auto-BE: ResultSheet darf ohne Nutzer-Tap nicht geöffnet sein
		await expect(page.locator('.hero-be-value')).toHaveCount(0);
		expect(
			errorMap.get(page)?.pageErrors ?? [],
			`pageerror(s) nach ${fixtureName}: ${errorMap.get(page)?.pageErrors.join(' | ') ?? ''}`
		).toEqual([]);

		await page.keyboard.press('Escape');
		await expect(page.locator('.bs-docked')).toHaveCount(0);
		await expect(page.locator('.camera-stage')).toBeVisible();
		expect(
			errorMap.get(page)?.pageErrors ?? [],
			`pageerror(s) nach Escape (${fixtureName}): ${errorMap.get(page)?.pageErrors.join(' | ') ?? ''}`
		).toEqual([]);
	}
});
