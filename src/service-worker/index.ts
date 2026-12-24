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

const IMMUTABLE_PREFIX = '/_app/immutable/';
const RUNTIME_PREFIXES = ['/ort/', '/wasm/', '/tesseract/', '/tessdata/'];

/** Script of the experimental label reader: loaded when used, stored by the offline setup. */
const OPTIONAL_PATH = /\/paddle\.worker-[\w-]+\.js$/;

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

/** Every file of this version except the start page, which `installShell` stores last. */
const PRECACHE_URLS = Array.from(
	new Set([
		...immutable.map((entry) => toRootPath(entry.path)).filter((path) => !OPTIONAL_PATH.test(path)),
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

/** Runtime files with fixed URLs, shared by all versions (see `refreshRuntimeCache`). */
async function runtimeFirst(event: FetchEvent): Promise<Response> {
	const { request } = event;
	const cache = await caches.open(RUNTIME_CACHE_NAME);
	// Identical for prefetch, worker and import requests, even with Vary: Origin.
	const cached = await cache.match(request, { ignoreVary: true });
	if (cached) return cached;

	// These URLs carry no version: never accept an old copy from the HTTP cache.
	const response = await fetch(request, { cache: 'no-cache' });
	// The offline setup (`ensureCachedAsset`) asks with `no-cache` and stores the file itself.
	if (request.cache !== 'no-cache') storeCopy(event, cache, response);
	return response;
}

/**
 * Files of the app itself. The shell is complete after installation and never changes afterwards:
 * a response fetched later may belong to another deployment, so nothing is written back.
 */
async function shellFirst(request: Request): Promise<Response> {
	const shell = await caches.open(CACHE_NAME);
	const cached = await shell.match(request, { ignoreVary: true });
	if (cached) return cached;

	if (new URL(request.url).pathname.startsWith(IMMUTABLE_PREFIX)) {
		const previous = await matchPreviousShells(CACHE_NAME, request);
		if (previous) return previous;
	}
	try {
		return await fetch(request);
	} catch (err) {
		// Assets cached during optional offline setup before SW activation live here
		const runtimeCached = await (await caches.open(RUNTIME_CACHE_NAME)).match(request);
		if (runtimeCached) return runtimeCached;
		throw err;
	}
}

/** The start page always comes from the shell, so a slow server cannot hold back the launch. */
async function navigate(request: Request): Promise<Response> {
	const shell = await caches.open(CACHE_NAME);
	const startPage = await shell.match('/', { ignoreVary: true });
	if (startPage && new URL(request.url).pathname === '/') return startPage;
	try {
		return await fetch(request);
	} catch (err) {
		if (startPage) return startPage;
		throw err;
	}
}

/** The start page must belong to this version: a deployment may go live during the installation. */
async function fetchStartPage(): Promise<Response> {
	const response = await fetch('/', { cache: 'no-cache' });
	if (!isCacheableResponse(response) || response.redirected) {
		throw new Error(`Start page unavailable (${response.status})`);
	}
	const html = await response.clone().text();
	const files = html.match(/\/_app\/immutable\/[\w./-]+/g) ?? [];
	if (files.length === 0 || !files.every((file) => PRECACHE_URL_SET.has(file))) {
		throw new Error('Start page belongs to another version');
	}
	return response;
}

/** A failed update leaves nothing behind and the previous shell, catalog and embeddings active. */
async function installShell(): Promise<void> {
	try {
		const shell = await caches.open(CACHE_NAME);
		const startPage = await fetchStartPage();
		// Fixed URLs revalidate: the HTTP cache may hold the previous version's file.
		await shell.addAll(
			PRECACHE_URLS.map((url) =>
				url.startsWith(IMMUTABLE_PREFIX) ? url : new Request(url, { cache: 'no-cache' })
			)
		);
		await refreshRuntimeCache(__RUNTIME_ASSETS_VERSION__, RUNTIME_PATHS);
		await shell.put('/', startPage);
	} catch (err) {
		await caches.delete(CACHE_NAME);
		throw err;
	}
}

sw.addEventListener('install', (event) => {
	event.waitUntil(installShell().then(() => sw.skipWaiting()));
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
		event.respondWith(navigate(request));
	} else if (isRuntimePath(url.pathname)) {
		event.respondWith(runtimeFirst(event));
	} else if (PRECACHE_URL_SET.has(url.pathname) || url.pathname.startsWith(IMMUTABLE_PREFIX)) {
		event.respondWith(shellFirst(request));
	}
});
