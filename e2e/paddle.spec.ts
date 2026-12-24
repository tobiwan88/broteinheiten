import { expect, test, type Page } from '@playwright/test';
import { watchPaddleModels } from './paddleModels.ts';

test.use({ viewport: { width: 390, height: 844 } });
test.setTimeout(240_000);

const SWITCH = 'PP-OCR statt Tesseract (experimentell)';
const lab = (page: Page) => page.getByRole('dialog', { name: 'Labor & Diagnose' });
const isPaddle = (url: string) => /PP-OCR|paddle\.worker.*worker_file/.test(url);

async function openLab(page: Page) {
	await page.getByRole('button', { name: 'Einstellungen' }).click();
	const version = page.getByRole('button', { name: /^Version/ });
	for (let i = 0; i < 5; i++) await version.click();
	await expect(lab(page)).toBeVisible();
}

async function readLabel(page: Page, file: string, carbs: string) {
	await page.locator('input[aria-label="Foto aus Mediathek wählen"]').setInputFiles(`e2e/fixtures/${file}`);
	await expect(page.locator('.stat-tile.highlight')).toContainText(carbs, { timeout: 120_000 });
	await page.keyboard.press('Escape');
	await expect(page.locator('.bs-docked')).toHaveCount(0);
}

test('the experimental reader is off, loads only what it needs and finds out the script', async ({ page, context, browserName }) => {
	const models = await watchPaddleModels(context);
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	page.on('worker', (worker) => requests.push(worker.url()));

	page.on('console', (m) => process.stdout.write(`PAGE ${m.text()}\n`));
	await page.goto('/');
	await readLabel(page, 'label-de.png', '52');
	expect(requests.filter(isPaddle)).toEqual([]);

	await openLab(page);
	const toggle = lab(page).getByRole('checkbox', { name: SWITCH });
	await expect(toggle).not.toBeChecked();
	await expect(lab(page).getByRole('row', { name: /^Tesseract/ })).toContainText('ms');
	await expect(lab(page).getByRole('row', { name: /^PP-OCR/ })).toHaveCount(0);
	await toggle.check();
	await page.reload();

	// A German label needs no Cyrillic reader
	await readLabel(page, 'offline/label-de-serving.png', '52,4');
	expect(models.filter((file) => file.endsWith('.onnx')).sort()).toEqual([
		'PP-OCRv6_tiny_det_onnx/inference.onnx',
		'PP-OCRv6_tiny_rec_cyrillic_onnx/inference.onnx',
		'PP-OCRv6_tiny_rec_onnx/inference.onnx',
	]);

	// The interface stays German: only the photo decides
	const known = models.length;
	await readLabel(page, 'label-ru.png', '79,0');
	// Playwright's WebKit has no storage for models: there they are loaded each time
	const added = models.slice(known).filter((file) => browserName === 'chromium' || file.startsWith('eslav'));
	expect(added.sort()).toEqual([
		'eslav_PP-OCRv5_mobile_rec_onnx/inference.onnx',
		'eslav_PP-OCRv5_mobile_rec_onnx/inference.yml',
	]);
	expect(requests.filter((url) => url.includes('/tesseract/')).length).toBeGreaterThan(0);

	await openLab(page);
	await lab(page).screenshot({ path: test.info().outputPath('lab.png') });
	await expect(toggle).toBeChecked();
	const row = lab(page).getByRole('row', { name: /^PP-OCR/ });
	await expect(row).toContainText(/\d+ ms/);
	// Both readings had a value
	await expect(row.getByRole('cell')).toHaveText(['PP-OCR', /ms/, /ms/, /ms/, '2', '2']);
	await expect(lab(page)).toContainText(/Zuletzt: PP-OCR · \d+ ms/);
	await toggle.uncheck();
	await page.reload();
	const before = requests.length;
	await readLabel(page, 'label-de.png', '52');
	expect(requests.slice(before).filter(isPaddle)).toEqual([]);
});
