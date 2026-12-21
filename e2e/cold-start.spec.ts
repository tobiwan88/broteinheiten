import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The dev server doesn't register the production service worker.
test.skip(!process.env.BE_PRODUCTION_TEST, 'Run npm run test:e2e:cold-start');
test.use({ viewport: { width: 375, height: 740 } });

test('optional setup survives a failed download and a cold offline launch', async ({ context, page }) => {
	// Don’t warm up either recognition pipeline before going offline.
	await context.addInitScript(() => {
		Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
	});
	const model = '.cache/mobileclip2/vision_model.onnx';
	let requests = 0;
	await context.route('**/vision_model.onnx', async (route) => {
		requests += 1;
		if (requests === 1) return route.abort('internetdisconnected');
		if (!existsSync(model)) return route.continue();
		return route.fulfill({
			path: model,
			headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream' },
		});
	});
	await page.goto('/');
	await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
	await page.getByRole('button', { name: 'Sprache & Installation' }).click();
	await page.getByRole('button', { name: 'Offline bereitmachen' }).click();
	await expect(page.getByRole('alert')).toContainText('fehlgeschlagen');
	await page.getByRole('button', { name: 'Erneut versuchen' }).click();
	await expect(page.getByText('Offline bereit', { exact: true })).toBeVisible({ timeout: 45000 });
	expect(requests).toBe(2);

	await page.close();
	await context.unrouteAll();
	await context.setOffline(true);
	const offline = await context.newPage();
	await offline.goto('/');
	await offline.getByRole('button', { name: 'Suche / BLS' }).click();
	await offline.getByRole('searchbox').fill('Pumpernickel');
	await expect(offline.getByText('Pumpernickel', { exact: true })).toBeVisible();
	await offline.keyboard.press('Escape');

	const upload = offline.locator('input[aria-label="Foto aus Mediathek wählen"]');
	await upload.setInputFiles('e2e/fixtures/apple.jpg');
	await expect(offline.getByText('Apfel', { exact: true })).toBeVisible();
	await offline.keyboard.press('Escape');
	await upload.setInputFiles('e2e/fixtures/label-de.png');
	await expect(offline.locator('.stat-tile.highlight')).toContainText('52');
});
