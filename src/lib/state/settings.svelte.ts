import { DEFAULT_ENABLED_PACKS, normalizeEnabledPacks } from '../core/catalog/foods.ts';
import type {
	AnalysisMode,
	ExecutionBackend,
	FoodPackId,
	UnitMode,
	VisionModelVariant,
} from '../types/index.ts';

export type Language = 'de' | 'en' | 'ru';
export type LanguageMode = 'auto' | Language;

const SUPPORTED_LANGUAGES = ['de', 'en', 'ru'] as const;

const STORAGE_KEYS = {
	language: 'be_language',
	unitMode: 'be_unit_mode',
	analysisMode: 'be_analysis_mode',
	backend: 'be_execution_backend',
	enabledPacks: 'be_enabled_packs',
	ocrRussian: 'be_ocr_russian',
} as const;

const hasBrowser = (): boolean => typeof window !== 'undefined';

export function detectDeviceLanguage(
	languages?: readonly string[],
	fallbackLanguage?: string
): Language {
	const candidates = [
		...(languages ?? []),
		...(fallbackLanguage ? [fallbackLanguage] : []),
	];
	for (const raw of candidates) {
		if (!raw) continue;
		const base = raw.trim().toLowerCase().split(/[-_]/)[0];
		if (base === 'de' || base === 'en' || base === 'ru') {
			return base;
		}
	}
	return 'de';
}

function getBrowserLanguage(): Language {
	if (!hasBrowser()) return 'de';
	try {
		return detectDeviceLanguage(navigator.languages, navigator.language);
	} catch {
		return 'de';
	}
}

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

function removeStorage(key: string): void {
	if (!hasBrowser()) return;
	try {
		window.localStorage.removeItem(key);
	} catch {
		// Ignore private mode errors
	}
}

export class SettingsStore {
	language = $state<Language>('de');
	languageMode = $state<LanguageMode>('auto');

	get isLanguageAuto(): boolean {
		return this.languageMode === 'auto';
	}

	loadLanguage(): void {
		const stored = readStoredEnum<Language | ''>(STORAGE_KEYS.language, SUPPORTED_LANGUAGES, '');
		if (stored) {
			this.languageMode = stored;
			this.language = stored;
		} else {
			this.languageMode = 'auto';
			this.language = getBrowserLanguage();
		}
	}

	setLanguage(language: Language): void {
		this.languageMode = language;
		this.language = language;
		writeStorage(STORAGE_KEYS.language, language);
	}

	resetLanguageToAuto(): void {
		this.languageMode = 'auto';
		this.language = getBrowserLanguage();
		removeStorage(STORAGE_KEYS.language);
	}

	unitMode = $state<UnitMode>(readStoredEnum(STORAGE_KEYS.unitMode, ['BE', 'KE'] as const, 'BE'));
	analysisMode = $state<AnalysisMode>(
		readStoredEnum(STORAGE_KEYS.analysisMode, ['auto', 'label', 'food'] as const, 'auto')
	);
	backend = $state<ExecutionBackend>(
		readStoredEnum(STORAGE_KEYS.backend, ['wasm', 'webgpu'] as const, 'wasm')
	);
	enabledPacks = $state<FoodPackId[]>(readStoredEnabledPacks());
	ocrRussian = $state<boolean>(readStoredBool(STORAGE_KEYS.ocrRussian, false));

	get visionVariant(): VisionModelVariant {
		return 'fp32';
	}

	setUnitMode(next: UnitMode): void {
		this.unitMode = next;
		writeStorage(STORAGE_KEYS.unitMode, next);
	}

	setAnalysisMode(next: AnalysisMode): void {
		this.analysisMode = next;
		writeStorage(STORAGE_KEYS.analysisMode, next);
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
}

export const settingsStore = new SettingsStore();
