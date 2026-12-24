export const SHELL_PREFIX = 'be-shell-';
/** Entry in the current shell: the pages that were open when it took over, and their shells. */
const TAKEOVER_PATH = '/__takeover';

interface Takeover {
	clients: string[];
	shells: string[];
}

async function previousShells(current: string): Promise<string[]> {
	const names = await caches.keys();
	return names.filter((name) => name.startsWith(SHELL_PREFIX) && name !== current).reverse();
}

/** On activation: keeps older shells while pages opened before the update may need them. */
export async function keepShellsInUse(
	current: string,
	openClients: readonly { id: string }[]
): Promise<void> {
	const names = await caches.keys();
	const shells = await previousShells(current);
	const unused = names.filter((name) => name.startsWith('workbox-'));
	if (openClients.length === 0) unused.push(...shells);
	await Promise.all(unused.map((name) => caches.delete(name)));
	if (openClients.length === 0) return;
	const takeover: Takeover = { clients: openClients.map(({ id }) => id), shells };
	await (await caches.open(current)).put(TAKEOVER_PATH, new Response(JSON.stringify(takeover)));
}

/**
 * Deletes older shells once every page from before the update is closed or reloaded.
 * Only the recorded ones: any other shell belongs to an update that is being installed.
 */
export async function dropUnusedShells(
	current: string,
	isOpen: (clientId: string) => Promise<boolean>
): Promise<void> {
	const shell = await caches.open(current);
	const record = await shell.match(TAKEOVER_PATH);
	if (!record) return;
	const { clients, shells } = (await record.json()) as Takeover;
	if ((await Promise.all(clients.map(isOpen))).includes(true)) return;
	await Promise.all(shells.map((name) => caches.delete(name)));
	await shell.delete(TAKEOVER_PATH);
}

/** Finds a file with a content hash in its name, which is why any older shell may answer. */
export async function matchPreviousShells(
	current: string,
	request: Request
): Promise<Response | undefined> {
	for (const name of await previousShells(current)) {
		const cached = await (await caches.open(name)).match(request, { ignoreVary: true });
		if (cached) return cached;
	}
	return undefined;
}
