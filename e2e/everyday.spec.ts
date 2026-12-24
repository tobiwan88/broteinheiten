import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

async function expectNoOverflow(page: Page) {
	await expect.poll(() => page.evaluate(() => {
		const selectors = ['.top-glass-bar', '.dock-inner', '.bs-body', '.bs-footer'];
		return [...document.querySelectorAll(selectors.join(','))]
			.filter(el => el.scrollWidth > el.clientWidth + 1)
			.map(el => el.className);
	})).toEqual([]);
}

for (const [locale, language, search] of [
	['en-GB', 'en', 'Search'],
	['ru-RU', 'ru', 'Поиск'],
	['fr-FR', 'de', 'Suche'],
] as const) {
	test.describe(locale, () => {
		test.use({ locale });
		test('camera stays uncluttered and uses device language on first launch', async ({ page }) => {
			await page.goto('/');
			await expect(page.locator('html')).toHaveAttribute('lang', language);
			await expect(page.getByRole('dialog')).toHaveCount(0);
			await expect(page.locator('.actions-slot button')).toHaveCount(2);
			await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(3);
			await expectNoOverflow(page);
			await page.getByRole('button', { name: search, exact: true }).tap();
			await expect(page.getByRole('searchbox')).toBeVisible();
			await expectNoOverflow(page);
		});
	});
}

test('lab stays accessible through preferences, Escape returns to the camera', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Einstellungen' }).tap();
	await expectNoOverflow(page);
	const version = page.locator('.version');
	for (let taps = 0; taps < 4; taps += 1) await version.tap();
	await expect(page.getByRole('dialog', { name: 'Einstellungen' })).toBeVisible();
	await version.tap();
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.getByRole('dialog', { name: 'Labor & Diagnose' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('navigation')).toBeVisible();
});

test('custom food validates grams, preserves decimal input, and can be found after restart', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await page.getByRole('searchbox').fill('Hausbrot');
	await page.getByRole('button', { name: 'Eigenes Lebensmittel' }).tap();
	await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Hausbrot');
	const carbs = page.getByLabel('KH pro 100 g');
	const portion = page.getByLabel('Portion (g)');
	const save = page.getByRole('button', { name: 'Speichern' });
	await carbs.fill('100,1');
	await save.tap();
	await expect(page.getByRole('alert')).toContainText('100 g');
	await carbs.fill('24,5');
	await portion.fill('0');
	await save.tap();
	await expect(page.getByRole('alert')).toContainText('Portion');
	await portion.fill('80');
	await expectNoOverflow(page);
	await save.tap();
	await expect(page.locator('.hero-be-sub')).toContainText('19,6 g Kohlenhydrate');
	await page.getByRole('button', { name: 'Bestätigen · ~1,6 BE' }).tap();
	await page.reload();
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await page.getByRole('searchbox').fill('hausbrot');
	await page.getByText('Hausbrot', { exact: true }).tap();
	await expect(page.locator('.hero-be-value')).toHaveText('1,6');
	// Escape leads back to the search, with the query kept
	await page.keyboard.press('Escape');
	await expect(page.getByRole('searchbox')).toHaveValue('hausbrot');
	await page.getByRole('button', { name: /Eigenes Lebensmittel löschen/ }).tap();
	await page.getByRole('button', { name: 'Löschen', exact: true }).tap();
	await expect(page.getByText('Hausbrot', { exact: true })).toHaveCount(0);
	await page.reload();
	await page.locator('.camera-meal-pill').tap();
	await expect(page.getByText('Hausbrot', { exact: true })).toBeVisible();
});

test('saved meal restores toppings and appends independently in the current unit', async ({ page }) => {
	await page.goto('/');
	const search = page.getByRole('button', { name: 'Suche', exact: true });
	await search.tap();
	await page.getByRole('searchbox').fill('Brötchen');
	await page.getByText('Brötchen', { exact: true }).tap();
	await page.getByText('+ Marmelade / Honig', { exact: true }).tap();
	await expect(page.locator('.hero-be-sub')).toContainText('+10 g KH');
	await page.getByRole('button', { name: /Bestätigen ·/ }).tap();
	await page.locator('.camera-meal-pill').tap();
	const totals = page.locator('.total-meta');
	const number = page.locator('.total-number');
	// Big number in the chosen unit; the line below names the carbs and the other unit
	const be = await number.innerText();
	const [, carbs, ke] = (await totals.innerText()).match(/~([\d,]+) g KH\s·\s~([\d,]+) KE/)!;
	const expectOriginalInKe = async () => {
		await expect(number).toHaveText(ke);
		await expect(totals).toHaveText(`~${carbs} g KH · ~${be} BE`);
	};
	await page.getByRole('button', { name: 'Mahlzeit speichern' }).tap();
	await page.getByLabel('Name der Mahlzeit').fill('Frühstück');
	await expectNoOverflow(page);
	await page.getByRole('button', { name: 'Speichern', exact: true }).tap();
	await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Leeren' }).tap();
	await page.reload();
	await page.getByRole('radio', { name: 'KE' }).tap();
	await search.tap();
	await expect(page.getByTestId('saved-meal-load')).toContainText('KE');
	await page.getByText('Frühstück', { exact: true }).tap();
	await expectOriginalInKe();
	await expect(page.locator('.entry-variant')).toContainText('Marmelade');
	await page.getByRole('button', { name: 'Mahlzeit schließen' }).tap();
	await search.tap();
	await page.getByTestId('saved-meal-load').tap();
	await expect(page.locator('.entry-row')).toHaveCount(2);
	await page.locator('.icon-delete').first().tap();
	await expectOriginalInKe();
	await page.getByRole('button', { name: 'Mahlzeit schließen' }).tap();
	await search.tap();
	await page.getByRole('button', { name: /Mahlzeit löschen/ }).tap();
	await page.getByRole('button', { name: 'Abbrechen' }).tap();
	await page.getByRole('button', { name: /Mahlzeit löschen/ }).tap();
	await page.getByRole('button', { name: 'Löschen', exact: true }).tap();
	await expect(page.getByTestId('saved-meals')).toHaveCount(0);
	await page.reload();
	await expect(page.locator('.camera-meal-pill')).toContainText('1 Teil');
});

test('language override survives reload and can follow the device again', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Einstellungen' }).tap();
	await page.getByRole('button', { name: 'English' }).tap();
	await page.reload();
	await page.getByRole('button', { name: 'Settings' }).tap();
	await page.getByRole('button', { name: 'Use device language' }).tap();
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await page.reload();
	await expect(page.getByRole('button', { name: 'Suche', exact: true })).toBeVisible();
});

test('blocked storage never reports a successful save', async ({ page }) => {
	await page.addInitScript(() => {
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (/^broteinheiten\.(customFoods|savedMeals)/.test(key)) {
				throw new DOMException('Full', 'QuotaExceededError');
			}
			setItem.call(this, key, value);
		};
	});
	await page.goto('/');
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await page.getByRole('button', { name: 'Eigenes Lebensmittel' }).tap();
	await page.getByLabel('Name', { exact: true }).fill('Eierkuchen');
	await page.getByLabel('KH pro 100 g').fill('15');
	await page.getByRole('button', { name: 'Speichern' }).tap();
	await expect(page.getByRole('alert')).toHaveText('Speichern nicht möglich.');
	await page.getByRole('button', { name: 'Abbrechen' }).tap();
	await page.getByText('Apfel', { exact: true }).tap();
	await page.getByRole('button', { name: /Bestätigen ·/ }).tap();
	await page.locator('.camera-meal-pill').tap();
	await page.getByRole('button', { name: 'Mahlzeit speichern' }).tap();
	await page.getByLabel('Name der Mahlzeit').fill('Snack');
	await page.getByRole('button', { name: 'Speichern', exact: true }).tap();
	await expect(page.getByRole('alert')).toHaveText('Speichern nicht möglich.');
	await expect(page.locator('.entry-row')).toHaveCount(1);
});

test.describe('BLS catalog unavailable', () => {
	// Playwright can't intercept requests that go through the service worker
	test.use({ serviceWorkers: 'block' });
	test('custom food input survives the BLS catalog loading or failing', async ({ page }) => {
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		let requests = 0;
		await page.route('**/data/bls4-catalog.json', async (route) => {
			requests += 1;
			await held;
			await route.fulfill({ status: 500 });
		});
		await page.goto('/');
		await page.getByRole('button', { name: 'Suche', exact: true }).tap();
		await page.getByRole('button', { name: 'Eigenes Lebensmittel' }).tap();
		await page.getByLabel('KH pro 100 g').fill('12');
		const failed = page.waitForResponse('**/data/bls4-catalog.json');
		release();
		await failed;
		await page.waitForTimeout(500);
		await expect(page.getByLabel('KH pro 100 g')).toHaveValue('12');
		// One attempt per opening, not a retry loop
		expect(requests).toBeLessThanOrEqual(2);
	});
});

test('the drinks sheet offers only drinks as favourites', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await page.getByText('Apfel', { exact: true }).tap();
	await page.getByRole('button', { name: /Bestätigen ·/ }).tap();
	await page.getByRole('button', { name: 'Getränk' }).tap();
	await expect(page.getByText('Cola / Limonade', { exact: true })).toBeVisible();
	await expect(page.getByText('Apfel', { exact: true })).toHaveCount(0);
});
