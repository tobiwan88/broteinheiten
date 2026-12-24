import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dropUnusedShells,
  keepShellsInUse,
  matchPreviousShells,
} from '../../../service-worker/previousShells.ts';

const ORIGIN = 'https://app.test';
const OLD_WORKER = `${ORIGIN}/_app/immutable/workers/vision.worker-OLD.js`;
const absolute = (key: RequestInfo | URL) =>
  new URL(key instanceof Request ? key.url : String(key), ORIGIN).href;

let stores: Map<string, Map<string, string>>;

beforeEach(() => {
  stores = new Map([
    ['be-shell-v1', new Map([[OLD_WORKER, 'old worker']])],
    ['be-shell-v2', new Map()],
    ['broteinheiten-models-v1', new Map()],
    ['workbox-precache', new Map()],
  ]);
  vi.stubGlobal('caches', {
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      const entries = stores.get(name) ?? new Map<string, string>();
      stores.set(name, entries);
      return {
        match: async (key: string) => {
          const body = entries.get(absolute(key));
          return body === undefined ? undefined : new Response(body);
        },
        put: async (key: string, response: Response) =>
          void entries.set(absolute(key), await response.text()),
        delete: async (key: string) => entries.delete(absolute(key)),
      };
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const loadOldWorker = async (current = 'be-shell-v2') =>
  (await matchPreviousShells(current, new Request(OLD_WORKER)))?.text();
const openPages = (...open: string[]) => async (id: string) => open.includes(id);

describe('shell of the previous version', () => {
  it('still serves the vision worker of a page that stays open during an update', async () => {
    await keepShellsInUse('be-shell-v2', [{ id: 'old-a' }, { id: 'old-b' }]);
    await dropUnusedShells('be-shell-v2', openPages('old-b', 'new'));
    expect(await loadOldWorker()).toBe('old worker');
  });

  it('is deleted once the last old page is gone, and nothing else is', async () => {
    await keepShellsInUse('be-shell-v2', [{ id: 'old-a' }]);
    await dropUnusedShells('be-shell-v2', openPages('new'));
    expect(await loadOldWorker()).toBeUndefined();
    expect([...stores.keys()]).toEqual(['be-shell-v2', 'broteinheiten-models-v1']);
    expect(stores.get('be-shell-v2')?.size).toBe(0);
  });

  it('is deleted at once when no page is open', async () => {
    await keepShellsInUse('be-shell-v2', []);
    expect(await loadOldWorker()).toBeUndefined();
  });

  it('survives a second update while the first page is still open', async () => {
    await keepShellsInUse('be-shell-v2', [{ id: 'old-a' }]);
    await keepShellsInUse('be-shell-v3', [{ id: 'old-a' }, { id: 'v2-page' }]);
    await dropUnusedShells('be-shell-v3', openPages('old-a'));
    expect(await loadOldWorker('be-shell-v3')).toBe('old worker');
  });

  it('leaves the shell of an update alone that is being installed', async () => {
    await keepShellsInUse('be-shell-v2', [{ id: 'old-a' }]);
    stores.set('be-shell-v3', new Map([[OLD_WORKER, 'next worker']]));
    await dropUnusedShells('be-shell-v2', openPages('new'));
    expect([...stores.keys()]).toEqual(['be-shell-v2', 'broteinheiten-models-v1', 'be-shell-v3']);
  });
});
