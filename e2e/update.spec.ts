import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

// Needs two production builds: v1 is the one under test, v2 is built here.
test.skip(!process.env.BE_PRODUCTION_TEST, 'Run npm run test:e2e:cold-start');
test.use({ viewport: { width: 375, height: 740 } });

const V1 = 'http://127.0.0.1:4173';
const V2 = 'http://127.0.0.1:4174';
const V2_ENV = { ...process.env, BE_OUT_DIR: '.svelte-kit/update-test' };
const VITE = 'node_modules/vite/bin/vite.js';

type Mode = 'v1' | 'v2' | 'v2-interrupted' | 'hanging' | 'down';
let mode: Mode = 'v1';
let interrupted = 0;
let hanging = 0;
let v2Server: ChildProcess;
let origin: string;

/** One origin in front of both deployments, as the user sees it. */
const proxy = http.createServer((request, response) => {
	if (mode === 'down') return void request.socket.destroy();
	if (mode === 'hanging') return void (hanging += 1);
	if (mode === 'v2-interrupted' && request.url?.startsWith('/data/')) {
		interrupted += 1;
		return void request.socket.destroy();
	}
	const upstream = http.request(
		`${mode === 'v1' ? V1 : V2}${request.url}`,
		{ method: request.method, headers: request.headers },
		(answer) => {
			response.writeHead(answer.statusCode ?? 502, answer.headers);
			answer.pipe(response);
		}
	);
	upstream.on('error', () => request.socket.destroy());
	request.pipe(upstream);
});

function setMode(next: Mode): void {
	mode = next;
	proxy.closeAllConnections();
}

test.beforeAll(async () => {
	test.setTimeout(180_000);
	execFileSync(process.execPath, [VITE, 'build'], { env: V2_ENV, stdio: 'ignore' });
	const { port, hostname } = new URL(V2);
	v2Server = spawn(
		process.execPath,
		// The lock would refuse a second server; this one has its own output directory.
		[VITE, 'preview', '--host', hostname, '--port', port, '--strictPort', '--bypass-lock'],
		{ env: V2_ENV, stdio: 'ignore' }
	);
	await expect(async () => expect((await fetch(V2)).ok).toBe(true)).toPass({ timeout: 30_000 });
	await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
	origin = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/`;
});

test.afterAll(() => {
	v2Server?.kill();
	proxy.closeAllConnections();
	proxy.close();
});

/** Version of each stored shell, read from the start page it would answer with. */
const storedApps = (page: Page) =>
	page.evaluate(async () => {
		const names = (await caches.keys()).filter((name) => name.startsWith('be-shell-'));
		return Promise.all(
			names.map(async (name) => {
				const html = await (await (await caches.open(name)).match('/'))?.text();
				return html?.match(/entry\/app\.[\w-]+/)?.[0] ?? 'incomplete';
			})
		);
	});
const runningApp = (page: Page) =>
	page.evaluate(() => document.documentElement.outerHTML.match(/entry\/app\.[\w-]+/)?.[0]);

async function expectWorkingApp(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Suche', exact: true }).click();
	await page.getByRole('searchbox').fill('Pumpernickel');
	await expect(page.getByText('Pumpernickel', { exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
}

test('an interrupted update and a hanging server never block the installed app', async ({ page }) => {
	test.setTimeout(120_000);
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
	});

	await page.goto(origin);
	await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
	const [v1] = await storedApps(page);
	expect(v1).toContain('entry/app.');

	// The new start page arrives, the rest of the update does not.
	setMode('v2-interrupted');
	await page.goto(origin);
	await expect.poll(() => interrupted).toBeGreaterThan(0);
	await expect.poll(() => storedApps(page)).toEqual([v1]);

	setMode('down');
	await page.goto(origin);
	expect(await runningApp(page)).toBe(v1);
	await expectWorkingApp(page);

	// Weak network: the connection is accepted, but no answer ever comes.
	setMode('hanging');
	const startedAt = Date.now();
	await page.goto(origin, { waitUntil: 'commit' });
	await expectWorkingApp(page);
	expect(Date.now() - startedAt).toBeLessThan(10_000);
	await expect.poll(() => hanging).toBeGreaterThan(0);

	// The next attempt gets through; the version after it starts offline as well.
	setMode('v2');
	await page.goto(origin);
	await expect.poll(() => storedApps(page), { timeout: 30_000 }).toHaveLength(2);
	setMode('down');
	await page.goto(origin);
	const v2 = await runningApp(page);
	expect(v2).not.toBe(v1);
	await expectWorkingApp(page);
	await expect.poll(() => storedApps(page)).toEqual([v2]);
});
