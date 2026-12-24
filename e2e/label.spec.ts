import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { usePaddle, watchPaddleModels } from './paddleModels.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const LABEL = `data:image/png;base64,${readFileSync('e2e/fixtures/offline/label-de-serving.png', 'base64')}`;
/** Where the label lies in the photo, and its values in there */
const OFFSET = { x: 80, y: 500 };
const PER_100 = { x: OFFSET.x + 610, y: OFFSET.y + 393 };
const PER_PORTION = { x: OFFSET.x + 1055, y: OFFSET.y + 393 };
const SUGAR = { x: OFFSET.x + 616, y: OFFSET.y + 497 };

const carbs = (page: Page) => page.getByLabel('Kohlenhydrate laut Etikett');
const next = (page: Page) => page.getByRole('button', { name: 'Portion & BE wählen' });
const picker = (page: Page) => page.getByRole('button', { name: 'Foto des Etiketts: Zahl antippen' });
const hint = (page: Page) => page.locator('.live-hint');
const shutter = (page: Page) => page.locator('.dock-center');

/** Uploads a photo of a label whose heading is hidden, so nothing says what the values refer to. */
async function openPhoto(page: Page) {
	await page.goto('/');
	const photo = await page.evaluate(
		async ([label, { x, y }]) => {
			const image = new Image();
			image.src = label;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = 1400;
			canvas.height = 1800;
			const context = canvas.getContext('2d')!;
			context.fillStyle = '#d8cfbd';
			context.fillRect(0, 0, 1400, 1800);
			context.drawImage(image, x, y);
			context.fillStyle = '#ffffff';
			context.fillRect(x + 10, y + 130, 1220, 100);
			return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
		},
		[LABEL, OFFSET] as const
	);
	await page
		.locator('input[aria-label="Foto aus Mediathek wählen"]')
		.setInputFiles({ name: 'label.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') });
	await expect(picker(page)).toBeVisible({ timeout: 120_000 });
	await expect(picker(page).locator('img')).toHaveClass(/visible/);
}

/** Taps a point given in pixels of the photo. */
async function tapPhoto(page: Page, { x, y }: { x: number; y: number }) {
	// The sheet slides in
	await page.locator('.bs-docked').evaluate((sheet) => Promise.all(sheet.getAnimations().map(({ finished }) => finished)));
	const point = await picker(page).evaluate(
		(button, [x, y]) => {
			const { left, top } = button.getBoundingClientRect();
			const { transform } = getComputedStyle(button.querySelector('.layer')!);
			const mapped = new DOMMatrix(transform).transformPoint(new DOMPoint(x, y));
			return { x: left + mapped.x, y: top + mapped.y };
		},
		[x, y] as const
	);
	await page.touchscreen.tap(point.x, point.y);
}

test.describe('tapping the number', () => {
	test.setTimeout(180_000);

	for (const reader of ['Tesseract', 'PP-OCR']) test(`reads it, and leaves its meaning to the user (label read by ${reader})`, async ({ page, context }) => {
		if (reader === 'PP-OCR') {
			await watchPaddleModels(context);
			await usePaddle(context);
		}
		await openPhoto(page);
		await expect(page.getByRole('heading', { name: 'Tabelle nicht eindeutig' })).toBeVisible();
		await expect(carbs(page)).toHaveValue('');
		// The finger lands a little off
		await tapPhoto(page, { x: PER_100.x + 40, y: PER_100.y + 18 });
		await expect(carbs(page)).toHaveValue('52,4');
		await expect(page.getByAltText('Angetippte Stelle')).toBeVisible();
		for (const basis of await page.getByRole('radio').all()) await expect(basis).not.toBeChecked();
		await expect(next(page)).toBeDisabled();

		await page.getByRole('radio', { name: 'pro 100 g' }).tap();
		await next(page).tap();
		await expect(page.locator('.kh-meta')).toHaveText(/52,4 g KH \/ 100 g\s+·\s+vom Etikett/);
		await expect(page.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();

		await page.getByRole('button', { name: 'Zurück' }).tap();
		await expect(carbs(page)).toHaveValue('52,4');
		await tapPhoto(page, PER_PORTION);
		await expect(carbs(page)).toHaveValue('15,7');
		await page.getByRole('radio', { name: 'pro Portion (g)' }).tap();
		await expect(next(page)).toBeDisabled();
		await page.getByLabel('Größe der Portion in g').fill('30');
		await next(page).tap();
		await expect(page.getByLabel('Menge in g')).toHaveValue('30');
		await expect(page.locator('.hero-be-sub')).toContainText('15,7 g Kohlenhydrate');
		await expect(page.locator('.hero-be-value')).toHaveText('1,3');
	});

	test('typing works as well, and doubtful values are pointed out', async ({ page }) => {
		await openPhoto(page);
		await carbs(page).fill('152');
		await page.getByRole('radio', { name: 'pro 100 ml' }).tap();
		await expect(page.getByRole('alert')).toContainText('Mehr Kohlenhydrate als Lebensmittel');
		await expect(next(page)).toBeDisabled();
		await carbs(page).fill('2,4');
		await expect(page.getByRole('alert')).toContainText('Weniger als der Zucker');
		await expect(next(page)).toBeEnabled();
		await carbs(page).fill('52,4');
		await expect(page.getByRole('alert')).toHaveCount(0);
		await next(page).tap();
		await expect(page.locator('.kh-meta')).toHaveText(/52,4 g KH \/ 100 ml\s+·\s+eigene Angabe/);
	});

	test('the photo can be zoomed and moved, also with the keyboard', async ({ page }) => {
		await openPhoto(page);
		await page.getByRole('button', { name: 'Vergrößern' }).tap();
		await page.getByRole('button', { name: 'Vergrößern' }).tap();
		const box = (await picker(page).boundingBox())!;
		await page.mouse.move(box.x + 100, box.y + 60);
		await page.mouse.down();
		await page.mouse.move(box.x + 100, box.y + 110, { steps: 4 });
		await page.mouse.up();
		// Dragging is no tap
		await expect(page.getByRole('status').first()).toContainText('Tippe im Foto');
		await tapPhoto(page, SUGAR);
		await expect(carbs(page)).toHaveValue('24,2');
		await carbs(page).fill('');
		await picker(page).focus();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('status').first()).toContainText(/Stimmt die Zahl|nicht sicher lesbar/);
	});

	test('fits a small phone with large text', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await openPhoto(page);
		await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
		await page.getByRole('radio', { name: 'pro Portion (ml)' }).tap();
		const body = page.locator('.bs-docked .bs-body');
		expect(await body.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
		for (const target of await body.locator('button, .option, input[type="text"]').all()) {
			expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		}
		await next(page).scrollIntoViewIfNeeded();
		await expect(next(page)).toBeInViewport({ ratio: 1 });
	});
});

test.describe('photographing a label', () => {
	test.skip(({ browserName }) => browserName !== 'chromium', 'Needs a canvas as the camera');
	test.setTimeout(180_000);

	/** The camera shows the label; `scene` changes the conditions. */
	test.beforeEach(async ({ page }) => {
		await page.addInitScript((label) => {
			const scene = { blur: 0, light: 1, size: 0.72 };
			Object.assign(window, { scene });
			const image = new Image();
			image.src = label;
			const canvas = document.createElement('canvas');
			canvas.width = 960;
			canvas.height = 1280;
			const context = canvas.getContext('2d')!;
			setInterval(() => {
				context.filter = `blur(${scene.blur}px) brightness(${scene.light})`;
				context.fillStyle = '#d8cfbd';
				context.fillRect(0, 0, 960, 1280);
				const width = image.width * scene.size;
				const height = image.height * scene.size;
				context.drawImage(image, (960 - width) / 2, 560 - height / 2, width, height);
			}, 50);
			navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20);
		}, LABEL);
	});
	const change = (page: Page, conditions: object) =>
		page.evaluate((conditions) => Object.assign((window as never as { scene: object }).scene, conditions), conditions);
	const openCamera = async (page: Page, conditions: object = {}) => {
		await page.goto('/');
		await change(page, conditions);
		await expect(shutter(page)).toHaveText('Etikett');
		await expect(page.locator('video')).not.toHaveClass(/is-invisible/);
		await page.waitForTimeout(400);
	};

	test('a legible one takes a single tap', async ({ page }) => {
		await openCamera(page);
		await shutter(page).tap();
		await expect(page.locator('.stat-tile.highlight')).toContainText('52,4 g', { timeout: 120_000 });
	});

	test('a blurred one gets help and is taken as soon as it is sharp', async ({ page }) => {
		await openCamera(page, { blur: 6 });
		await shutter(page).tap();
		await expect(hint(page)).toContainText('Unscharf');
		await expect(hint(page)).toContainText('Das Foto folgt');
		await change(page, { blur: 0, light: 0.2 });
		await expect(hint(page)).toContainText('Zu dunkel');
		await change(page, { light: 1, size: 0.2 });
		await expect(hint(page)).toContainText('Näher herangehen');
		await expect(shutter(page)).toHaveText('Aufnehmen');
		await change(page, { size: 0.72 });
		await expect(page.locator('.stat-tile.highlight')).toContainText('52,4 g', { timeout: 120_000 });
	});

	test('a second tap takes the photo anyway, and cancelling leads back', async ({ page }) => {
		await openCamera(page, { blur: 6 });
		await shutter(page).tap();
		await expect(hint(page)).toContainText('Unscharf');
		await page.getByRole('button', { name: 'Abbrechen' }).tap();
		await expect(shutter(page)).toHaveText('Etikett');
		await shutter(page).tap();
		await expect(hint(page)).toContainText('Unscharf');
		await shutter(page).tap();
		await expect(picker(page)).toBeVisible({ timeout: 120_000 });
		// Another try starts with the guidance
		await page.getByRole('button', { name: 'Neues Foto aufnehmen' }).tap();
		await expect(shutter(page)).toHaveText('Aufnehmen');
		await change(page, { blur: 0 });
		await expect(hint(page)).toContainText('Gut lesbar');
	});

	test('the guidance stays clear of the controls on a small phone with large text', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await openCamera(page, { blur: 6 });
		await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
		await shutter(page).tap();
		await expect(hint(page)).toContainText('Unscharf');
		const [anchor, dock, settings] = await Promise.all([
			page.locator('.live-anchor').boundingBox(),
			page.locator('.dock-inner').boundingBox(),
			page.getByRole('button', { name: 'Einstellungen' }).boundingBox(),
		]);
		expect(anchor!.y + anchor!.height).toBeLessThanOrEqual(dock!.y);
		expect(anchor!.y).toBeGreaterThanOrEqual(settings!.y + settings!.height);
	});
});
