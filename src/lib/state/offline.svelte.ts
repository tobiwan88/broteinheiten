import { getModelCacheStatus, type CacheStatus } from '../core/ml/cache.ts';
import { prepareOfflineModel, prepareOfflinePaddle } from '../core/ml/exclusive.ts';
import { hasPaddleModels, PADDLE_BYTES } from '../core/ml/paddleModels.ts';
import { hasVisionModel, MODEL_SPEC } from '../core/ml/visionModel.ts';
import {
	areAllCached,
	CATALOG_ASSETS,
	ensureCachedAsset,
	PADDLE_ASSETS,
	getOcrAssets,
	isAppShellReady,
	WASM_ASSETS,
} from '../core/offlineAssets.ts';
import { t } from './i18n.ts';
import { settingsStore } from './settings.svelte.ts';

export interface OfflineReadiness {
	catalog: boolean;
	wasm: boolean;
	ocr: boolean;
	model: boolean;
	/** Only counts while the experimental label reader is on */
	paddle?: boolean;
}

/** Share of the progress bar for the app's own files; the rest is the models. */
const ASSETS_SHARE = 0.4;

export class OfflineStore {
	cacheStatus = $state<CacheStatus | null>(null);
	readiness = $state<OfflineReadiness>({
		catalog: false,
		wasm: false,
		ocr: false,
		model: false,
	});
	preparing = $state(false);
	progress = $state(0);
	/** Technical text for the lab; other views show their own message */
	error = $state<string | null>(null);

	#refreshSeq = 0;
	#preparation: Promise<boolean> | null = null;

	get isReady(): boolean {
		return Object.values(this.readiness).every(Boolean);
	}

	async refresh(): Promise<void> {
		const seq = ++this.#refreshSeq;
		try {
			const usesPaddle = settingsStore.ocrEngine === 'paddle';
			const [cacheStatus, shell, catalog, wasm, ocr, paddle] = await Promise.all([
				getModelCacheStatus(),
				isAppShellReady(),
				areAllCached(CATALOG_ASSETS),
				areAllCached(WASM_ASSETS),
				areAllCached(getOcrAssets()),
				usesPaddle && areAllCached(PADDLE_ASSETS),
			]);
			if (seq !== this.#refreshSeq) return;
			this.cacheStatus = cacheStatus;
			this.readiness = {
				catalog: shell && catalog,
				wasm,
				ocr,
				model: hasVisionModel(cacheStatus),
				...(usesPaddle ? { paddle: paddle && hasPaddleModels(cacheStatus) } : {}),
			};
			if (this.isReady) this.error = null;
		} catch {
			if (seq !== this.#refreshSeq) return;
			if (!this.preparing && !this.error) {
				this.error = t('Offline-Dateien konnten nicht geprüft werden.');
			}
		}
	}

	prepare(): Promise<boolean> {
		this.#preparation ??= this.#prepare().finally(() => {
			this.#preparation = null;
		});
		return this.#preparation;
	}

	async #prepare(): Promise<boolean> {
		this.preparing = true;
		this.error = null;
		this.progress = 0.04;
		try {
			// Optional: without it the browser may evict the files when storage runs low
			await navigator.storage?.persist?.().catch(() => false);

			const usesPaddle = settingsStore.ocrEngine === 'paddle';
			const assets = [
				...CATALOG_ASSETS,
				...WASM_ASSETS,
				...getOcrAssets(),
				...(usesPaddle ? PADDLE_ASSETS : []),
			];
			for (const [index, url] of assets.entries()) {
				await ensureCachedAsset(url);
				this.progress = Math.max(this.progress, (ASSETS_SHARE * (index + 1)) / assets.length);
			}
			const modelBytes = MODEL_SPEC.bytes + (usesPaddle ? PADDLE_BYTES : 0);
			const report = (bytes: number) => {
				this.progress = ASSETS_SHARE + (1 - ASSETS_SHARE) * Math.min(1, bytes / modelBytes);
			};
			await prepareOfflineModel((ratio) => report(ratio * MODEL_SPEC.bytes));
			if (usesPaddle) {
				await prepareOfflinePaddle((ratio) => report(MODEL_SPEC.bytes + ratio * PADDLE_BYTES));
			}

			await this.refresh();
			if (!this.isReady) throw new Error(t('Offline-Speicher konnte nicht bestätigt werden.'));
			this.progress = 1;
			return true;
		} catch (err) {
			await this.refresh();
			this.error = err instanceof Error ? err.message : t('Offline-Vorbereitung fehlgeschlagen.');
			this.progress = 0;
			return false;
		} finally {
			this.preparing = false;
		}
	}
}

export const offlineStore = new OfflineStore();
