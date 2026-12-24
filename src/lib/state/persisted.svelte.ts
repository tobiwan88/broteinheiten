import { hasBrowser, type ReadResult } from '../core/storage.ts';

/** 'load': some stored data was unreadable (a copy is kept). 'save': the last change is not stored. */
export type StorageError = 'load' | 'save';

interface PersistedOptions<T> {
	key: string;
	/** Read until `key` exists, then removed after the first successful write */
	legacyKey?: string;
	empty: T;
	read: (data: unknown) => ReadResult<T>;
	/** Keep a change in memory when it cannot be stored, instead of rejecting it */
	keepUnsaved?: boolean;
}

/** Keeps the raw text of unreadable data, since the next write would replace it. */
function backup(key: string, raw: string): void {
	try {
		const backupKey = `${key}.backup`;
		const copies = JSON.parse(window.localStorage.getItem(backupKey) ?? '[]') as string[];
		if (copies.includes(raw)) return;
		window.localStorage.setItem(backupKey, JSON.stringify([...copies, raw]));
	} catch {
		// Storage is full or blocked; the 'load' error is shown either way
	}
}

/** One localStorage value as reactive state: validated, cross-tab safe, with visible errors. */
export class PersistedState<T> {
	#options: PersistedOptions<T>;
	#current: T;
	#error = $state<StorageError | null>(null);
	#raw: string | null | undefined;
	#unsaved = false;

	constructor(options: PersistedOptions<T>) {
		this.#options = options;
		this.#current = $state.raw(options.empty);
		this.#load();
	}

	get current(): T {
		return this.#current;
	}

	get error(): StorageError | null {
		return this.#error;
	}

	/** For `storage` events; a null key means the whole storage was cleared. */
	sync(key: string | null): void {
		if (key === null || key === this.#options.key || key === this.#options.legacyKey) this.#load();
	}

	/**
	 * Applies `change` to the latest stored value, so a stale tab cannot overwrite another one.
	 * Returning the same value means "no change". The result says whether the change was applied.
	 */
	update(change: (current: T) => T): boolean {
		this.#load();
		const next = change(this.#current);
		if (next === this.#current) return false;
		const saved = this.#save(next);
		this.#error = saved ? null : 'save';
		if (!saved && !this.#options.keepUnsaved) return false;
		this.#unsaved = !saved;
		this.#current = next;
		return true;
	}

	#load(): void {
		if (!hasBrowser() || this.#unsaved) return;
		const { key, legacyKey, empty, read } = this.#options;
		let raw: string | null;
		try {
			raw = window.localStorage.getItem(key);
			if (raw === null && legacyKey) raw = window.localStorage.getItem(legacyKey);
		} catch {
			this.#error = 'load';
			return;
		}
		if (raw === this.#raw) return;
		this.#raw = raw;

		let result: ReadResult<T> = { value: empty, complete: raw === null };
		try {
			if (raw !== null) result = read(JSON.parse(raw));
		} catch {
			// Not JSON: handled as incomplete below
		}
		if (raw !== null && !result.complete) backup(key, raw);
		this.#current = result.value;
		this.#error = result.complete ? null : 'load';
	}

	#save(value: T): boolean {
		if (!hasBrowser()) return false;
		const { key, legacyKey } = this.#options;
		try {
			const raw = JSON.stringify(value);
			window.localStorage.setItem(key, raw);
			this.#raw = raw;
			if (legacyKey) window.localStorage.removeItem(legacyKey);
			return true;
		} catch {
			return false;
		}
	}
}
