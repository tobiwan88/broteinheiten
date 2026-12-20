// Self-unregistering service worker to cleanly evict legacy v0.1 Workbox PWA caches
// without touching the user's OPFS/Cache-API ML model cache (`broteinheiten-models-v1`).
self.addEventListener('install', () => {
	self.skipWaiting();
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(
				keys
					.filter((k) => k.startsWith('workbox-') || k.startsWith('be-'))
					.map((k) => caches.delete(k))
			);
			await self.registration.unregister();
			const clients = await self.clients.matchAll({ type: 'window' });
			for (const client of clients) {
				client.navigate(client.url);
			}
		})()
	);
});
