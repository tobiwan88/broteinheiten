import { parseAmount } from '../core/be/amount.ts';
import { getNutritionReading, type NutritionReading } from '../core/ml/nutritionReading.ts';
import {
	analyzeBarcode,
	analyzeImage,
	type AnalysisProgress,
	type AnalysisResult,
} from '../core/ml/pipeline.ts';
import { classifyBarcode, classifyScanError, type ScanProblem } from '../core/ml/scanProblem.ts';
import type { AnalysisMode, ConfirmationSubject, FoodItem } from '../types/index.ts';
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
	/** Carbs per 100 g or ml as typed; kept here so it survives a trip to the result sheet */
	khText = $state('');

	#scannedKhText = $state('');
	#file: File | null = null;
	#rerun: (() => Promise<void>) | null = null;
	#seq = 0;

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

	get khPer100g(): number | null {
		return parseAmount(this.khText, { locale: settingsStore.language, max: 100 });
	}

	/** The typed value is no longer the scanned one, so the source must not be named for it. */
	get khEdited(): boolean {
		return this.khText !== this.#scannedKhText;
	}

	get canGoBack(): boolean {
		return this.result !== null || this.error !== null;
	}

	analyzeFile(file: File, mode: AnalysisMode = this.captureMode): Promise<void> {
		this.#setImage(file);
		return this.#analyzePhoto(file, mode);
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
		this.selectedSubject = { ...nutrition, khPer100g };
		this.step = 'confirm';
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
		this.khText = '';
		this.#scannedKhText = '';
		this.step = 'capture';
	}

	#setImage(file: File | null): void {
		if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
		this.imageUrl = file && URL.createObjectURL(file);
		this.#file = file;
	}

	#analyzePhoto(file: File, mode: AnalysisMode): Promise<void> {
		return this.#run('Bild wird geprüft…', (onProgress) => {
			const { backend, enabledPacks, ocrRussian } = settingsStore;
			return analyzeImage(file, { mode, backend, enabledPacks, ocrRussian }, onProgress);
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
		this.khText = '';
		this.#scannedKhText = '';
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
