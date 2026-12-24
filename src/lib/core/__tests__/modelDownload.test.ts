import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchModelWithCache } from '../ml/cache.ts';

const modelOf = (content: Uint8Array) => ({
  key: 'model.onnx',
  url: 'https://example.test/model',
  bytes: content.byteLength,
  sha256: createHash('sha256').update(content).digest('hex'),
});
const TEN_ONES = modelOf(new Uint8Array(10).fill(1));

/** Sends `chunks` single bytes, one every `intervalMs`. */
function stubDownload(intervalMs: number, chunks: number) {
  vi.stubGlobal('fetch', async (_url: string, { signal }: { signal: AbortSignal }) => {
    let sent = 0;
    return new Response(
      new ReadableStream({
        start(controller) {
          signal.addEventListener('abort', () => controller.error(signal.reason));
        },
        pull: (controller) =>
          new Promise<void>((resolve) => {
            setTimeout(() => {
              if (signal.aborted) return resolve();
              controller.enqueue(new Uint8Array([1]));
              if (++sent === chunks) controller.close();
              resolve();
            }, intervalMs);
          }),
      })
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('caches', undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('model download timeout', () => {
  it('lets a slow but steady download run past two minutes', async () => {
    stubDownload(20_000, 10);
    const result = fetchModelWithCache(TEN_ONES);
    await vi.advanceTimersByTimeAsync(210_000);
    expect((await result).buffer.byteLength).toBe(10);
  });

  it('aborts when no data arrives', async () => {
    stubDownload(60_000, 1);
    const result = expect(
      fetchModelWithCache(TEN_ONES)
    ).rejects.toThrow('Zeitüberschreitung');
    await vi.advanceTimersByTimeAsync(31_000);
    await result;
  });
});

describe('model integrity', () => {
  it.each([
    ['a truncated file', [1, 2]],
    ['other content of the same size', [1, 2, 4]],
  ])('rejects %s', async (_name, bytes) => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(bytes)));
    await expect(fetchModelWithCache(modelOf(new Uint8Array([1, 2, 3])))).rejects.toThrow(
      'beschädigt'
    );
  });
});
