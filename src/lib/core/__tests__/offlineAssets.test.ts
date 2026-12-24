import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureCachedAsset } from '../offlineAssets.ts';

const URL_PATH = '/ort/a.wasm';
let stored: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  stored = new Map();
  const cache = {
    match: async (url: string) => (stored.has(url) ? new Response(stored.get(url)) : undefined),
    put: async (url: string, response: Response) => void stored.set(url, await response.text()),
  };
  vi.stubGlobal('caches', { open: async () => cache, keys: async () => [] });
  vi.stubGlobal('navigator', {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Sends `chunks` pieces 20 s apart, then ends or hangs. */
function stubSlowFetch(chunks: number, hang = false) {
  const fetchMock = vi.fn(async (_url: string, { signal }: RequestInit) => {
    let sent = 0;
    return new Response(
      new ReadableStream<Uint8Array>({
        start: (stream) => signal?.addEventListener('abort', () => stream.error(signal.reason)),
        async pull(stream) {
          if (sent === chunks) {
            if (hang) return new Promise(() => {});
            return stream.close();
          }
          await new Promise((resolve) => setTimeout(resolve, 20_000));
          sent += 1;
          stream.enqueue(new TextEncoder().encode('x'));
        },
      })
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ensureCachedAsset', () => {
  it('lets a slow download take longer than any fixed limit', async () => {
    const fetchMock = stubSlowFetch(10);
    const done = ensureCachedAsset(URL_PATH);
    await vi.advanceTimersByTimeAsync(210_000);
    await done;
    expect(stored.get(URL_PATH)).toBe('x'.repeat(10));
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-cache' });
    await ensureCachedAsset(URL_PATH);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives up on a stalled download and stores nothing', async () => {
    stubSlowFetch(1, true);
    const failed = expect(ensureCachedAsset(URL_PATH)).rejects.toThrow('Zeitüberschreitung');
    await vi.advanceTimersByTimeAsync(60_000);
    await failed;
    expect(stored.size).toBe(0);
  });
});
