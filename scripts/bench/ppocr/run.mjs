// Reads the photos of one or more label sets with one reader in headless Chrome and saves the raw
// results; `evaluate.mjs` compares and combines them.
//   node scripts/bench/ppocr/run.mjs --reader=app:tesseract|app:tesseract-rus|app:paddle|tess-deu|tess-rus|pp:<det>:<rec>[:flat|:pad]|script:<det>:<rec>
//        --sets=holdout,layout-de [--workers=4] [--limit=N] [--app=<dir with src/>] [--tag=name] [--memory]
//        [--tessdata=<dir with other *.traineddata.gz>]
// `app:*` is the app's own path (`runExclusiveOcr`) with either engine, all other readers are experiments.
// Models: .cache/ppocr-models/<name>/{inference.onnx,dict.json}. `--app` allows a frozen copy of src/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer, defaultClientConditions } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const reader = arg('reader', 'tess-deu');
const sets = arg('sets', 'holdout').split(',');
const workers = Number(arg('workers', '4'));
const limit = Number(arg('limit', 'Infinity'));
const app = path.resolve(arg('app', root));
const tag = arg('tag', reader.replaceAll(':', '_'));
const measureMemory = process.argv.includes('--memory');
const outDir = path.join(root, '.cache', 'ppocr-results');
const [kind, det, rec, variant] = reader.split(':');
const tessdata = arg('tessdata', '');

const items = sets.flatMap((set) => {
  const dir = set === 'main' ? 'off-bench' : `off-bench-${set}`;
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.cache', dir, 'manifest.json'), 'utf8'));
  return manifest.items.slice(0, limit).map((item) => ({ set, id: item.id, file: path.join(root, item.localPath) }));
});

const TYPES = { '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
const server = await createServer({
  configFile: false, root: app, publicDir: path.join(root, 'static'), appType: 'custom', logLevel: 'error',
  cacheDir: path.join(root, '.cache', `vite-ppocr-${path.basename(app)}`),
  optimizeDeps: { entries: [], include: ['tesseract.js'], exclude: ['onnxruntime-web'] },
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
  plugins: [{
    name: 'bench',
    configureServer: ({ middlewares }) => {
      middlewares.use((req, res, next) => {
        const url = decodeURIComponent(req.url.split('?')[0]);
        const send = (file, type) => { if (type) res.setHeader('Content-Type', type); fs.createReadStream(file).on('error', () => res.writeHead(404).end()).pipe(res); };
        if (url === '/') return res.setHeader('Content-Type', 'text/html').end('<!doctype html><title>bench</title>');
        if (url.startsWith('/__image/')) return send(items[Number(url.slice(9))].file);
        if (/^\/__models\/[\w-]+\/[\w.]+$/.test(url)) return send(path.join(root, '.cache/ppocr-models', url.slice(10)));
        if (tessdata && url.startsWith('/tessdata/') && fs.existsSync(path.join(tessdata, path.basename(url)))) return send(path.join(tessdata, path.basename(url)));
        if (/^\/ort\/[\w.-]+$/.test(url)) return send(path.join(root, 'static', url), TYPES[path.extname(url)]);
        next();
      });
    },
  }],
});
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome' });
const results = new Array(items.length);
let next = 0;
let done = 0;
const pageModule = `/@fs${path.join(root, 'scripts/bench/ppocr/page.js')}`;

const LOCAL_MODELS = {
  'PP-OCRv6_tiny_det_onnx': 'det-v6t', 'PP-OCRv6_tiny_rec_onnx': 'rec-v6t',
  'eslav_PP-OCRv5_mobile_rec_onnx': 'rec-eslav-v5', 'PP-OCRv6_tiny_rec_cyrillic_onnx': 'rec-cyr-v6t',
};

async function work() {
  const page = await browser.newPage();
  // The app pins its models by checksum, so copies that are already here do as well
  await page.context().route('https://huggingface.co/**', async (route) => {
    const [, repo, file] = /([^/]+)\/resolve\/[^/]+\/(.+)$/.exec(route.request().url()) ?? [];
    const local = path.join(root, '.cache/ppocr-models', LOCAL_MODELS[repo] ?? '', file ?? '');
    if (!LOCAL_MODELS[repo] || !fs.existsSync(local)) return route.continue();
    return route.fulfill({ path: local, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  page.on('crash', () => console.error('page crashed'));
  await page.goto(url);
  while (next < items.length) {
    const i = next++;
    const { set, id } = items[i];
    try {
      results[i] = { set, id, ...(await page.evaluate(async ([module, image, kind, options]) => {
        const blob = await (await fetch(image)).blob();
        const m = await import(module);
        const read = { app: m.readWithApp, pp: m.readWithPaddle, script: m.detectScript, 'tess-deu': m.readWithTesseract, 'tess-rus': m.readWithTesseract }[kind];
        return read(blob, options);
      }, [pageModule, `/__image/${i}`, kind, { engine: det, det, rec, flatten: variant === 'flat', minWidth: variant === 'pad' ? 320 : 0, russian: kind === 'tess-rus' }])) };
    } catch (error) {
      results[i] = { set, id, kh: null, error: String(error.message ?? error).slice(0, 300) };
      console.error(id, results[i].error);
    }
    if (++done % 50 === 0) console.log(`${tag}: ${done}/${items.length}`);
  }
  await page.close();
}
// Resident memory of the page's process, polled; workers of the page live in the same process
let peakRss = 0;
let poll;
if (measureMemory) {
  const session = await browser.newBrowserCDPSession();
  poll = setInterval(async () => {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] }));
    const pids = processInfo.filter(({ type }) => type === 'renderer').map(({ id }) => id);
    if (pids.length === 0) return;
    try {
      const sizes = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
      peakRss = Math.max(peakRss, ...sizes);
    } catch { /* process just ended */ }
  }, 250);
}
await Promise.all(Array.from({ length: Math.min(workers, items.length) }, work));
clearInterval(poll);
await browser.close();
await server.close();
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${tag}.json`), JSON.stringify({ reader, sets, workers, at: new Date().toISOString(), items: results }, null, 1));
const ms = results.map((r) => r.ms).filter(Number.isFinite).sort((a, b) => a - b);
if (measureMemory) console.log(`${tag}: peak ${Math.round(peakRss / 1024)} MB resident in the page's process`);
console.log(`${tag}: ${results.length} photos, median ${ms[ms.length >> 1]} ms, p95 ${ms[Math.floor(ms.length * 0.95)]} ms, errors ${results.filter((r) => r.error).length}, values ${results.filter((r) => r.kh != null).length}`);
