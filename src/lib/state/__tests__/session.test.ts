import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisResult } from '../../core/ml/pipeline.ts';
import type { BarcodeResult, OcrNutritionResult } from '../../types/index.ts';

const analyzeImage = vi.fn();
const analyzeBarcode = vi.fn();
const runExclusiveNumberOcr = vi.fn();
vi.mock('../../core/ml/pipeline.ts', () => ({
	analyzeImage,
	analyzeBarcode,
	runExclusiveNumberOcr,
}));

const { SessionStore } = await import('../session.svelte.ts');
const { SettingsStore, settingsStore } = await import('../settings.svelte.ts');
const { decimal } = await import('../i18n.ts');
const { stubStorage } = await import('./fakeStorage.ts');

const photo = new File(['x'], 'photo.jpg');
const barcode = (values: Partial<BarcodeResult> = {}): AnalysisResult => ({
	route: 'barcode',
	barcode: { barcode: '4001', source: 'openfoodfacts', lookupMs: 1, ...values },
});
const label = (values: Partial<OcrNutritionResult>): AnalysisResult => ({
	route: 'label',
	ocr: { rawText: '', detectedLines: [], warnings: [], imageWidth: 1, imageHeight: 1, elapsedMs: 1, ...values },
});

let session: InstanceType<typeof SessionStore>;
beforeEach(() => {
	vi.resetAllMocks();
	session = new SessionStore();
});

describe('nutrition values', () => {
	it('keeps an edited carb value when going back', async () => {
		analyzeImage.mockResolvedValue(label({ khPer100g: 52, servingGrams: 250, servingUnit: 'ml' }));
		await session.analyzeFile(photo);
		expect(session.khText).toBe('52');
		session.khText = '48,5';
		session.confirmNutrition();
		expect(session.selectedSubject).toMatchObject({ khPer100g: 48.5, servingGrams: 250, servingUnit: 'ml' });
		session.backToSuggestions();
		expect(session.step).toBe('suggestions');
		expect(session.khText).toBe('48,5');
	});

	it('does not confirm invalid carbs', async () => {
		analyzeImage.mockResolvedValue(label({}));
		await session.analyzeFile(photo);
		for (const text of ['', 'abc', '101', '-1']) {
			session.khText = text;
			session.confirmNutrition();
			expect(session.step).toBe('suggestions');
		}
	});

	it('takes the unit of a drink from the barcode result', async () => {
		analyzeBarcode.mockResolvedValue(
			barcode({ khPer100g: 10.6, servingGrams: 250, unit: 'ml' })
		);
		await session.scanBarcode('4001');
		expect(session.nutrition).toMatchObject({ servingUnit: 'ml', isLiquid: true });
	});
});

describe('carbs from the photo', () => {
	const spot = { x: 1, y: 1, reach: 1, angle: 0 };
	const crop = new Blob(['x']);
	const table = { centerX: 1, centerY: 1, width: 1, height: 1, angle: 0 };

	it('are read where the user taps, without assuming what they refer to', async () => {
		analyzeImage.mockResolvedValue(label({ table }));
		await session.analyzeFile(photo);
		expect(session.labelPhoto).toMatchObject({ table });
		runExclusiveNumberOcr.mockResolvedValue({ value: 15.7, crop });
		await session.readNumber(spot);
		expect(session).toMatchObject({ khText: '15,7', basis: null, khPer100g: null, khEdited: false });
		session.confirmNutrition();
		expect(session.step).toBe('suggestions');

		session.basis = 'portion-ml';
		session.portionText = '30';
		session.confirmNutrition();
		expect(session.selectedSubject).toMatchObject({
			source: 'ocr',
			isLiquid: true,
			servingGrams: 30,
			servingUnit: 'ml',
		});
		expect(session.selectedSubject).toHaveProperty('khPer100g', (15.7 / 30) * 100);
	});

	it('replace the values of a contradictory product, but only if the table is in the photo', async () => {
		const { barcode: product } = barcode({ implausible: true, sourceUrl: 'https://off', unit: 'ml' });
		analyzeImage.mockResolvedValue({ ...label({}), barcode: product });
		await session.analyzeFile(photo);
		expect(session.labelPhoto).toBeNull();

		analyzeImage.mockResolvedValue({ ...label({ table }), barcode: product });
		await session.analyzeFile(photo);
		session.khText = '10';
		session.basis = '100g';
		session.confirmNutrition();
		const { selectedSubject: subject } = session;
		expect(subject).toMatchObject({ khPer100g: 10, source: 'ocr' });
		expect(subject).toHaveProperty('sourceUrl', undefined);
		expect(subject).toHaveProperty('implausible', undefined);
		expect(subject).toHaveProperty('isLiquid', undefined);
	});

	it('never overwrite what was typed meanwhile, nor arrive after a second tap', async () => {
		analyzeImage.mockResolvedValue(label({}));
		await session.analyzeFile(photo);
		const finish: ((result: object) => void)[] = [];
		runExclusiveNumberOcr.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
		const first = session.readNumber(spot);
		const second = session.readNumber(spot);
		finish[0]?.({ value: 1, crop });
		await first;
		expect(session).toMatchObject({ khText: '', readingNumber: true });
		session.khText = '7';
		finish[1]?.({ value: 2, crop });
		await second;
		expect(session).toMatchObject({ khText: '7', readingNumber: false, khEdited: true });
	});

	it('leave nothing behind', async () => {
		const revoke = vi.spyOn(URL, 'revokeObjectURL');
		analyzeImage.mockResolvedValue(label({}));
		await session.analyzeFile(photo);
		runExclusiveNumberOcr.mockResolvedValue({ value: 5, crop });
		await session.readNumber(spot);
		const urls = [session.imageUrl, session.tapped?.cropUrl];
		session.reset();
		expect(revoke.mock.calls.flat()).toEqual(expect.arrayContaining(urls));
		expect(session).toMatchObject({ labelPhoto: null, tapped: null, khText: '', imageUrl: null });
		revoke.mockRestore();
	});
});

describe('analysis mode', () => {
	it('applies to one photo only', async () => {
		analyzeImage.mockResolvedValue(label({}));
		await session.analyzeFile(photo);
		await session.switchMode('food');
		expect(analyzeImage.mock.calls.map(([, options]) => options.mode)).toEqual(['auto', 'food']);
		await session.analyzeFile(photo);
		expect(analyzeImage.mock.lastCall?.[1].mode).toBe('auto');
	});

	it('returns to the camera after a live barcode, which has no photo', async () => {
		analyzeBarcode.mockResolvedValue(barcode({ khPer100g: 50 }));
		await session.scanBarcode('4001');
		void session.switchMode('food');
		expect(session.step).toBe('capture');
		analyzeImage.mockResolvedValue({ route: 'food', vision: [] });
		await session.analyzeFile(photo);
		expect(analyzeImage.mock.lastCall?.[1].mode).toBe('food');
	});

	it('reads the next photo as a label after an unknown barcode', async () => {
		analyzeBarcode.mockResolvedValue(barcode({ source: 'not-found' }));
		await session.scanBarcode('4001');
		session.photographLabel();
		expect(session).toMatchObject({ step: 'capture', captureMode: 'label' });
	});
});

describe('problems', () => {
	it.each([
		['not-found', 'product-unknown'],
		['openfoodfacts', 'product-incomplete'],
		['offline', 'offline'],
		['error', 'product-unavailable'],
	] as const)('barcode "%s" is "%s"', async (source, problem) => {
		analyzeBarcode.mockResolvedValue(barcode({ source }));
		await session.scanBarcode('4001');
		expect(session.problem).toBe(problem);
	});

	it.each([
		[new TypeError('Failed to fetch'), 'offline'],
		[new TypeError('Load failed'), 'offline'],
		[new DOMException('The source image could not be decoded.', 'InvalidStateError'), 'image'],
		[new Error('boom'), 'failed'],
	])('%s is "%s"', async (error, problem) => {
		analyzeImage.mockRejectedValue(error);
		await session.analyzeFile(photo);
		expect(session.problem).toBe(problem);
	});

	it('repeats the same scan', async () => {
		analyzeBarcode.mockResolvedValueOnce(barcode({ source: 'offline' }));
		analyzeBarcode.mockResolvedValueOnce(barcode({ khPer100g: 50 }));
		await session.scanBarcode('4001', 'ean_13');
		await session.retry();
		expect(analyzeBarcode.mock.lastCall?.slice(0, 2)).toEqual(['4001', 'ean_13']);
		expect(session.problem).toBeNull();
	});
});

it('ignores a result that arrives after closing', async () => {
	let finish = (_result: AnalysisResult) => {};
	analyzeImage.mockReturnValue(new Promise((resolve) => (finish = resolve)));
	const scan = session.analyzeFile(photo);
	session.reset();
	finish(label({ khPer100g: 52 }));
	await scan;
	expect(session).toMatchObject({ step: 'capture', result: null, analyzing: false });
});

describe('settings and formatting', () => {
	it('reads Cyrillic labels in Russian unless switched off', () => {
		const storage = stubStorage();
		const settings = new SettingsStore();
		expect(settings.ocrRussian).toBe(false);
		settings.setLanguage('ru');
		expect(settings.ocrRussian).toBe(true);
		settings.setOcrRussian(false);
		expect(settings.ocrRussian).toBe(false);
		expect(storage.getItem('be_ocr_russian')).toBe('false');
		vi.unstubAllGlobals();
	});

	it('reads labels with Tesseract unless the lab chose otherwise', () => {
		const storage = stubStorage();
		expect(new SettingsStore().ocrEngine).toBe('tesseract');
		new SettingsStore().setOcrEngine('paddle');
		expect(new SettingsStore().ocrEngine).toBe('paddle');
		storage.setItem('be_ocr_engine', 'other');
		expect(new SettingsStore().ocrEngine).toBe('tesseract');
		vi.unstubAllGlobals();
	});

	it('rounds like the calculator', () => {
		expect(settingsStore.language).toBe('de');
		expect(decimal(33.15)).toBe('33,2');
		expect(decimal(1.005 * 10)).toBe('10,1');
	});
});
