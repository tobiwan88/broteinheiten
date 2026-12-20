import { DEFAULT_ENABLED_PACKS, normalizeEnabledPacks } from '../core/catalog/foods.ts';
import type {
	AnalysisMode,
	ExecutionBackend,
	FoodPackId,
	UnitMode,
	VisionModelVariant,
} from '../types/index.ts';

const STORAGE_KEYS = {
	unitMode: 'be_unit_mode',
	analysisMode: 'be_analysis_mode',
	visionVariant: 'be_vision_variant',
	backend: 'be_execution_backend',
	enabledPacks: 'be_enabled_packs',
	ocrRussian: 'be_ocr_russian',
} as const;

const hasBrowser = (): boolean => typeof window !== 'undefined';

function readStoredEnum<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
	if (!hasBrowser()) return fallback;
	try {
		const raw = window.localStorage.getItem(key);
		if (raw && (allowed as readonly string[]).includes(raw)) {
			return raw as T;
		}
	} catch {
		// Ignore Safari private mode / storage errors
	}
	return fallback;
}

function readStoredBool(key: string, fallback: boolean): boolean {
	if (!hasBrowser()) return fallback;
	try {
		const raw = window.localStorage.getItem(key);
		if (raw === 'true') return true;
		if (raw === 'false') return false;
	} catch {
		// Ignore storage errors
	}
	return fallback;
}

function readStoredEnabledPacks(): FoodPackId[] {
	if (!hasBrowser()) return [...DEFAULT_ENABLED_PACKS];
	try {
		const raw = window.localStorage.getItem(STORAGE_KEYS.enabledPacks);
		if (!raw) return [...DEFAULT_ENABLED_PACKS];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [...DEFAULT_ENABLED_PACKS];
		return normalizeEnabledPacks(parsed as FoodPackId[]);
	} catch {
		return [...DEFAULT_ENABLED_PACKS];
	}
}

function writeStorage(key: string, value: string): void {
	if (!hasBrowser()) return;
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// Ignore quota / private mode errors
	}
}

function readStoredVisionVariant(): VisionModelVariant {
	// Defektes INT8-Modell (cos ≈ 0, ~3× langsamer) aus Altbeständen sauber auf FP32 migrieren.
	if (hasBrowser()) {
		try {
			const raw = window.localStorage.getItem(STORAGE_KEYS.visionVariant);
			if (raw && raw !== 'fp32') {
				window.localStorage.setItem(STORAGE_KEYS.visionVariant, 'fp32');
			}
		} catch {
			// Ignore Safari private mode / storage errors
		}
	}
	return 'fp32';
}

export class SettingsStore {
	unitMode = $state<UnitMode>(readStoredEnum(STORAGE_KEYS.unitMode, ['BE', 'KE'] as const, 'BE'));
	analysisMode = $state<AnalysisMode>(
		readStoredEnum(STORAGE_KEYS.analysisMode, ['auto', 'label', 'food'] as const, 'auto')
	);
	visionVariant = $state<VisionModelVariant>(readStoredVisionVariant());
	backend = $state<ExecutionBackend>(
		readStoredEnum(STORAGE_KEYS.backend, ['wasm', 'webgpu'] as const, 'wasm')
	);
	enabledPacks = $state<FoodPackId[]>(readStoredEnabledPacks());
	ocrRussian = $state<boolean>(readStoredBool(STORAGE_KEYS.ocrRussian, false));

	setUnitMode(next: UnitMode): void {
		this.unitMode = next;
		writeStorage(STORAGE_KEYS.unitMode, next);
	}

	setAnalysisMode(next: AnalysisMode): void {
		this.analysisMode = next;
		writeStorage(STORAGE_KEYS.analysisMode, next);
	}

	setVisionVariant(_next: VisionModelVariant): void {
		this.visionVariant = 'fp32';
		writeStorage(STORAGE_KEYS.visionVariant, 'fp32');
	}

	setBackend(next: ExecutionBackend): void {
		this.backend = next;
		writeStorage(STORAGE_KEYS.backend, next);
	}

	setOcrRussian(next: boolean): void {
		this.ocrRussian = next;
		writeStorage(STORAGE_KEYS.ocrRussian, String(next));
	}

	togglePack(packId: FoodPackId): void {
		if (packId === 'de-core') return;
		const exists = this.enabledPacks.includes(packId);
		const next = exists
			? this.enabledPacks.filter((id) => id !== packId)
			: [...this.enabledPacks, packId];
		this.enabledPacks = normalizeEnabledPacks(next);
		writeStorage(STORAGE_KEYS.enabledPacks, JSON.stringify(this.enabledPacks));
	}

	setEnabledPacks(packs: readonly FoodPackId[]): void {
		this.enabledPacks = normalizeEnabledPacks(packs);
		writeStorage(STORAGE_KEYS.enabledPacks, JSON.stringify(this.enabledPacks));
	}
}

export const settingsStore = new SettingsStore();
