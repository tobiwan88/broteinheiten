import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	return json(
		{
			ok: true,
			app: 'broteinheiten',
			version: '0.2.0',
			runtime: 'sveltekit',
			timestamp: new Date().toISOString(),
		},
		{
			headers: {
				'Cache-Control': 'no-store',
			},
		}
	);
};
