import { getModelCacheStatus, type CacheStatus } from '#lib/core/ml/cache.ts';
import { prepareOfflineModel } from '#lib/core/ml/pipeline.ts';
import { hasVisionModel } from '#lib/core/ml/visionModel.ts';
import { t } from './i18n.ts';

const RUNTIME_CACHE_NAME = 'broteinheiten-runtime-v1';
const SHELL_CACHE_PREFIX = 'be-shell-';
const ASSET_FETCH_TIMEOUT_MS = 120_000;

// Exact WebAssembly feature probes matching tesseract.js getCore.js selection logic
const WASM_SIMD_PROBE = new Uint8Array([
	0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
	253, 98, 11,
]);
const WASM_RELAXED_SIMD_PROBE = new Uint8Array([
	0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15,
	65, 2, 253, 15, 253, 128, 2, 11,
]);

export type OfflineStage = 'storage' | 'catalog' | 'wasm' | 'ocr' | 'model' | null;

export interface OfflineReadiness {
	catalog: boolean;
	wasm: boolean;
	ocr: boolean;
	model: boolean;
}

const CATALOG_ASSETS = ['/data/bls4-catalog.json', '/models/food-embeddings.json'] as const;

const WASM_ASSETS = [
	'/ort/ort-wasm-simd-threaded.mjs',
	'/ort/ort-wasm-simd-threaded.wasm',
	'/wasm/zxing_reader.wasm',
] as const;

function getTesseractCoreUrl(): string {
	if (typeof WebAssembly !== 'undefined' && typeof WebAssembly.validate === 'function') {
		try {
			if (WebAssembly.validate(WASM_RELAXED_SIMD_PROBE)) {
				return '/tesseract/tesseract-core-relaxedsimd-lstm.wasm.js';
			}
			if (WebAssembly.validate(WASM_SIMD_PROBE)) {
				return '/tesseract/tesseract-core-simd-lstm.wasm.js';
			}
		} catch {
			// Fall back to base LSTM core
		}
	}
	return '/tesseract/tesseract-core-lstm.wasm.js';
}

function getOcrAssets(): readonly string[] {
	return [
		'/tesseract/worker.min.js',
		getTesseractCoreUrl(),
		'/tessdata/deu.traineddata.gz',
		'/tessdata/eng.traineddata.gz',
		'/tessdata/rus.traineddata.gz',
	];
}

function hasCacheApi(): boolean {
	return typeof caches !== 'undefined' && typeof caches.open === 'function';
}

function hasSwController(): boolean {
	return typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
}

async function getShellCacheNames(): Promise<string[]> {
	if (!hasCacheApi()) return [];
	try {
		const keys = await caches.keys();
		return keys.filter((k) => k.startsWith(SHELL_CACHE_PREFIX));
	} catch {
		return [];
	}
}

// Without an installed service worker and its precached page, cached data alone
// cannot start the app offline.
async function isAppShellReady(): Promise<boolean> {
	try {
		const registration = await navigator.serviceWorker?.getRegistration();
		if (!registration?.active) return false;
		for (const name of await getShellCacheNames()) {
			if (await (await caches.open(name)).match('/')) return true;
		}
		return false;
	} catch {
		return false;
	}
}

async function isUrlCached(url: string, bucket: 'catalog' | 'runtime'): Promise<boolean> {
	if (!hasCacheApi()) return false;
	try {
		if (bucket === 'catalog') {
			const shellNames = await getShellCacheNames();
			for (const name of shellNames) {
				const shellCache = await caches.open(name);
				const hit = await shellCache.match(url);
				if (hit && hit.ok) return true;
			}
		}
		if (await caches.has(RUNTIME_CACHE_NAME)) {
			const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
			const hit = await runtimeCache.match(url, { ignoreVary: true });
			if (hit && hit.ok) return true;
		}
	} catch {
		return false;
	}
	return false;
}

async function areAllCached(urls: readonly string[], bucket: 'catalog' | 'runtime'): Promise<boolean> {
	if (!hasCacheApi()) return false;
	for (const url of urls) {
		if (!(await isUrlCached(url, bucket))) {
			return false;
		}
	}
	return true;
}

async function ensureCachedAsset(url: string, bucket: 'catalog' | 'runtime'): Promise<void> {
	if (!hasCacheApi()) {
		throw new Error(t('Cache API nicht verfügbar.'));
	}
	if (await isUrlCached(url, bucket)) {
		return;
	}

	const controller = new AbortController();
	const timeoutId = globalThis.setTimeout(() => controller.abort(), ASSET_FETCH_TIMEOUT_MS);

	try {
		const response = await fetch(url, { signal: controller.signal });
		if (!response.ok || response.status !== 200) {
			throw new Error(`${t('Download fehlgeschlagen')} (HTTP ${response.status}): ${url}`);
		}
		const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
		if (contentType.includes('text/html')) {
			throw new Error(`${t('Ungültige Server-Antwort')}: ${url}`);
		}

		// When the service worker controls the page, its fetch handler already stored the response
		// in CACHE_NAME (catalog) or RUNTIME_CACHE_NAME (runtime) before resolving.
		if (hasSwController() && (await isUrlCached(url, bucket))) {
			try {
				await response.body?.cancel();
			} catch {
				// Ignore stream cancel errors
			}
			return;
		}

		const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
		await runtimeCache.put(url, response);
	} catch (err) {
		if (err instanceof Error && err.name === 'AbortError') {
			throw new Error(`${t('Download-Zeitüberschreitung')}: ${url}`, { cause: err });
		}
		throw err;
	} finally {
		globalThis.clearTimeout(timeoutId);
	}
}

export class OfflineStore {
	cacheStatus = $state<CacheStatus | null>(null);
	readiness = $state<OfflineReadiness>({
		catalog: false,
		wasm: false,
		ocr: false,
		model: false,
	});
	checked = $state(false);
	preparing = $state(false);
	stage = $state<OfflineStage>(null);
	progress = $state(0);
	error = $state<string | null>(null);

	private refreshSeq = 0;
	private preparePromise: Promise<boolean> | null = null;

	get isReady(): boolean {
		const r = this.readiness;
		return r.catalog && r.wasm && r.ocr && r.model;
	}

	get isPartial(): boolean {
		const r = this.readiness;
		const count = Number(r.catalog) + Number(r.wasm) + Number(r.ocr) + Number(r.model);
		return count > 0 && count < 4;
	}

	get progressLabel(): string | null {
		if (!this.preparing) return null;
		switch (this.stage) {
			case 'storage':
				return t('Speicher sichern …');
			case 'catalog':
				return t('BLS-Katalog laden …');
			case 'wasm':
				return t('WASM-Laufzeit laden …');
			case 'ocr':
				return t('OCR-Dateien laden …');
			case 'model':
				return t('Vision-Modell laden …');
			default:
				return t('Wird vorbereitet …');
		}
	}

	async refresh(): Promise<void> {
		const seq = ++this.refreshSeq;
		const ocrAssets = getOcrAssets();
		try {
			const [nextCache, shellReady, catalogReady, wasmReady, ocrReady] = await Promise.all([
				getModelCacheStatus(),
				isAppShellReady(),
				areAllCached(CATALOG_ASSETS, 'catalog'),
				areAllCached(WASM_ASSETS, 'runtime'),
				areAllCached(ocrAssets, 'runtime'),
			]);
			if (seq !== this.refreshSeq) return;
			this.cacheStatus = nextCache;
			this.readiness = {
				catalog: shellReady && catalogReady,
				wasm: wasmReady,
				ocr: ocrReady,
				model: hasVisionModel(nextCache),
			};
			this.checked = true;
			if (this.isReady) this.error = null;
		} catch {
			if (seq !== this.refreshSeq) return;
			this.checked = true;
			if (!this.preparing && !this.error) {
				this.error = t('Offline-Dateien konnten nicht geprüft werden.');
			}
		}
	}

	prepare(): Promise<boolean> {
		if (this.preparePromise) return this.preparePromise;

		const run = async (): Promise<boolean> => {
			this.preparing = true;
			this.error = null;
			this.stage = 'storage';
			this.progress = 0.04;

			const ocrAssets = getOcrAssets();
			const localSteps = CATALOG_ASSETS.length + WASM_ASSETS.length + ocrAssets.length;
			let completedSteps = 0;

			const updateLocalProgress = () => {
				this.progress = 0.06 + 0.34 * (completedSteps / Math.max(1, localSteps));
			};

			try {
				try {
					await navigator.storage?.persist?.();
				} catch {
					// Storage persistence API unsupported or declined
				}

				// 1. Local catalog & food embeddings (0.06 -> ~0.13)
				this.stage = 'catalog';
				for (const url of CATALOG_ASSETS) {
					await ensureCachedAsset(url, 'catalog');
					completedSteps += 1;
					updateLocalProgress();
				}

				// 2. Essential WASM runtimes (ORT WASM + ZXing barcode reader)
				this.stage = 'wasm';
				for (const url of WASM_ASSETS) {
					await ensureCachedAsset(url, 'runtime');
					completedSteps += 1;
					updateLocalProgress();
				}

				// 3. OCR worker, device-matched LSTM core, and fast tessdata (deu/eng/rus)
				this.stage = 'ocr';
				for (const url of ocrAssets) {
					await ensureCachedAsset(url, 'runtime');
					completedSteps += 1;
					updateLocalProgress();
				}

				// 4. Vision model (OPFS preferred, Cache API fallback) (0.40 -> 1.00)
				this.stage = 'model';
				this.progress = 0.4;
				await prepareOfflineModel((ratio) => {
					this.progress = 0.4 + 0.6 * Math.min(1, ratio);
				});

				await this.refresh();
				if (!this.isReady) {
					throw new Error(t('Offline-Speicher konnte nicht bestätigt werden.'));
				}
				this.progress = 1;
				return true;
			} catch (err) {
				await this.refresh();
				this.error =
					err instanceof Error ? err.message : t('Offline-Vorbereitung fehlgeschlagen.');
				this.progress = 0;
				return false;
			} finally {
				this.preparing = false;
				this.stage = null;
				this.preparePromise = null;
			}
		};

		this.preparePromise = run();
		return this.preparePromise;
	}
}

export const offlineStore = new OfflineStore();
