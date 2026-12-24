import { MAX_AMOUNT, parseAmount } from '../core/be/amount.ts';
import { formatAmountInput } from '../core/be/portion.ts';
import {
	carbsPer100,
	findDoubt,
	isPortion,
	unitOf,
	type CarbBasis,
	type EntryDoubt,
	type LabelEntry,
} from '../core/ml/labelEntry.ts';
import type { NumberSpot } from '../core/ml/numberSpot.ts';
import { getNutritionReading, type NutritionReading } from '../core/ml/nutritionReading.ts';
import {
	analyzeBarcode,
	analyzeImage,
	runExclusiveNumberOcr,
	type AnalysisProgress,
	type AnalysisResult,
} from '../core/ml/pipeline.ts';
import { classifyBarcode, classifyScanError, type ScanProblem } from '../core/ml/scanProblem.ts';
import type { AnalysisMode, ConfirmationSubject, FoodItem, PhotoRegion } from '../types/index.ts';
import { decimal } from './i18n.ts';
import { settingsStore } from './settings.svelte.ts';

export type AppStep = 'capture' | 'suggestions' | 'confirm';

type Analysis = (onProgress: (progress: AnalysisProgress) => void) => Promise<AnalysisResult>;

/** One scan from capture to confirmation. */
export class SessionStore {
	step = $state<AppStep>('capture');
	imageUrl = $state<string | null>(null);
	/** Mode of the next photo only; never stored */
	captureMode = $state<AnalysisMode>('auto');
	analyzing = $state(false);
	progress = $state<AnalysisProgress | null>(null);
	result = $state.raw<AnalysisResult | null>(null);
	error = $state<ScanProblem | null>(null);
	selectedSubject = $state<ConfirmationSubject | null>(null);
	/** A variant the search already asked for ("Cola light"); null if the user has to choose one */
	selectedVariantId = $state<string | null | undefined>();
	/** The subject was picked in the search, so cancelling leads back there */
	fromSearch = $state(false);
	/** Carbs as typed; kept here so they survive a trip to the result sheet */
	khText = $state('');
	/** What `khText` refers to when it was not the scan that found it; always chosen by the user */
	basis = $state<CarbBasis | null>(null);
	portionText = $state('');
	/** The number last tapped in the photo; without a value if it could not be read */
	tapped = $state.raw<{ value?: number; cropUrl?: string } | null>(null);
	readingNumber = $state(false);

	#scannedKhText = $state('');
	#file: File | null = null;
	#rerun: (() => Promise<void>) | null = null;
	#seq = 0;
	#tapSeq = 0;

	/** Null unless the result comes from a barcode or label. */
	get nutrition(): NutritionReading | null {
		return this.result && getNutritionReading(this.result);
	}

	/** Why the last scan has no carb value, if there is a reason worth telling. */
	get problem(): ScanProblem | null {
		if (this.error) return this.error;
		const barcode = this.result?.barcode;
		return barcode && this.nutrition?.khPer100g === undefined ? classifyBarcode(barcode) : null;
	}

	/** The photo to take the carbs from when the scan could not; null if there is no use for it. */
	get labelPhoto(): { url: string; table?: PhotoRegion } | null {
		const { result, imageUrl, nutrition } = this;
		if (!result?.ocr || !imageUrl || nutrition?.khPer100g !== undefined) return null;
		// A photo of just the barcode shows no values
		if (result.barcode && !result.ocr.table) return null;
		return { url: imageUrl, table: result.ocr.table };
	}

	get #entry(): LabelEntry {
		const options = { locale: settingsStore.language, max: MAX_AMOUNT };
		return {
			carbs: parseAmount(this.khText, options),
			basis: this.basis,
			portion: parseAmount(this.portionText, { ...options, min: 0.1 }),
		};
	}

	/** Why the value taken from the photo may be wrong. */
	get doubt(): EntryDoubt | null {
		const ocr = this.result?.ocr;
		return findDoubt(this.#entry, { sugar: ocr?.unconfirmedSugar, kcal: ocr?.kcalPer100g });
	}

	get khPer100g(): number | null {
		if (this.labelPhoto) return carbsPer100(this.#entry);
		return parseAmount(this.khText, { locale: settingsStore.language, max: 100 });
	}

	/** The typed value is no longer the scanned one, so the source must not be named for it. */
	get khEdited(): boolean {
		return this.khText !== this.#scannedKhText;
	}

	get canGoBack(): boolean {
		return this.result !== null || this.error !== null;
	}

	/** `secondFrame`: the same scene a moment later, which has to confirm a label reading */
	analyzeFile(file: File, secondFrame?: File): Promise<void> {
		this.#setImage(file);
		return this.#analyzePhoto(file, this.captureMode, secondFrame);
	}

	/** Reads the number the user tapped in the photo. */
	async readNumber(spot: NumberSpot): Promise<void> {
		if (!this.#file) return;
		this.#clearTapped();
		const seq = this.#tapSeq;
		this.khText = '';
		this.#scannedKhText = '';
		this.readingNumber = true;
		try {
			const { value, crop } = await runExclusiveNumberOcr(this.#file, spot);
			if (seq !== this.#tapSeq) return;
			this.tapped = { value, cropUrl: URL.createObjectURL(crop) };
			// Typed in the meantime
			if (value === undefined || this.khText !== '') return;
			this.khText = formatAmountInput(value, settingsStore.language);
			this.#scannedKhText = this.khText;
		} catch {
			if (seq === this.#tapSeq) this.tapped = {};
		} finally {
			if (seq === this.#tapSeq) this.readingNumber = false;
		}
	}

	/** For a barcode found in the live camera image. */
	scanBarcode(code: string, format?: string): Promise<void> {
		this.#setImage(null);
		return this.#run('Suche Produktdaten…', () =>
			analyzeBarcode(code, format, settingsStore.backend)
		);
	}

	retry(): Promise<void> | undefined {
		return this.#rerun?.();
	}

	/** Reads the same photo differently, or returns to the camera when there is none. */
	switchMode(mode: AnalysisMode): Promise<void> | undefined {
		if (this.#file) return this.#analyzePhoto(this.#file, mode);
		this.reset();
		this.captureMode = mode;
		return undefined;
	}

	/** Back to the camera, to take a photo of the nutrition table. */
	photographLabel(): void {
		this.reset();
		this.captureMode = 'label';
	}

	pickFood(
		food: FoodItem,
		source: 'vision' | 'manual' = 'manual',
		{
			confidence,
			variantId,
			fromSearch = false,
		}: { confidence?: number; variantId?: string | null; fromSearch?: boolean } = {}
	): void {
		this.fromSearch = fromSearch;
		this.selectedVariantId = variantId;
		this.selectedSubject = { kind: 'food', food, source, confidence };
		this.step = 'confirm';
	}

	confirmNutrition(): void {
		const { nutrition, khPer100g } = this;
		if (!nutrition || khPer100g === null) return;
		this.fromSearch = false;
		this.selectedVariantId = undefined;
		this.selectedSubject = { ...nutrition, ...this.#fromPhoto(), khPer100g };
		this.step = 'confirm';
	}

	/** What changes when the carbs come from the photo and not from the scan. */
	#fromPhoto(): Partial<Extract<ConfirmationSubject, { kind: 'nutrition' }>> {
		const { basis, portion } = this.#entry;
		if (!this.labelPhoto || !basis) return {};
		const unit = unitOf(basis);
		return {
			source: 'ocr',
			sourceUrl: undefined,
			implausible: undefined,
			sugarPer100g: undefined,
			isLiquid: unit === 'ml' || undefined,
			...(isPortion(basis) && portion ? { servingGrams: portion, servingUnit: unit } : {}),
		};
	}

	backToSuggestions(): void {
		this.step = this.canGoBack || this.analyzing ? 'suggestions' : 'capture';
	}

	reset(): void {
		this.#seq += 1;
		this.#setImage(null);
		this.#rerun = null;
		this.captureMode = 'auto';
		this.analyzing = false;
		this.progress = null;
		this.result = null;
		this.error = null;
		this.selectedSubject = null;
		this.#clearEntry();
		this.step = 'capture';
	}

	#clearEntry(): void {
		this.#clearTapped();
		this.khText = '';
		this.#scannedKhText = '';
		this.basis = null;
		this.portionText = '';
	}

	#clearTapped(): void {
		this.#tapSeq += 1;
		if (this.tapped?.cropUrl) URL.revokeObjectURL(this.tapped.cropUrl);
		this.tapped = null;
		this.readingNumber = false;
	}

	#setImage(file: File | null): void {
		if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
		this.imageUrl = file && URL.createObjectURL(file);
		this.#file = file;
	}

	#analyzePhoto(file: File, mode: AnalysisMode, secondFrame?: File): Promise<void> {
		return this.#run('Bild wird geprüft…', (onProgress) => {
			const { backend, enabledPacks, ocrRussian, ocrEngine } = settingsStore;
			return analyzeImage(
				file,
				{ mode, backend, enabledPacks, ocrRussian, ocrEngine, secondFrame },
				onProgress
			);
		});
	}

	async #run(message: string, analysis: Analysis): Promise<void> {
		const seq = ++this.#seq;
		this.#rerun = () => this.#run(message, analysis);
		this.captureMode = 'auto';
		this.analyzing = true;
		this.progress = { message };
		this.result = null;
		this.error = null;
		this.selectedSubject = null;
		this.#clearEntry();
		this.step = 'suggestions';

		try {
			const result = await analysis((progress) => {
				if (seq === this.#seq) this.progress = progress;
			});
			if (seq !== this.#seq) return;
			this.result = result;
			const kh = this.nutrition?.khPer100g;
			if (kh !== undefined) this.khText = decimal(kh, kh % 1 === 0 ? 0 : 1);
			this.#scannedKhText = this.khText;
		} catch (err) {
			if (seq === this.#seq) this.error = classifyScanError(err);
		} finally {
			if (seq === this.#seq) this.analyzing = false;
		}
	}
}

export const sessionStore = new SessionStore();
