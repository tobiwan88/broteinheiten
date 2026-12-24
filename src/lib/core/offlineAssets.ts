import paddleWorkerUrl from './ml/paddle.worker.ts?worker&url';
import { RUNTIME_CACHE_NAME } from '../../service-worker/runtimeCache.ts';

const SHELL_CACHE_PREFIX = 'be-shell-';
const STALL_TIMEOUT_MS = 30_000;

// Exact WebAssembly feature probes matching tesseract.js getCore.js selection logic
const WASM_SIMD_PROBE = new Uint8Array([
	0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
	253, 98, 11,
]);
const WASM_RELAXED_SIMD_PROBE = new Uint8Array([
	0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15,
	65, 2, 253, 15, 253, 128, 2, 11,
]);

/** Precached with the app shell by the service worker. */
export const CATALOG_ASSETS = ['/data/bls4-catalog.json', '/models/food-embeddings.json'] as const;

export const WASM_ASSETS = [
	'/ort/ort-wasm-simd-threaded.mjs',
	'/ort/ort-wasm-simd-threaded.wasm',
	'/wasm/zxing_reader.wasm',
] as const;

/** The service worker leaves this script out of the app shell, as few devices need it. */
export const PADDLE_ASSETS = [paddleWorkerUrl] as const;

export function getOcrAssets(): readonly string[] {
	return [
		'/tesseract/worker.min.js',
		getTesseractCoreUrl(),
		'/tessdata/deu.traineddata.gz',
		'/tessdata/eng.traineddata.gz',
		'/tessdata/rus.traineddata.gz',
	];
}

function getTesseractCoreUrl(): string {
	const isSupported = (probe: Uint8Array<ArrayBuffer>) => {
		try {
			return WebAssembly.validate(probe);
		} catch {
			return false;
		}
	};
	const variant = isSupported(WASM_RELAXED_SIMD_PROBE)
		? '-relaxedsimd'
		: isSupported(WASM_SIMD_PROBE)
			? '-simd'
			: '';
	return `/tesseract/tesseract-core${variant}-lstm.wasm.js`;
}

async function openShellCaches(): Promise<Cache[]> {
	const names = (await caches.keys()).filter((name) => name.startsWith(SHELL_CACHE_PREFIX));
	return Promise.all(names.map((name) => caches.open(name)));
}

/**
 * Without an installed service worker and its precached page, cached data alone
 * cannot start the app offline.
 */
export async function isAppShellReady(): Promise<boolean> {
	try {
		const registration = await navigator.serviceWorker?.getRegistration();
		if (!registration?.active) return false;
		const shells = await openShellCaches();
		return (await Promise.all(shells.map((shell) => shell.match('/')))).some(Boolean);
	} catch {
		return false;
	}
}

async function isCached(url: string): Promise<boolean> {
	try {
		for (const cache of [await caches.open(RUNTIME_CACHE_NAME), ...(await openShellCaches())]) {
			if ((await cache.match(url, { ignoreVary: true }))?.ok) return true;
		}
	} catch {
		// No Cache API (insecure context) or blocked storage
	}
	return false;
}

export async function areAllCached(urls: readonly string[]): Promise<boolean> {
	return (await Promise.all(urls.map(isCached))).every(Boolean);
}

/** Downloads a file into the runtime cache unless a cache already has it. */
export async function ensureCachedAsset(url: string): Promise<void> {
	if (await isCached(url)) return;

	const controller = new AbortController();
	let stalled = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const restartTimer = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			stalled = true;
			controller.abort();
		}, STALL_TIMEOUT_MS);
	};

	try {
		restartTimer();
		// These URLs carry no version: `no-cache` never accepts an outdated copy unchecked. It also
		// tells the service worker to pass the download through instead of storing it, too.
		const response = await fetch(url, { cache: 'no-cache', signal: controller.signal });
		if (response.status !== 200) throw new Error(`HTTP ${response.status}: ${url}`);
		if (response.headers.get('content-type')?.includes('text/html')) {
			throw new Error(`HTML statt Datei: ${url}`);
		}
		restartTimer();
		const watched = response.body?.pipeThrough(
			new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
				transform(chunk, stream) {
					restartTimer();
					stream.enqueue(chunk);
				},
			})
		);
		const cache = await caches.open(RUNTIME_CACHE_NAME);
		await cache.put(url, new Response(watched, { headers: response.headers }));
	} catch (err) {
		throw stalled ? new Error(`Download-Zeitüberschreitung: ${url}`, { cause: err }) : err;
	} finally {
		clearTimeout(timer);
	}
}
