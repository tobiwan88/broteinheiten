/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE_NAME = `be-shell-${version}`;
const MODEL_CACHE_NAME = 'broteinheiten-models-v1';

const EXCLUDED_PRECACHE_PREFIXES = ['/ort/', '/tesseract/', '/tessdata/'];
const EXCLUDED_PRECACHE_PATHS = new Set(['/sw.js', '/service-worker.js']);

const NETWORK_FIRST_PREFIXES = ['/models/', '/data/'];
const CACHE_FIRST_PREFIXES = ['/_app/immutable/', '/ort/', '/wasm/', '/tesseract/', '/tessdata/'];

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

function isCacheableResponse(response: Response): boolean {
	return response.ok && response.status === 200 && (response.type === 'basic' || response.type === 'default');
}

async function cacheFirst(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE_NAME);
	const cached = await cache.match(request);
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
			await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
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
					if (key === CACHE_NAME || key === MODEL_CACHE_NAME) return undefined;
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
		event.respondWith(cacheFirst(request));
		return;
	}

	event.respondWith(cacheFirst(request));
});
