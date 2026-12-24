export const RUNTIME_CACHE_NAME = 'broteinheiten-runtime-v1';
const STAGING_CACHE_NAME = 'broteinheiten-runtime-next';
const VERSION_PATH = '/__runtime-version';

/**
 * Runtime files (ORT, ZXing, Tesseract) have fixed URLs. When their content changes with a
 * deployment, replace the copies already on the device so new JS never meets old WASM.
 * Everything is downloaded before the first replacement: a failed update keeps the old set.
 */
export async function refreshRuntimeCache(
	version: string,
	currentPaths: ReadonlySet<string>
): Promise<void> {
	const cache = await caches.open(RUNTIME_CACHE_NAME);
	const cachedVersion = await (await cache.match(VERSION_PATH))?.text();
	if (cachedVersion === version) return;

	const cachedUrls = new Set((await cache.keys()).map((request) => request.url));
	const isCurrent = (url: string) => currentPaths.has(new URL(url).pathname);

	await caches.delete(STAGING_CACHE_NAME);
	const staging = await caches.open(STAGING_CACHE_NAME);
	// `no-cache` revalidates: the HTTP cache may hold the previous file under the same URL.
	await staging.addAll(
		[...cachedUrls].filter(isCurrent).map((url) => new Request(url, { cache: 'no-cache' }))
	);

	for (const url of cachedUrls) {
		// `ignoreVary` also removes copies stored for other request kinds (import, fetch, worker).
		await cache.delete(url, { ignoreVary: true });
		const fresh = await staging.match(url, { ignoreVary: true });
		if (fresh) await cache.put(url, fresh);
	}
	await cache.put(VERSION_PATH, new Response(version));
	await caches.delete(STAGING_CACHE_NAME);
}
