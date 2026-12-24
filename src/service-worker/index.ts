/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { dropUnusedShells, keepShellsInUse, matchPreviousShells, SHELL_PREFIX } from './previousShells.ts';
import { RUNTIME_CACHE_NAME, refreshRuntimeCache } from './runtimeCache.ts';

/** Content hash of the runtime files, injected by `vite.config.ts`. */
declare const __RUNTIME_ASSETS_VERSION__: string;

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE_NAME = `${SHELL_PREFIX}${version}`;

const EXCLUDED_PRECACHE_PATHS = new Set(['/sw.js', '/service-worker.js']);

const NETWORK_FIRST_PREFIXES = ['/models/', '/data/'];
const RUNTIME_PREFIXES = ['/ort/', '/wasm/', '/tesseract/', '/tessdata/'];

function toRootPath(rawPath: string): string {
	return rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
}

function isRuntimePath(path: string): boolean {
	return RUNTIME_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function shouldPrecacheAsset(rawPath: string): boolean {
	const p = toRootPath(rawPath);
	if (EXCLUDED_PRECACHE_PATHS.has(p)) return false;
	return !isRuntimePath(p);
}

const PRECACHE_URLS = Array.from(
	new Set([
		'/',
		...immutable.map((entry) => toRootPath(entry.path)),
		...assets.filter((entry) => shouldPrecacheAsset(entry.path)).map((entry) => toRootPath(entry.path)),
	])
);
const PRECACHE_URL_SET = new Set(PRECACHE_URLS);
const RUNTIME_PATHS = new Set(assets.map((entry) => toRootPath(entry.path)).filter(isRuntimePath));

function isCacheableResponse(response: Response): boolean {
	return response.ok && response.status === 200 && (response.type === 'basic' || response.type === 'default');
}

/**
 * Stores a copy without holding back the answer, so the page sees each chunk as it arrives and
 * can detect a stalled download. A full storage must not break the request either.
 */
function storeCopy(event: FetchEvent, cache: Cache, response: Response): void {
	if (!isCacheableResponse(response)) return;
	event.waitUntil(cache.put(event.request, response.clone()).catch(() => undefined));
}

async function cacheFirst(event: FetchEvent, cacheName: string): Promise<Response> {
	const { request } = event;
	const cache = await caches.open(cacheName);
	// Static modules are identical for prefetch, worker and import requests,
	// even when the server sends Vary: Origin.
	const runtimeAsset = cacheName === RUNTIME_CACHE_NAME;
	const moduleAsset = runtimeAsset ||
		new URL(request.url).pathname.startsWith('/_app/immutable/');
	const cached = await cache.match(request, { ignoreVary: moduleAsset });
	if (cached) return cached;
	if (moduleAsset && !runtimeAsset) {
		const previous = await matchPreviousShells(CACHE_NAME, request);
		if (previous) return previous;
	}

	// Runtime URLs carry no version: never accept an old copy from the HTTP cache.
	const response = await fetch(request, runtimeAsset ? { cache: 'no-cache' } : undefined);
	// The offline setup (`ensureCachedAsset`) asks with `no-cache` and stores the file itself.
	if (!(runtimeAsset && request.cache === 'no-cache')) storeCopy(event, cache, response);
	return response;
}

async function networkFirst(event: FetchEvent, fallbackPath?: string): Promise<Response> {
	const { request } = event;
	const cache = await caches.open(CACHE_NAME);
	try {
		const response = await fetch(request);
		storeCopy(event, cache, response);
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
			await refreshRuntimeCache(__RUNTIME_ASSETS_VERSION__, RUNTIME_PATHS);
			await sw.skipWaiting();
		})()
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			// Pages of the previous version stay open and still load its files on demand.
			await keepShellsInUse(CACHE_NAME, await sw.clients.matchAll({ includeUncontrolled: true }));
			await sw.clients.claim();
		})()
	);
});

/** Client ids seen by this worker instance; the first request of a new one triggers the cleanup. */
const seenClients = new Set<string>();

sw.addEventListener('fetch', (event) => {
	const { request, clientId } = event;
	if (clientId && !seenClients.has(clientId)) {
		seenClients.add(clientId);
		event.waitUntil(
			dropUnusedShells(CACHE_NAME, async (id) => (await sw.clients.get(id)) !== undefined)
		);
	}
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;
	if (url.pathname.startsWith('/api/')) return;
	if (EXCLUDED_PRECACHE_PATHS.has(url.pathname)) return;

	if (request.mode === 'navigate') {
		event.respondWith(networkFirst(event, '/'));
		return;
	}

	if (NETWORK_FIRST_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
		event.respondWith(networkFirst(event));
		return;
	}

	if (isRuntimePath(url.pathname)) {
		event.respondWith(cacheFirst(event, RUNTIME_CACHE_NAME));
		return;
	}

	if (PRECACHE_URL_SET.has(url.pathname) || url.pathname.startsWith('/_app/immutable/')) {
		event.respondWith(cacheFirst(event, CACHE_NAME));
		return;
	}
});
