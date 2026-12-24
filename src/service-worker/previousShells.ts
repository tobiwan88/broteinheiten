export const SHELL_PREFIX = 'be-shell-';
/** Entry in the current shell: ids of the pages that were open when it took over. */
const PREVIOUS_CLIENTS_PATH = '/__previous-clients';

async function previousShells(current: string): Promise<string[]> {
	const names = await caches.keys();
	return names.filter((name) => name.startsWith(SHELL_PREFIX) && name !== current).reverse();
}

async function dropPreviousShells(current: string): Promise<void> {
	await Promise.all((await previousShells(current)).map((name) => caches.delete(name)));
	await (await caches.open(current)).delete(PREVIOUS_CLIENTS_PATH);
}

/** On activation: keeps older shells while pages opened before the update may need them. */
export async function keepShellsInUse(
	current: string,
	openClients: readonly { id: string }[]
): Promise<void> {
	const names = await caches.keys();
	await Promise.all(
		names.filter((name) => name.startsWith('workbox-')).map((name) => caches.delete(name))
	);
	if (openClients.length === 0) return dropPreviousShells(current);
	const ids = JSON.stringify(openClients.map(({ id }) => id));
	await (await caches.open(current)).put(PREVIOUS_CLIENTS_PATH, new Response(ids));
}

/** Deletes older shells once every page from before the update is closed or reloaded. */
export async function dropUnusedShells(
	current: string,
	isOpen: (clientId: string) => Promise<boolean>
): Promise<void> {
	const record = await (await caches.open(current)).match(PREVIOUS_CLIENTS_PATH);
	if (!record) return;
	const ids = (await record.json()) as string[];
	const open = await Promise.all(ids.map(isOpen));
	if (!open.includes(true)) await dropPreviousShells(current);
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
