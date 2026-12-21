/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE_NAME = `be-shell-${version}`;
const MODEL_CACHE_NAME = 'broteinheiten-models-v1';
const RUNTIME_CACHE_NAME = 'broteinheiten-runtime-v1';

const EXCLUDED_PRECACHE_PREFIXES = ['/ort/', '/wasm/', '/tesseract/', '/tessdata/'];
const EXCLUDED_PRECACHE_PATHS = new Set(['/sw.js', '/service-worker.js']);

const NETWORK_FIRST_PREFIXES = ['/models/', '/data/'];
const CACHE_FIRST_PREFIXES = ['/ort/', '/wasm/', '/tesseract/', '/tessdata/'];

function toRootPath(rawPath: string): string {
	return rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
}

function shouldPrecacheAsset(rawPath: string): boolean {
	const p = toRootPath(rawPath);
	if (EXCLUDED_PRECACHE_PATHS.has(p)) return false;
	return !EXCLUDED_PRECACHE_PREFIXES.some((prefix) => p.startsWith(prefix));
}

const PRECACHE_URLS = Array.from(
	new Set([
		'/',
		...immutable.map((entry) => toRootPath(entry.path)),
		...assets.filter((entry) => shouldPrecacheAsset(entry.path)).map((entry) => toRootPath(entry.path)),
	])
);
const PRECACHE_URL_SET = new Set(PRECACHE_URLS);

function isCacheableResponse(response: Response): boolean {
	return response.ok && response.status === 200 && (response.type === 'basic' || response.type === 'default');
}

async function cacheFirst(request: Request, cacheName: string): Promise<Response> {
	const cache = await caches.open(cacheName);
	// Static modules are identical for prefetch, worker and import requests,
	// even when the server sends Vary: Origin.
	const moduleAsset = cacheName === RUNTIME_CACHE_NAME ||
		new URL(request.url).pathname.startsWith('/_app/immutable/');
	const cached = await cache.match(request, { ignoreVary: moduleAsset });
	if (cached) return cached;

	const response = await fetch(request);
	if (isCacheableResponse(response)) {
		await cache.put(request, response.clone());
	}
	return response;
}

async function networkFirst(request: Request, fallbackPath?: string): Promise<Response> {
	const cache = await caches.open(CACHE_NAME);
	try {
		const response = await fetch(request);
		if (isCacheableResponse(response)) {
			await cache.put(request, response.clone());
		}
		return response;
	} catch (err) {
		const cached = await cache.match(request);
		if (cached) return cached;

		// Assets cached during optional offline setup before SW activation live here
		const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
		const runtimeCached = await runtimeCache.match(request);
		if (runtimeCached) return runtimeCached;

		if (fallbackPath) {
			const fallback = await cache.match(fallbackPath);
			if (fallback) return fallback;
		}
		throw err;
	}
}

sw.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE_NAME);
			// A failed update must leave the previous working shell, catalog and
			// embeddings active. Cache.addAll commits the new set atomically.
			await cache.addAll(PRECACHE_URLS);
			await sw.skipWaiting();
		})()
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(
				keys.map((key) => {
					if (key === CACHE_NAME || key === MODEL_CACHE_NAME || key === RUNTIME_CACHE_NAME)
						return undefined;
					if (key.startsWith('be-shell-') || key.startsWith('workbox-')) {
						return caches.delete(key);
					}
					return undefined;
				})
			);
			await sw.clients.claim();
		})()
	);
});

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;
	if (url.pathname.startsWith('/api/')) return;
	if (EXCLUDED_PRECACHE_PATHS.has(url.pathname)) return;

	if (request.mode === 'navigate') {
		event.respondWith(networkFirst(request, '/'));
		return;
	}

	if (NETWORK_FIRST_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
		event.respondWith(networkFirst(request));
		return;
	}

	if (CACHE_FIRST_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
		event.respondWith(cacheFirst(request, RUNTIME_CACHE_NAME));
		return;
	}

	if (PRECACHE_URL_SET.has(url.pathname) || url.pathname.startsWith('/_app/immutable/')) {
		event.respondWith(cacheFirst(request, CACHE_NAME));
		return;
	}
});
