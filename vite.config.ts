import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';

/**
 * Liefert ONNX-Runtime `.mjs`- und `.wasm`-Dateien im Dev-Server direkt aus `static/ort/` aus,
 * damit dynamische `import()`-Aufrufe von `onnxruntime-web` nicht von Vites Transform-Check blockiert werden.
 */
function serveOrtPublicPlugin(): Plugin {
	return {
		name: 'serve-ort-public',
		apply: 'serve',
		configureServer(server) {
			const ortDir = path.resolve(server.config.root, 'static', 'ort');
			const ortPrefix = `${ortDir}${path.sep}`;

			server.middlewares.use((req, res, next) => {
				if (req.method !== 'GET' && req.method !== 'HEAD') {
					next();
					return;
				}

				const rawUrl = req.url ?? '';
				const queryIdx = rawUrl.indexOf('?');
				const rawPath = queryIdx >= 0 ? rawUrl.slice(0, queryIdx) : rawUrl;
				if (!rawPath.startsWith('/ort/')) {
					next();
					return;
				}

				let relPath: string;
				try {
					relPath = decodeURIComponent(rawPath.slice('/ort/'.length));
				} catch {
					next();
					return;
				}

				const resolved = path.resolve(ortDir, relPath);
				if (!resolved.startsWith(ortPrefix)) {
					next();
					return;
				}

				const ext = path.extname(resolved).toLowerCase();
				let contentType: string | null = null;
				if (ext === '.mjs' || ext === '.js') {
					contentType = 'text/javascript; charset=utf-8';
				} else if (ext === '.wasm') {
					contentType = 'application/wasm';
				}
				if (!contentType) {
					next();
					return;
				}

				let stat: fs.Stats;
				try {
					stat = fs.statSync(resolved);
					if (!stat.isFile()) {
						next();
						return;
					}
				} catch {
					next();
					return;
				}

				res.statusCode = 200;
				res.setHeader('Content-Type', contentType);
				res.setHeader('Content-Length', String(stat.size));
				res.setHeader('Cache-Control', 'no-cache');

				if (req.method === 'HEAD') {
					res.end();
					return;
				}

				const stream = fs.createReadStream(resolved);
				stream.on('error', () => {
					if (!res.headersSent) {
						res.statusCode = 500;
					}
					res.end();
				});
				stream.pipe(res);
			});
		},
	};
}

/** Content hash of the runtime files with fixed URLs, so the service worker notices updates. */
function hashRuntimeAssets(): string {
	const hash = createHash('sha256');
	for (const dir of ['ort', 'wasm', 'tesseract', 'tessdata']) {
		const absDir = path.resolve(import.meta.dirname, 'static', dir);
		for (const name of fs.readdirSync(absDir).sort()) {
			hash.update(`${dir}/${name}`).update(fs.readFileSync(path.join(absDir, name)));
		}
	}
	return hash.digest('hex').slice(0, 16);
}

export default defineConfig(({ command }) => ({
	define:
		command === 'build'
			? { __RUNTIME_ASSETS_VERSION__: JSON.stringify(hashRuntimeAssets()) }
			: {},
	plugins: [
		serveOrtPublicPlugin(),
		sveltekit({
			adapter: adapter(),
			preprocess: vitePreprocess(),
			// e2e/update.spec.ts keeps a second production build next to the first one.
			outDir: process.env.BE_OUT_DIR ?? '.svelte-kit',
		}),
	],
	resolve: {
		conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
	},
	optimizeDeps: {
		exclude: ['onnxruntime-web', 'zxing-wasm'],
	},
	worker: {
		format: 'es',
	},
	server: {
		port: 5173,
		host: true,
	},
}));
