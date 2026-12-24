import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

const pill = (page: Page) => page.locator('.camera-meal-pill');

async function search(page: Page, query: string) {
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await page.getByRole('searchbox').fill(query);
}

async function pickFirst(page: Page, name: string) {
	const row = page.locator('.browse-row').first();
	await expect(row).toContainText(name);
	await row.tap();
}

/** Fully visible above the sheet's footer, without scrolling. */
async function expectAboveFooter(page: Page, target: Locator) {
	const footer = page.locator('.bs-docked .bs-footer');
	await expect(target).toBeInViewport({ ratio: 1 });
	// The sheet slides in
	await expect
		.poll(async () => {
			const [box, footerBox] = await Promise.all([target.boundingBox(), footer.boundingBox()]);
			return box && footerBox ? box.y + box.height <= footerBox.y : false;
		})
		.toBe(true);
}

test('raw goods are labelled in the search and in the result', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Linsen');
	await expect(page.locator('.browse-row').first()).toContainText('Linse reif, gekocht');
	await page.getByRole('searchbox').fill('Linsen trocken');
	const raw = page.locator('.browse-row').first();
	await expect(raw).toContainText('44,8 g KH / 100 g');
	await expect(raw).toContainText('Roh / trocken');
	await raw.tap();
	await expect(page.locator('.kh-meta')).toContainText('g KH / 100 g');
	await expect(page.locator('.kh-meta')).toContainText('Roh / trocken');
	await expect(page.locator('.hero-origin')).not.toContainText('Standardportion');
});

test('"Cola Zero" preselects the sugar-free variant, visible on a small phone', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Cola Zero');
	await expect(page.locator('.browse-row').first()).toContainText('~0,0 BE');
	await pickFirst(page, 'Cola / Limonade');
	const zero = page.getByRole('radio', { name: 'Zero / Light' });
	await expect(zero).toBeChecked();
	await expect(page.locator('.hero-be-value')).toHaveText('0,0');
	await expectAboveFooter(page, zero);
	await expectAboveFooter(page, page.getByLabel('Menge in ml'));
	await expectAboveFooter(page, page.getByRole('button', { name: 'Menge erhöhen' }));
	await expect(page.locator('.hero-origin')).toHaveCount(1);
	await page.getByRole('button', { name: 'Abbrechen' }).tap();
	await expect(page.getByRole('searchbox')).toHaveValue('Cola Zero');
	await page.getByRole('searchbox').fill('Cola');
	await pickFirst(page, 'Cola / Limonade');
	await expect(page.getByRole('radio', { name: 'Normal (mit Zucker)' })).toBeChecked();
	await expect(page.locator('.hero-be-value')).toHaveText('2,9');
});

test('the amount stays visible on a small phone, even with a wide font', async ({ page }) => {
	await page.goto('/');
	// Fallback fonts such as DejaVu Sans on Linux are far wider than San Francisco
	await page.addStyleTag({ content: '* { font-family: Verdana, "DejaVu Sans", sans-serif !important; }' });
	for (const name of ['Brötchen', 'Cola']) {
		await search(page, name);
		await pickFirst(page, name);
		await expectAboveFooter(page, page.locator('.amount-field'));
		// Room for one more line
		const [field, footer] = await Promise.all([
			page.locator('.amount-field').boundingBox(),
			page.locator('.bs-docked .bs-footer').boundingBox(),
		]);
		expect(footer!.y - (field!.y + field!.height)).toBeGreaterThan(20);
		await page.getByRole('button', { name: /Bestätigen/ }).tap();
		await expect(pill(page)).toBeVisible();
	}
});

test('several results stay visible with large text', async ({ page }) => {
	await page.goto('/');
	await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const query of ['Reis', 'Brot', 'Käsespätzle']) {
		if (query === 'Reis') await search(page, query);
		else await page.getByRole('searchbox').fill(query);
		await expect(page.locator('.browse-row').first()).toContainText(query, { ignoreCase: true });
		const [body, rows] = await Promise.all([
			page.locator('.bs-modal .bs-body').boundingBox(),
			page.locator('.browse-row').evaluateAll((all) => all.map((row) => row.getBoundingClientRect().bottom)),
		]);
		expect(rows.filter((bottom) => bottom <= body!.y + body!.height).length).toBeGreaterThanOrEqual(2);
	}
	// Moved behind the results, not removed
	await page.getByRole('button', { name: 'KH direkt eingeben' }).tap();
	await expect(page.getByTestId('carbs-form')).toBeVisible();
});

test('a word that fits several variants leaves the choice to the user', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Kuchen');
	const row = page.locator('.browse-row').first();
	await expect(row).toContainText('Sorte wählen');
	await expect(row).toContainText('– BE');
	await row.tap();
	await expect(page.locator('.hero-origin')).toHaveText('Bitte Sorte wählen.');
	await expect(page.locator('.hero-be-value')).toHaveText('–');
	await expect(page.getByRole('radio', { name: /kuchen/ }).first()).not.toBeChecked();
	await expect(page.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
	await page.getByRole('radio', { name: 'Käsekuchen' }).tap();
	await expect(page.getByRole('button', { name: /Bestätigen · ~\d+,\d BE/ })).toBeEnabled();
});

test('a typo shows similar names as such', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Käsekuhcen');
	await expect(page.getByText('Kein genauer Treffer.')).toBeVisible();
	await expect(page.locator('.browse-row').first()).toContainText('Käsekuchen');
});

test('an unusually large amount is asked about once', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Brötchen');
	await pickFirst(page, 'Brötchen');
	await page.getByLabel('Menge in g').fill('650');
	await page.getByRole('button', { name: /Bestätigen/ }).tap();
	const check = page.getByRole('alertdialog');
	await expect(check).toContainText('650 g · 27,6 BE');
	await check.getByRole('button', { name: 'Menge ändern' }).tap();
	await expect(page.getByLabel('Menge in g')).toBeFocused();
	await page.getByRole('button', { name: /Bestätigen/ }).tap();
	await check.getByRole('button', { name: 'Ja, stimmt' }).tap();
	await expect(pill(page)).toContainText('27,6 BE');

	await pill(page).tap();
	await page.getByRole('button', { name: 'KH direkt eingeben' }).tap();
	await page.getByLabel('Kohlenhydrate (g)').fill('450');
	await page.getByRole('button', { name: 'Hinzufügen', exact: true }).tap();
	await expect(check).toContainText('450 g KH · 37,5 BE');
	await check.getByRole('button', { name: 'Menge ändern' }).tap();
	await page.getByLabel('Kohlenhydrate (g)').fill('45');
	await page.getByRole('button', { name: 'Hinzufügen', exact: true }).tap();
	await expect(page.locator('.entry-row')).toHaveCount(2);
});

for (const camera of ['with', 'without']) {
	test(`the message about an added food covers no control ${camera} camera`, async ({ page }) => {
		if (camera === 'without') {
			await page.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined }));
		}
		await page.goto('/');
		for (const size of ['100%', '200%']) {
			await page.addStyleTag({ content: `html { font-size: ${size} !important; }` });
			await search(page, 'Apfel');
			await pickFirst(page, 'Apfel');
			await page.getByRole('button', { name: /Bestätigen/ }).tap();
			const toast = page.locator('.optic-toast');
			await expect(toast).toHaveText('Apfel (~1,4 BE) hinzugefügt');
			const box = (await toast.boundingBox())!;
			const covered = await page.getByRole('button').evaluateAll(
				(buttons, area) =>
					buttons
						.map((button) => ({ name: button.textContent || button.ariaLabel, rect: button.getBoundingClientRect() }))
						.filter(
							({ rect }) =>
								rect.width > 0 &&
								rect.left < area.x + area.width &&
								rect.right > area.x &&
								rect.top < area.y + area.height &&
								rect.bottom > area.y
						)
						.map(({ name }) => name),
				box
			);
			expect(covered).toEqual([]);
			await expect(toast).toHaveCount(0);
		}
	});
}

test('a custom food with a portion of 1 g can be used', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', ({ message }) => errors.push(message));
	await page.goto('/');
	await search(page, 'Streusüße');
	await page.getByRole('button', { name: 'Eigenes Lebensmittel' }).tap();
	await page.getByLabel('KH pro 100 g').fill('96');
	await page.getByLabel('Portion (g)').fill('1');
	await page.getByRole('button', { name: 'Speichern' }).tap();
	await expect(page.locator('.hero-be-sub')).toContainText('1,0 g Kohlenhydrate · 1 g');
	await expect(page.getByRole('radio', { name: /Mittel/ })).toBeChecked();
	await page.getByRole('button', { name: /Bestätigen/ }).tap();
	await expect(pill(page)).toContainText('1 Teil');
	expect(errors).toEqual([]);
});

test('food is added from the meal, edited there, and survives clearing', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Brötchen');
	await pickFirst(page, 'Brötchen');
	await page.getByRole('button', { name: /Bestätigen/ }).tap();
	await expect(pill(page)).toContainText('~2,8 BE');
	await pill(page).tap();
	await page.locator('.edit').tap();
	await page.getByRole('radio', { name: 'Vollkorn / Körner' }).tap();
	await page.getByRole('button', { name: /Nutella/ }).tap();
	await page.getByRole('button', { name: 'Speichern', exact: true }).tap();
	// 65 g x 44 g/100 g + 11 g = 39,6 g
	await expect(page.locator('.total-meta')).toHaveText(/~39,6 g KH\s*·\s*~4,0 KE/);
	await expect(page.locator('.total-number')).toHaveText('3,3');
	await expect(page.locator('.entry-variant')).toHaveText('Vollkorn / Körner · + Nutella');

	await page.getByRole('button', { name: 'Lebensmittel hinzufügen' }).tap();
	await page.getByRole('searchbox').fill('Apfel');
	await pickFirst(page, 'Apfel');
	await page.getByRole('button', { name: /Bestätigen/ }).tap();
	await expect(pill(page)).toContainText('2 Teile');

	await pill(page).tap();
	await page.getByRole('button', { name: 'Leeren' }).tap();
	await page.getByRole('button', { name: 'Mahlzeit schließen' }).tap();
	await page.reload();
	await pill(page).tap();
	await page.getByRole('button', { name: 'Verlauf' }).tap();
	await page.getByTestId('meal-history').locator('summary').tap();
	await page.getByRole('button', { name: 'Erneut hinzufügen' }).tap();
	await expect(page.locator('.entry-row')).toHaveCount(2);
});

test('a measured amount carries no estimate mark', async ({ page }) => {
	await page.goto('/');
	await search(page, 'Apfel');
	await pickFirst(page, 'Apfel');
	await expect(page.locator('.hero-estimate')).toBeVisible();
	await page.getByLabel('Menge in g').fill('137');
	await expect(page.locator('.hero-estimate')).toHaveCount(0);
	await page.getByRole('button', { name: /Bestätigen/ }).tap();
	await expect(pill(page)).toContainText('Mahlzeit · 1,3 BE');
});

test('dropped favourites are announced until read', async ({ page }) => {
	await page.addInitScript(() => {
		if (localStorage.getItem('seeded')) return;
		localStorage.setItem('seeded', '1');
		localStorage.setItem('broteinheiten.favorites.v1', JSON.stringify([{ id: 'bls-b100000' }]));
	});
	await page.goto('/');
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	const notice = page.getByText(/ältere Favoriten/);
	await expect(notice).toBeVisible();
	await page.getByRole('button', { name: 'Verstanden' }).tap();
	await expect(notice).toHaveCount(0);
	await page.reload();
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await expect(page.locator('.browse-row').first()).toBeVisible();
	await expect(notice).toHaveCount(0);
});

test.describe('product data', () => {
	// Playwright can't intercept requests that go through the service worker
	test.use({ serviceWorkers: 'block' });

	async function scan(page: Page, product: object) {
		await page.route('**/api/barcode/**', (route) =>
			route.fulfill({
				json: {
					barcode: '4006381333931',
					source: 'openfoodfacts',
					sourceUrl: 'https://world.openfoodfacts.org/product/4006381333931',
					productName: 'Testlimo',
					unit: 'ml',
					servingGrams: 250,
					...product,
				},
			})
		);
		await page.goto('/');
		await page
			.locator('input[aria-label="Foto aus Mediathek wählen"]')
			.setInputFiles('e2e/fixtures/ean13.png');
	}

	test('names its source next to the carbs, in ml for a drink', async ({ page }) => {
		await scan(page, { khPer100g: 10.6 });
		const source = page.getByRole('link', { name: 'Open Food Facts' });
		await expect(source).toHaveAttribute('href', /product\/4006381333931$/, { timeout: 60_000 });
		await expect(page.locator('.stat-tile.highlight')).toContainText('100 ml');
		await page.getByRole('button', { name: 'Portion & BE wählen' }).tap();
		await expect(page.locator('.kh-meta')).toHaveText(/10,6 g KH \/ 100 ml\s+·\s+Open Food Facts/);
		await expect(source).toBeVisible();
		await expect(page.getByLabel('Menge in ml')).toHaveValue('250');

		await page.getByRole('button', { name: 'Zurück' }).tap();
		await page.locator('#suggestions-kh-input').fill('8');
		await page.getByRole('button', { name: 'Portion & BE wählen' }).tap();
		await expect(page.locator('.kh-meta')).toContainText('eigene Angabe');
		await expect(source).toHaveCount(0);
	});

	test('contradictory values are not used and nothing is preselected', async ({ page }) => {
		test.setTimeout(150_000);
		await scan(page, { implausible: true });
		await expect(page.getByRole('alert')).toContainText('passen nicht', { timeout: 120_000 });
		await page.getByRole('button', { name: 'Selbst eingeben' }).tap();
		await page.locator('#suggestions-kh-input').fill('10');
		await page.getByRole('button', { name: 'Portion & BE wählen' }).tap();
		await expect(page.locator('.hero-be-value')).toHaveText('–');
		await expect(page.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
	});
});

test('an ingredient list proposes no foods', async ({ page }) => {
	test.setTimeout(150_000);
	await page.goto('/');
	await page
		.locator('input[aria-label="Foto aus Mediathek wählen"]')
		.setInputFiles('e2e/fixtures/offline/label-de-ingredients-only.png');
	await expect(page.getByText('Zutatenliste erkannt')).toBeAttached({ timeout: 120_000 });
	await expect(page.locator('.candidate-card')).toHaveCount(0);
	const [input, list] = await Promise.all([
		page.locator('#suggestions-kh-input').boundingBox(),
		page.locator('.ingredients-card').boundingBox(),
	]);
	expect(input!.y).toBeLessThan(list!.y);
});

test('medical guidance stays in the settings', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Einstellungen' }).tap();
	await expect(page.getByText(/ersetzt keine medizinische Beratung/)).toBeAttached();
});

test('an unreadable photo shows no broken image', async ({ page }) => {
	await page.goto('/');
	await page
		.locator('input[aria-label="Foto aus Mediathek wählen"]')
		.setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') });
	await expect(page.getByRole('heading', { name: 'Bild nicht lesbar' })).toBeVisible({ timeout: 60_000 });
	await expect(page.locator('.frozen-layer')).toHaveCount(0);
});

test('the camera hint stays clear of the dock at 200% text', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'Needs the fake camera');
	test.setTimeout(150_000);
	await page.goto('/');
	await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	const hint = page.locator('.live-hint, .live-pill, .live-status').last();
	await expect(hint).toBeVisible({ timeout: 120_000 });
	const hintBox = (await hint.boundingBox())!;
	for (const icon of await page.locator('.dock-glass-circle').all()) {
		expect(hintBox.y + hintBox.height).toBeLessThanOrEqual((await icon.boundingBox())!.y);
	}
});

for (const [locale, open] of [
	['de-DE', 'Suche'],
	['en-GB', 'Search'],
	['ru-RU', 'Поиск'],
] as const) {
	test.describe(locale, () => {
		test.use({ locale });
		test('search placeholder fits, and BLS is named only as the source', async ({ page }) => {
			await page.goto('/');
			await page.getByRole('button', { name: open, exact: true }).tap();
			await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
			const fits = await page.getByRole('searchbox').evaluate((input: HTMLInputElement) => {
				const context = document.createElement('canvas').getContext('2d')!;
				context.font = getComputedStyle(input).font;
				return context.measureText(input.placeholder).width <= input.clientWidth;
			});
			expect(fits).toBe(true);
			const dialog = page.getByRole('dialog');
			await expect(dialog.locator('.bs-title')).not.toContainText('BLS');
			await expect(dialog.getByRole('tablist')).not.toContainText('BLS');
			await expect(dialog.locator('.bs-footer .source')).toContainText('BLS 4.0');
		});
	});
}
