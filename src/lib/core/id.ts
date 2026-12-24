let counter = 0;

/** `crypto.randomUUID` only exists in secure contexts (not on a phone hitting the LAN dev server). */
export function createId(prefix: string): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return `${prefix}-${crypto.randomUUID()}`;
	}
	counter += 1;
	return `${prefix}-${Date.now()}-${counter}-${Math.random().toString(36).slice(2, 7)}`;
}
