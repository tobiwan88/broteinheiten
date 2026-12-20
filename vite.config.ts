import fs from 'node:fs';
import path from 'node:path';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Liefert ONNX-Runtime `.mjs`- und `.wasm`-Dateien im Dev-Server direkt aus `public/ort/` aus,
 * damit dynamische `import()`-Aufrufe von `onnxruntime-web` nicht von Vites `/public`-Transform-Check blockiert werden.
 */
function serveOrtPublicPlugin(): Plugin {
  return {
    name: 'serve-ort-public',
    apply: 'serve',
    configureServer(server) {
      const ortDir = path.resolve(server.config.publicDir, 'ort');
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

export default defineConfig({
  plugins: [
    serveOrtPublicPlugin(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'wasm/zxing_reader.wasm', 'models/food-embeddings.json'],
      manifest: {
        name: 'Broteinheiten',
        short_name: 'Broteinheiten',
        description:
          'Schnelle, lokale BE/KE-Schätzung für Verpackungen (Barcode/OCR) und lose Lebensmittel (Zero-Shot Vision) auf iPhone & Desktop.',
        lang: 'de',
        theme_color: '#0f766e',
        background_color: '#f7f8fa',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json,wasm,mjs}'],
        // Only runtime-cache ORT WASM/MJS bundles on demand so Workbox doesn't precache all 4 variants (~86 MB)
        globIgnores: ['**/ort/**', '**/ort-wasm-*.wasm', '**/*.map'],
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/ort/') ||
              url.pathname.startsWith('/wasm/') ||
              url.pathname.startsWith('/models/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'be-local-assets-v1',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/tessdata\.projectnaptha\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'be-tessdata-v1',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/world\.openfoodfacts\.org\/api\/v2\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'be-openfoodfacts-v1',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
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
});
