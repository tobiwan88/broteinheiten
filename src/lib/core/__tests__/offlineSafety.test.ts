import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchModelWithCache, getModelCacheStatus } from '../ml/cache.ts';
import { parsePortionInput } from '../../state/customFoods.svelte.ts';

function fakeOpfs(files: Map<string, Uint8Array>) {
  const fileHandle = (name: string) => ({
    kind: 'file',
    getFile: async () => new File([files.get(name)!.slice()], name),
  });
  const dir = {
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      if (!files.has(name)) {
        if (!options?.create) throw new Error('NotFoundError');
        files.set(name, new Uint8Array());
      }
      return fileHandle(name);
    },
    removeEntry: async (name: string) => void files.delete(name),
    async *entries() {
      for (const name of files.keys()) yield [name, fileHandle(name)];
    },
  };
  return { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => dir }) } };
}

afterEach(() => vi.unstubAllGlobals());

describe('half-written model file', () => {
  it('is neither reported as cached nor loaded', async () => {
    const files = new Map([
      ['model.onnx', new Uint8Array([1])],
      ['model.onnx.partial', new Uint8Array()],
    ]);
    vi.stubGlobal('navigator', fakeOpfs(files));
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1, 2, 3])));

    expect((await getModelCacheStatus()).cachedModels).toEqual([]);
    const result = await fetchModelWithCache({
      key: 'model.onnx',
      url: 'https://example.test/model',
      bytes: 3,
      sha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',
    });
    expect(result.fromCache).toBe(false);
    expect(result.buffer.byteLength).toBe(3);
  });
});

describe('custom portion input', () => {
  it('rejects thousands separators instead of reading them as decimals', () => {
    expect(parsePortionInput('1.000')).toBeNull();
    expect(parsePortionInput('1,000')).toBeNull();
    expect(parsePortionInput('1000')).toBe(1000);
    expect(parsePortionInput('80,5')).toBe(80.5);
  });
});
