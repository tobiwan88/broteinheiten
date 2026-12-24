import { json } from '@sveltejs/kit';
import {
	OFF_USER_AGENT,
	buildOffProductUrl,
	normalizeOffProduct,
	type OffApiResponse,
} from '#lib/core/ml/off.ts';
import type { RequestHandler } from './$types';

const BARCODE_PATTERN = /^\d{8,14}$/;
const OFF_TIMEOUT_MS = 5000;
const CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800';

export const GET: RequestHandler = async ({ params, fetch }) => {
	const code = (params.code ?? '').trim();
	if (!BARCODE_PATTERN.test(code)) {
		return json({ barcode: code, source: 'error' }, { status: 400 });
	}

	const controller = new AbortController();
	const timer = globalThis.setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

	try {
		const response = await fetch(buildOffProductUrl(code), {
			method: 'GET',
			signal: controller.signal,
			headers: {
				Accept: 'application/json',
				'User-Agent': OFF_USER_AGENT,
			},
		});

		if (response.status === 404) {
			return json(
				{
					barcode: code,
					source: 'not-found',
				},
				{
					status: 200,
					headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
				}
			);
		}

		if (!response.ok) {
			return json({ barcode: code, source: 'error' }, { status: 502 });
		}

		const data = (await response.json()) as OffApiResponse;
		const normalized = normalizeOffProduct(code, data);

		return json(normalized, {
			status: 200,
			headers: {
				'Cache-Control':
					normalized.source === 'openfoodfacts'
						? CACHE_CONTROL
						: 'public, s-maxage=3600, stale-while-revalidate=86400',
			},
		});
	} catch (err) {
		const isAbort = err instanceof Error && err.name === 'AbortError';
		return json({ barcode: code, source: 'error' }, { status: isAbort ? 504 : 502 });
	} finally {
		globalThis.clearTimeout(timer);
	}
};
