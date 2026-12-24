import { getModelCacheStatus, type CacheStatus } from '../core/ml/cache.ts';
import { prepareOfflineModel } from '../core/ml/exclusive.ts';
import { hasVisionModel } from '../core/ml/visionModel.ts';
import {
	areAllCached,
	CATALOG_ASSETS,
	ensureCachedAsset,
	getOcrAssets,
	isAppShellReady,
	WASM_ASSETS,
} from '../core/offlineAssets.ts';
import { t } from './i18n.ts';

export interface OfflineReadiness {
	catalog: boolean;
	wasm: boolean;
	ocr: boolean;
	model: boolean;
}

/** Share of the progress bar for the app's own files; the rest is the model. */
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
			const [cacheStatus, shell, catalog, wasm, ocr] = await Promise.all([
				getModelCacheStatus(),
				isAppShellReady(),
				areAllCached(CATALOG_ASSETS),
				areAllCached(WASM_ASSETS),
				areAllCached(getOcrAssets()),
			]);
			if (seq !== this.#refreshSeq) return;
			this.cacheStatus = cacheStatus;
			this.readiness = {
				catalog: shell && catalog,
				wasm,
				ocr,
				model: hasVisionModel(cacheStatus),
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

			const assets = [...CATALOG_ASSETS, ...WASM_ASSETS, ...getOcrAssets()];
			for (const [index, url] of assets.entries()) {
				await ensureCachedAsset(url);
				this.progress = Math.max(this.progress, (ASSETS_SHARE * (index + 1)) / assets.length);
			}
			await prepareOfflineModel((ratio) => {
				this.progress = ASSETS_SHARE + (1 - ASSETS_SHARE) * Math.min(1, ratio);
			});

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
