import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { usePaddle, watchPaddleModels } from './paddleModels.ts';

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
	await page.getByRole('button', { name: 'Einstellungen' }).click();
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
	await offline.getByRole('button', { name: 'Suche', exact: true }).click();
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

test('the setup includes the experimental label reader only while it is on', async ({ context, page }) => {
	test.setTimeout(240_000);
	await context.addInitScript(() => {
		Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
	});
	const model = '.cache/mobileclip2/vision_model.onnx';
	await context.route('**/vision_model.onnx', (route) =>
		existsSync(model)
			? route.fulfill({ path: model, headers: { 'Access-Control-Allow-Origin': '*' } })
			: route.continue()
	);
	const models = await watchPaddleModels(context);
	const cachedScripts = () =>
		page.evaluate(async () => {
			const found: string[] = [];
			for (const name of await caches.keys()) {
				for (const { url } of await (await caches.open(name)).keys()) if (url.includes('paddle.worker')) found.push(name);
			}
			return found;
		});
	const setUp = async () => {
		await page.goto('/');
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.getByRole('button', { name: 'Einstellungen' }).click();
		await page.getByRole('button', { name: 'Offline bereitmachen' }).click();
		await expect(page.getByText('Offline bereit', { exact: true })).toBeVisible({ timeout: 90_000 });
	};

	await setUp();
	expect(models).toEqual([]);
	expect(await cachedScripts()).toEqual([]);

	await usePaddle(context);
	await setUp();
	expect(models).toHaveLength(7);
	expect(await cachedScripts()).toEqual(['broteinheiten-runtime-v1']);

	await page.close();
	await context.unrouteAll();
	await context.setOffline(true);
	const offline = await context.newPage();
	await offline.goto('/');
	const upload = offline.locator('input[aria-label="Foto aus Mediathek wählen"]');
	await upload.setInputFiles('e2e/fixtures/offline/label-de-serving.png');
	await expect(offline.locator('.stat-tile.highlight')).toContainText('52,4', { timeout: 60_000 });
	await offline.keyboard.press('Escape');
	await upload.setInputFiles('e2e/fixtures/label-ru.png');
	await expect(offline.locator('.stat-tile.highlight')).toContainText('79,0', { timeout: 60_000 });
});
