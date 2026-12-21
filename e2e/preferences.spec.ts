import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 375, height: 812 } });

test('language persists and localized search keeps the meal intact', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Sprache & Installation' }).click();
	await page.getByRole('button', { name: 'English' }).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await page.reload();
	await page.getByRole('button', { name: 'Search / BLS' }).click();
	await page.getByPlaceholder(/Search/).fill('apple');
	await page.getByText('Apple', { exact: true }).click();
	await expect(page.getByText('Medium')).toBeVisible();
	await page.getByRole('button', { name: /Confirm ·/ }).click();
	await expect(page.locator('.camera-meal-pill')).toContainText('1 item');
	await page.getByRole('button', { name: 'Language & installation' }).click();
	await page.getByRole('button', { name: 'Русский' }).click();
	await page.getByRole('button', { name: 'Закрыть' }).click();
	await page.locator('.camera-meal-pill').click();
	await expect(page.getByText('Яблоко', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Удалить Яблоко' })).toBeVisible();
	await page.getByRole('button', { name: 'Готово' }).click();
	await page.getByRole('button', { name: 'Поиск / BLS' }).click();
	await page.getByPlaceholder(/Поиск/).fill('Мёд');
	await expect(page.getByText('Мёд (цветочный / лесной)')).toBeVisible();
});

test('Android prompt is used once and falls back to manual installation', async ({ page }) => {
	await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Android' }));
	await page.goto('/');
	await page.getByRole('button', { name: 'Sprache & Installation' }).click();
	await expect(page.getByText(/Chrome-Menü/)).toBeVisible();
	await page.evaluate(() => {
		const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
			prompt: async () => {
				document.body.dataset.prompted = 'yes';
				return { outcome: 'dismissed' };
			},
		});
		window.dispatchEvent(event);
	});
	await page.getByRole('button', { name: 'App installieren' }).click();
	await expect(page.locator('body')).toHaveAttribute('data-prompted', 'yes');
	await expect(page.getByText(/Chrome-Menü/)).toBeVisible();
	await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
	await expect(page.getByText('App installieren')).toHaveCount(0);
});

for (const standalone of [false, true]) {
	test('iPhone instructions, standalone=' + standalone, async ({ page }) => {
		await page.addInitScript((installed) => {
			Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' });
			Object.defineProperty(navigator, 'standalone', { value: installed });
		}, standalone);
		await page.goto('/');
		await page.getByRole('button', { name: 'Sprache & Installation' }).click();
		await expect(page.getByText(/Zum Home-Bildschirm/)).toHaveCount(standalone ? 0 : 1);
	});
}
