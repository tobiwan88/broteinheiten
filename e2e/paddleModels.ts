import { existsSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext } from '@playwright/test';

/** Copies left by the benchmark (`scripts/bench/ppocr/`), by repository; without them the tests download. */
const LOCAL_COPIES: Record<string, string> = {
	'PP-OCRv6_tiny_det_onnx': 'det-v6t',
	'PP-OCRv6_tiny_rec_onnx': 'rec-v6t',
	'eslav_PP-OCRv5_mobile_rec_onnx': 'rec-eslav-v5',
	'PP-OCRv6_tiny_rec_cyrillic_onnx': 'rec-cyr-v6t',
};

/** Lists the PP-OCR files that get requested, as "repository/file". */
export async function watchPaddleModels(context: BrowserContext): Promise<string[]> {
	const requested: string[] = [];
	await context.route(/huggingface\.co\/.*PP-OCR/, async (route) => {
		const [, repository = '', file = ''] = /([^/]+)\/resolve\/[0-9a-f]{40}\/(.+)$/.exec(route.request().url()) ?? [];
		requested.push(`${repository}/${file}`);
		const copy = path.join('.cache/ppocr-models', LOCAL_COPIES[repository] ?? '', file);
		if (!existsSync(copy)) return route.continue();
		return route.fulfill({
			path: copy,
			headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream' },
		});
	});
	return requested;
}

export async function usePaddle(context: BrowserContext): Promise<void> {
	await context.addInitScript(() => localStorage.setItem('be_ocr_engine', 'paddle'));
}
