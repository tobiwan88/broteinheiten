import {
	analyzeImage,
	type AnalysisProgress,
	type AnalysisResult,
} from '../core/ml/pipeline.ts';
import { clearCrashMarker, getDeviceDiagnostics } from '../core/observability/diagnostics.ts';
import type { AnalysisMode, ConfirmationSubject, FoodItem } from '../types/index.ts';
import { settingsStore } from './settings.svelte.ts';

export type AppStep = 'capture' | 'suggestions' | 'confirm';

export interface NutritionPickPayload {
	name: string;
	source: 'barcode' | 'ocr';
	khPer100g: number;
	sugarPer100g?: number;
	servingGrams?: number;
	isLiquid?: boolean;
	barcode?: string;
	imageUrl?: string;
}

export class SessionStore {
	step = $state<AppStep>('capture');
	imageUrl = $state<string | null>(null);
	analyzing = $state<boolean>(false);
	progress = $state<AnalysisProgress | null>(null);
	result = $state<AnalysisResult | null>(null);
	error = $state<string | null>(null);
	selectedSubject = $state<ConfirmationSubject | null>(null);
	crashMarker = $state<string | null>(null);

	private currentFile: File | null = null;
	private analysisSeq = 0;

	private revokeImageUrl(): void {
		if (typeof URL !== 'undefined' && this.imageUrl) {
			URL.revokeObjectURL(this.imageUrl);
		}
		this.imageUrl = null;
	}

	private async runAnalysis(file: File, mode: AnalysisMode): Promise<void> {
		const seq = ++this.analysisSeq;
		this.analyzing = true;
		this.error = null;
		this.result = null;
		this.progress = { stage: 'precheck', message: 'Bild wird geprüft…' };
		this.step = 'suggestions';

		try {
			const analysis = await analyzeImage(
				file,
				{
					mode,
					visionVariant: settingsStore.visionVariant,
					backend: settingsStore.backend,
					enabledPacks: settingsStore.enabledPacks,
					ocrRussian: settingsStore.ocrRussian,
				},
				(nextProgress) => {
					if (this.analysisSeq !== seq) return;
					this.progress = nextProgress;
				}
			);
			if (this.analysisSeq !== seq) return;
			this.result = analysis;
		} catch (err) {
			if (this.analysisSeq !== seq) return;
			this.error =
				err instanceof Error
					? err.message
					: 'Die Bildanalyse konnte nicht abgeschlossen werden.';
		} finally {
			if (this.analysisSeq === seq) {
				this.analyzing = false;
			}
		}
	}

	analyzeFile(file: File, requestedMode?: AnalysisMode): Promise<void> {
		this.revokeImageUrl();
		if (typeof URL !== 'undefined') {
			this.imageUrl = URL.createObjectURL(file);
		}
		this.currentFile = file;
		this.selectedSubject = null;
		const mode = requestedMode ?? settingsStore.analysisMode;
		return this.runAnalysis(file, mode);
	}

	switchMode(nextMode: AnalysisMode): Promise<void> | undefined {
		settingsStore.setAnalysisMode(nextMode);
		if (this.currentFile) {
			return this.runAnalysis(this.currentFile, nextMode);
		}
		return undefined;
	}

	pickFood(food: FoodItem, source: 'vision' | 'manual' = 'manual', confidence?: number): void {
		this.selectedSubject = { kind: 'food', food, source, confidence };
		this.step = 'confirm';
	}

	pickOcrOrBarcode(payload: NutritionPickPayload): void {
		this.selectedSubject = { kind: 'nutrition', ...payload };
		this.step = 'confirm';
	}

	backToSuggestions(): void {
		if (this.result || this.analyzing || this.imageUrl) {
			this.step = 'suggestions';
		} else {
			this.step = 'capture';
		}
	}

	reset(): void {
		this.analysisSeq += 1;
		this.revokeImageUrl();
		this.currentFile = null;
		this.analyzing = false;
		this.progress = null;
		this.result = null;
		this.error = null;
		this.selectedSubject = null;
		this.step = 'capture';
	}

	async checkCrashMarker(): Promise<void> {
		try {
			const diag = await getDeviceDiagnostics();
			if (diag.lastCrashMarker) {
				this.crashMarker = diag.lastCrashMarker;
			}
		} catch {
			// Diagnostics must never block app startup
		}
	}

	dismissCrashMarker(): void {
		clearCrashMarker();
		this.crashMarker = null;
	}
}

export const sessionStore = new SessionStore();
