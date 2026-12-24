import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchModelWithCache } from '../ml/cache.ts';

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
    const result = fetchModelWithCache('model.onnx', 'https://example.test/model');
    await vi.advanceTimersByTimeAsync(210_000);
    expect((await result).buffer.byteLength).toBe(10);
  });

  it('aborts when no data arrives', async () => {
    stubDownload(60_000, 1);
    const result = expect(
      fetchModelWithCache('model.onnx', 'https://example.test/model')
    ).rejects.toThrow('Zeitüberschreitung');
    await vi.advanceTimersByTimeAsync(31_000);
    await result;
  });
});
