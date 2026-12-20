import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const BARCODE_PATTERN = /^\d{8,14}$/;
const OFF_TIMEOUT_MS = 5000;
const USER_AGENT = 'BroteinheitenPWA/0.2 (+https://broteinheiten.vercel.app)';
const CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800';

interface OffApiResponse {
	status?: number;
	product?: {
		product_name?: string;
		brands?: string;
		serving_size?: string;
		serving_quantity?: number | string;
		image_front_small_url?: string;
		nutriments?: {
			carbohydrates_100g?: number | string;
			sugars_100g?: number | string;
			carbohydrates_serving?: number | string;
		};
	};
}

function toFiniteNumber(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 10) / 10;
	if (typeof value === 'string') {
		const parsed = Number.parseFloat(value.replace(',', '.'));
		if (Number.isFinite(parsed)) return Math.round(parsed * 10) / 10;
	}
	return undefined;
}

function parseServingGrams(servingSize?: string, servingQuantity?: unknown): number | undefined {
	const fromQty = toFiniteNumber(servingQuantity);
	if (fromQty !== undefined && fromQty > 0) return fromQty;
	if (!servingSize) return undefined;
	const match = servingSize.match(/([0-9]+(?:[.,][0-9]+)?)\s*(?:g|ml)\b/i);
	if (!match?.[1]) return undefined;
	const parsed = Number.parseFloat(match[1].replace(',', '.'));
	return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10) / 10 : undefined;
}

export const GET: RequestHandler = async ({ params, fetch }) => {
	const code = (params.code ?? '').trim();
	if (!BARCODE_PATTERN.test(code)) {
		return json(
			{
				barcode: code,
				source: 'error',
				error: 'Ungültiger Barcode (erwartet 8–14 Ziffern).',
			},
			{ status: 400 }
		);
	}

	const controller = new AbortController();
	const timer = globalThis.setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

	try {
		const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
			code
		)}.json?fields=product_name,brands,serving_size,serving_quantity,nutriments,image_front_small_url`;

		const response = await fetch(url, {
			method: 'GET',
			signal: controller.signal,
			headers: {
				Accept: 'application/json',
				'User-Agent': USER_AGENT,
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
			return json(
				{
					barcode: code,
					source: 'error',
					error: `Open Food Facts HTTP ${response.status}`,
				},
				{ status: 502 }
			);
		}

		const data = (await response.json()) as OffApiResponse;
		if (data.status !== 1 || !data.product) {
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

		const product = data.product;
		const nutriments = product.nutriments;
		const khPer100g = toFiniteNumber(nutriments?.carbohydrates_100g);
		const sugarPer100g = toFiniteNumber(nutriments?.sugars_100g);
		const servingGrams = parseServingGrams(product.serving_size, product.serving_quantity);
		let khPerServing = toFiniteNumber(nutriments?.carbohydrates_serving);
		if (khPerServing === undefined && khPer100g !== undefined && servingGrams !== undefined) {
			khPerServing = Math.round(((khPer100g * servingGrams) / 100) * 10) / 10;
		}

		return json(
			{
				barcode: code,
				source: 'openfoodfacts',
				productName: product.product_name?.trim() || undefined,
				brands: product.brands?.trim() || undefined,
				imageUrl: product.image_front_small_url || undefined,
				servingSizeText: product.serving_size?.trim() || undefined,
				servingGrams,
				khPer100g,
				sugarPer100g,
				khPerServing,
			},
			{
				status: 200,
				headers: {
					'Cache-Control': CACHE_CONTROL,
				},
			}
		);
	} catch (err) {
		const isAbort = err instanceof Error && err.name === 'AbortError';
		return json(
			{
				barcode: code,
				source: 'error',
				error: isAbort
					? 'Zeitüberschreitung bei Open Food Facts (5 s).'
					: err instanceof Error
						? err.message
						: 'Unbekannter Fehler bei der Barcode-Abfrage.',
			},
			{ status: isAbort ? 504 : 502 }
		);
	} finally {
		globalThis.clearTimeout(timer);
	}
};
