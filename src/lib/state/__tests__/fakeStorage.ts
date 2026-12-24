import { vi } from 'vitest';

/** In-memory localStorage whose writes can be made to fail. */
export function stubStorage() {
	const data = new Map<string, string>();
	const storage = {
		data,
		full: false,
		json: (key: string): unknown => JSON.parse(data.get(key) ?? 'null'),
		getItem: (key: string) => data.get(key) ?? null,
		setItem(key: string, value: string) {
			if (storage.full) throw new Error('QuotaExceededError');
			data.set(key, value);
		},
		removeItem: (key: string) => void data.delete(key),
	};
	vi.stubGlobal('window', { localStorage: storage });
	return storage;
}
