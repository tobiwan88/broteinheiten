export const hasBrowser = (): boolean => typeof window !== 'undefined';

export interface ReadResult<T> {
	value: T;
	/** False when stored data was unreadable and left out */
	complete: boolean;
}

/** Reads each item on its own, so one broken record does not take the others with it. */
export function readList<T extends { id: string }>(
	data: unknown,
	readItem: (raw: unknown) => T | null
): ReadResult<T[]> {
	if (!Array.isArray(data)) return { value: [], complete: false };
	const byId = new Map<string, T>();
	for (const raw of data) {
		const item = readItem(raw);
		if (item && !byId.has(item.id)) byId.set(item.id, item);
	}
	return { value: [...byId.values()], complete: byId.size === data.length };
}
