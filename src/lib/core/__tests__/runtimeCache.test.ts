import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { RUNTIME_CACHE_NAME, refreshRuntimeCache } from '../../../service-worker/runtimeCache.ts';

const ORIGIN = 'https://app.test';
const ORT = `${ORIGIN}/ort/ort.wasm`;
const absolute = (key: RequestInfo | URL) =>
  new URL(key instanceof Request ? key.url : String(key), ORIGIN).href;

let stores: Map<string, Map<string, string>>;
let server: Record<string, string>;
let requested: Request[];

function fakeCache(entries: Map<string, string>) {
  return {
    match: async (key: string) => {
      const body = entries.get(absolute(key));
      return body === undefined ? undefined : new Response(body);
    },
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    delete: async (key: string) => entries.delete(absolute(key)),
    put: async (key: string, response: Response) =>
      void entries.set(absolute(key), await response.text()),
    addAll: async (requests: Request[]) => {
      requested.push(...requests);
      const bodies = requests.map((request) => {
        const body = server[request.url];
        if (body === undefined) throw new TypeError('Failed to fetch');
        return [request.url, body] as const;
      });
      for (const [url, body] of bodies) entries.set(url, body);
    },
  };
}

beforeEach(() => {
  stores = new Map();
  requested = [];
  server = { [ORT]: 'new' };
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return fakeCache(stores.get(name)!);
    },
    delete: async (name: string) => stores.delete(name),
  });
});
afterEach(() => vi.unstubAllGlobals());

const paths = new Set(['/ort/ort.wasm']);
const seed = (entries: [string, string][]) => stores.set(RUNTIME_CACHE_NAME, new Map(entries));
const cached = (url: string) => stores.get(RUNTIME_CACHE_NAME)?.get(url);

describe('refreshRuntimeCache', () => {
  it('replaces cached files past the HTTP cache and drops files no longer shipped', async () => {
    seed([[ORT, 'old'], [`${ORIGIN}/ort/removed.wasm`, 'old']]);
    await refreshRuntimeCache('v2', paths);

    expect(cached(ORT)).toBe('new');
    expect(cached(`${ORIGIN}/ort/removed.wasm`)).toBeUndefined();
    expect(requested.map((request) => request.cache)).toEqual(['no-cache']);
    expect([...stores.keys()]).toEqual([RUNTIME_CACHE_NAME]);
  });

  it('downloads nothing while the version is unchanged', async () => {
    seed([[ORT, 'old']]);
    await refreshRuntimeCache('v2', paths);
    await refreshRuntimeCache('v2', paths);
    expect(requested).toHaveLength(1);
  });

  it('keeps the old files and retries after a failed download', async () => {
    seed([[ORT, 'old']]);
    server = {};
    await expect(refreshRuntimeCache('v2', paths)).rejects.toThrow();
    expect(cached(ORT)).toBe('old');

    server = { [ORT]: 'new' };
    await refreshRuntimeCache('v2', paths);
    expect(cached(ORT)).toBe('new');
  });
});
