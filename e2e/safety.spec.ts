import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const pill = (page: Page) => page.locator('.camera-meal-pill');
const total = (page: Page) => page.locator('.total-meta');
const undoBar = (page: Page) => page.getByTestId('undo-bar');

async function openFood(page: Page, name: string) {
	await page.getByRole('button', { name: 'Suche', exact: true }).tap();
	await page.getByRole('searchbox').fill(name);
	await page.locator('.browse-row').filter({ has: page.getByText(name, { exact: true }) }).tap();
}

async function addFood(page: Page, name: string) {
	await openFood(page, name);
	await page.getByRole('button', { name: /Bestätigen ·/ }).tap();
}

test.describe('stale meal', () => {
	test.beforeEach(async ({ page }) => {
		await page.clock.install({ time: new Date(2026, 5, 10, 10, 0) });
		await page.goto('/');
		await addFood(page, 'Apfel');
		// 150 g × 11,4 g/100 g = 17,1 g → 1,4 BE
		await expect(pill(page)).toHaveText(/Mahlzeit · ~1,4 BE \(1 Teil\)/);
		await page.clock.fastForward('04:05:00');
	});

	test('never shows its old total as the current one and can be continued', async ({ page }) => {
		await expect(pill(page)).toContainText('Vorige Mahlzeit');
		await expect(pill(page)).not.toContainText('BE');
		await pill(page).tap();
		await expect(page.getByTestId('stale-meal')).toContainText('Apfel');
		await expect(page.locator('.total-number')).toHaveCount(0);
		await page.getByRole('button', { name: 'Weiterführen' }).tap();
		await expect(total(page)).toContainText('17,1 g KH');
	});

	test('is finished, not extended, by the next food; undo merges both', async ({ page }) => {
		await addFood(page, 'Banane');
		// Only the banana: 120 g × 20 g/100 g = 24 g → 2,0 BE
		await expect(pill(page)).toHaveText(/Mahlzeit · ~2,0 BE \(1 Teil\)/);
		await pill(page).tap();
		await expect(total(page)).toContainText('24,0 g KH');
		await expect(undoBar(page)).toContainText('Mahlzeit abgeschlossen');
		await page.getByRole('button', { name: 'Verlauf' }).tap();
		await expect(page.getByTestId('meal-history').locator('summary')).toContainText('1,4 BE');
		await page.getByRole('button', { name: 'Zurück' }).tap();
		await undoBar(page).getByRole('button', { name: 'Rückgängig' }).tap();
		// 17,1 + 24 = 41,1 g → 3,4 BE
		await expect(total(page)).toContainText('41,1 g KH');
		await expect(page.locator('.total-number')).toHaveText('3,4');
		await expect(page.getByRole('button', { name: 'Verlauf' })).toHaveCount(0);
	});
});

test('"1.000" is a thousand in German and rejected where it is ambiguous', async ({ page }) => {
	await page.goto('/');
	await openFood(page, 'Apfel');
	const amount = page.getByLabel('Menge in g');
	const confirm = page.getByRole('button', { name: /^Bestätigen/ });
	await amount.fill('1.000');
	// 1000 g × 11,4 g/100 g = 114 g → 9,5 BE
	await expect(page.locator('.hero-be-value')).toHaveText('9,5');
	await expect(page.locator('.hero-be-sub')).toContainText('114,0 g Kohlenhydrate');
	for (const invalid of ['1,000', '5001', '12a', '-5']) {
		await amount.fill(invalid);
		await expect(page.locator('.hero-be-value')).toHaveText('–');
		await expect(page.getByRole('alert')).toBeVisible();
		await expect(confirm).toBeDisabled();
	}
	await amount.fill('12,5');
	// 12,5 g × 11,4 g/100 g = 1,425 g → 0,1 BE
	await expect(page.locator('.hero-be-sub')).toContainText('1,4 g Kohlenhydrate');
	await expect(confirm).toBeEnabled();
});

test('a serving stated on the label is preselected and named as its source', async ({ page }) => {
	test.setTimeout(150_000);
	await page.goto('/');
	await page.locator('input[aria-label="Foto aus Mediathek wählen"]').setInputFiles('e2e/fixtures/offline/label-de-serving.png');
	await expect(page.locator('.stat-tile.highlight')).toContainText('52,4 g', { timeout: 60_000 });
	await page.getByRole('button', { name: 'Portion & BE wählen' }).tap();
	await expect(page.getByRole('radio', { name: /^1 Portion/ })).toBeChecked();
	await expect(page.getByLabel('Menge in g')).toHaveValue('30');
	// 30 g × 52,4 g/100 g = 15,72 g → 1,3 BE
	await expect(page.locator('.hero-be-value')).toHaveText('1,3');
	await expect(page.locator('.hero-be-sub')).toContainText('15,7 g Kohlenhydrate');
	await expect(page.locator('.hero-origin')).toContainText('Etikett');
});

test('remove, clear and finish can be undone', async ({ page }) => {
	await page.goto('/');
	await addFood(page, 'Apfel');
	await addFood(page, 'Banane');
	await pill(page).tap();
	const names = page.locator('.entry-name');
	const undo = undoBar(page).getByRole('button', { name: 'Rückgängig' });
	const expectComplete = async () => {
		await expect(names).toHaveText(['Apfel', 'Banane']);
		await expect(total(page)).toContainText('41,1 g KH');
		await expect(undoBar(page)).toHaveCount(0);
	};
	await expectComplete();

	await page.getByRole('button', { name: 'Apfel entfernen' }).tap();
	await expect(total(page)).toContainText('24,0 g KH');
	await undo.tap();
	await expectComplete();

	await page.getByRole('button', { name: 'Leeren' }).tap();
	await expect(names).toHaveCount(0);
	await undo.tap();
	await expectComplete();

	await page.getByRole('button', { name: 'Abschließen' }).tap();
	await expect(names).toHaveCount(0);
	await undo.tap();
	await expectComplete();
	await page.reload();
	await expect(pill(page)).toHaveText(/3,4 BE \(2 Teile\)/);
});

for (const [locale, search, milk] of [
	['en-GB', 'Search', 'Whole milk, 3.5 % fat, ultra-heated'],
	['ru-RU', 'Поиск', 'Молоко 3,5 % жирности, ультрапастеризованное'],
] as const) {
	test.describe(locale, () => {
		test.use({ locale });
		test('BLS foods are found and shown without German names', async ({ page }) => {
			await page.goto('/');
			await page.getByRole('button', { name: search, exact: true }).tap();
			await page.getByRole('searchbox').fill('milk');
			const first = page.locator('.browse-row').first();
			await expect(first).toContainText(milk);
			await first.tap();
			await expect(page.locator('.food-title')).toHaveText(milk);
			await page.locator('.confirm-cta').tap();
			await expect(page.locator('.optic-toast')).toContainText(milk);
			await pill(page).tap();
			await expect(page.locator('.entry-name')).toHaveText(milk);
		});
	});
}

test.describe('Russian app language', () => {
	test.use({ locale: 'ru-RU' });
	test('reads German and Russian labels and uses Russian units', async ({ page }) => {
		test.setTimeout(150_000);
		await page.goto('/');
		const upload = page.locator('input[aria-label="Выбрать фото"]');
		const carbs = page.locator('.stat-tile.highlight');
		await upload.setInputFiles('e2e/fixtures/offline/label-de-serving.png');
		await expect(carbs).toContainText('52,4 г', { timeout: 60_000 });
		await page.keyboard.press('Escape');
		await upload.setInputFiles('e2e/fixtures/offline/label-ru-sefir.png');
		await expect(carbs).toContainText('79,0 г', { timeout: 60_000 });
	});
});
