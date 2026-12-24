const OPFS_DIR_NAME = 'broteinheiten-models';
const CACHE_API_NAME = 'broteinheiten-models-v1';
const CACHE_URL_PREFIX = 'https://broteinheiten.local/models/';
// Slow connections may take minutes: abort only when no data arrives.
const STALL_TIMEOUT_MS = 30_000;

export interface CacheStatus {
  backend: 'opfs' | 'cache-api' | 'none';
  cachedModels: { name: string; bytes: number }[];
  totalBytes: number;
}

export interface ModelFile {
  key: string;
  url: string;
  /** Exact size and SHA-256 (hex) of the file at `url` */
  bytes: number;
  sha256: string;
}

export interface FetchModelResult {
  buffer: ArrayBuffer;
  fromCache: boolean;
  downloadMs: number;
}

function sanitizeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function cacheApiKeyUrl(key: string): string {
  return `${CACHE_URL_PREFIX}${encodeURIComponent(sanitizeKey(key))}`;
}

function hasOpfs(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function'
  );
}

function hasCacheApi(): boolean {
  return typeof caches !== 'undefined' && typeof caches.open === 'function';
}

async function getOpfsDir(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (!hasOpfs()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create });
  } catch {
    return null;
  }
}

// Present while a model is being written: a worker can be terminated mid-write.
const PARTIAL_SUFFIX = '.partial';

async function isPartialWrite(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(`${name}${PARTIAL_SUFFIX}`);
    return true;
  } catch {
    return false;
  }
}

async function readFromOpfs(key: string): Promise<ArrayBuffer | null> {
  const dir = await getOpfsDir(false);
  if (!dir) return null;
  try {
    const handle = await dir.getFileHandle(sanitizeKey(key), { create: false });
    const file = await handle.getFile();
    if (file.size === 0 || (await isPartialWrite(dir, sanitizeKey(key)))) return null;
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

interface SyncAccessHandleLike {
  truncate(newSize: number): void;
  write(buffer: BufferSource, options?: { at?: number }): number;
  flush(): void;
  close(): void;
}

type OpfsFileHandleWithSync = FileSystemFileHandle & {
  createSyncAccessHandle?: () => Promise<SyncAccessHandleLike>;
};

async function writeOpfsFile(
  dir: FileSystemDirectoryHandle,
  key: string,
  data: Uint8Array<ArrayBuffer>
): Promise<boolean> {
  let handle: OpfsFileHandleWithSync;
  try {
    handle = (await dir.getFileHandle(sanitizeKey(key), { create: true })) as OpfsFileHandleWithSync;
  } catch {
    return false;
  }

  // Primary path for Web Workers (fixes Safari/WebKit createWritable() UnknownError)
  if ('createSyncAccessHandle' in handle && typeof handle.createSyncAccessHandle === 'function') {
    let syncHandle: SyncAccessHandleLike | null = null;
    try {
      syncHandle = await handle.createSyncAccessHandle();
      syncHandle.truncate(0);
      if (syncHandle.write(data, { at: 0 }) !== data.byteLength) {
        throw new Error('Short write');
      }
      syncHandle.flush();
      return true;
    } catch {
      // Fall through to createWritable()
    } finally {
      if (syncHandle) {
        try {
          syncHandle.close();
        } catch {
          // Ignore close errors
        }
      }
    }
  }

  let writable: FileSystemWritableFileStream | null = null;
  try {
    if (typeof handle.createWritable !== 'function') {
      return false;
    }
    writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    return true;
  } catch {
    if (writable) {
      try {
        await writable.abort();
      } catch {
        // Ignore abort errors
      }
    }
    return false;
  }
}

async function writeBufferToOpfs(key: string, data: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const dir = await getOpfsDir(true);
  if (!dir) return false;
  const marker = `${sanitizeKey(key)}${PARTIAL_SUFFIX}`;
  try {
    await dir.getFileHandle(marker, { create: true });
    if (!(await writeOpfsFile(dir, key, data))) return false;
    await dir.removeEntry(marker);
    return true;
  } catch {
    return false;
  }
}

async function readFromCacheApi(key: string): Promise<ArrayBuffer | null> {
  if (!hasCacheApi()) return null;
  try {
    const cache = await caches.open(CACHE_API_NAME);
    const resp = await cache.match(cacheApiKeyUrl(key));
    if (!resp) return null;
    const buffer = await resp.arrayBuffer();
    return buffer.byteLength > 0 ? buffer : null;
  } catch {
    return null;
  }
}

async function writeBufferToCacheApi(key: string, data: Uint8Array<ArrayBuffer>): Promise<boolean> {
  if (!hasCacheApi()) return false;
  try {
    const cache = await caches.open(CACHE_API_NAME);
    const response = new Response(data, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(data.byteLength),
      },
    });
    await cache.put(cacheApiKeyUrl(key), response);
    return true;
  } catch {
    return false;
  }
}

function concatChunks(chunks: Uint8Array[], totalBytes: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(totalBytes));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Rejects a truncated or replaced download before it is stored or run. */
async function verifyModel(data: Uint8Array<ArrayBuffer>, model: ModelFile): Promise<void> {
  let intact = data.byteLength === model.bytes;
  if (intact) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    intact = hex === model.sha256;
  }
  if (!intact) throw new Error(`Modell-Download beschädigt (Prüfsumme) für ${model.key}`);
}

/**
 * Lädt eine große ONNX-Modelldatei mit Streaming-Download und persistentem Cache.
 * Bevorzugt OPFS (ohne unnötige Buffer-Duplikate), mit Fallback auf Cache API.
 * Downloads werden gegen Größe und SHA-256 geprüft, Cache-Treffer gegen die Größe.
 */
export async function fetchModelWithCache(
  model: ModelFile,
  onProgress?: (loaded: number, total?: number) => void
): Promise<FetchModelResult> {
  const { key, url } = model;
  const opfsHit = await readFromOpfs(key);
  if (opfsHit?.byteLength === model.bytes) {
    onProgress?.(opfsHit.byteLength, opfsHit.byteLength);
    return { buffer: opfsHit, fromCache: true, downloadMs: 0 };
  }

  const cacheHit = await readFromCacheApi(key);
  if (cacheHit?.byteLength === model.bytes) {
    onProgress?.(cacheHit.byteLength, cacheHit.byteLength);
    return { buffer: cacheHit, fromCache: true, downloadMs: 0 };
  }

  const startedAt = performance.now();
  const controller = new AbortController();
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  const resetStallTimer = () => {
    globalThis.clearTimeout(stallTimer);
    stallTimer = globalThis.setTimeout(() => controller.abort(), STALL_TIMEOUT_MS);
  };
  const reportProgress = (loaded: number, total?: number) => {
    resetStallTimer();
    onProgress?.(loaded, total);
  };
  resetStallTimer();

  let merged: Uint8Array<ArrayBuffer>;
  try {
    const response = await fetch(url, { mode: 'cors', signal: controller.signal });
    resetStallTimer();
    if (!response.ok) {
      throw new Error(`Modell-Download fehlgeschlagen (HTTP ${response.status}) für ${key}`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    const parsedTotal = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : NaN;
    const totalBytes = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : undefined;

    if (response.body) {
      const reader = response.body.getReader();
      let loaded = 0;

      try {
        if (totalBytes !== undefined) {
          // Pre-allocate once to avoid duplicating large model buffers in RAM on iOS
          const prealloc = new Uint8Array(new ArrayBuffer(totalBytes));
          let overflow: Uint8Array[] | null = null;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;

            if (!overflow && loaded + value.byteLength <= prealloc.byteLength) {
              prealloc.set(value, loaded);
            } else {
              if (!overflow) {
                overflow = loaded > 0 ? [prealloc.slice(0, loaded)] : [];
              }
              overflow.push(value);
            }
            loaded += value.byteLength;
            reportProgress(loaded, totalBytes);
          }

          if (overflow) {
            merged = concatChunks(overflow, loaded);
          } else if (loaded === prealloc.byteLength) {
            merged = prealloc;
          } else {
            const exact = new Uint8Array(new ArrayBuffer(loaded));
            exact.set(prealloc.subarray(0, loaded));
            merged = exact;
          }
        } else {
          const chunks: Uint8Array[] = [];
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            chunks.push(value);
            loaded += value.byteLength;
            reportProgress(loaded, undefined);
          }
          merged = concatChunks(chunks, loaded);
        }
      } finally {
        reader.releaseLock();
      }
    } else {
      const raw = await response.arrayBuffer();
      merged = new Uint8Array(raw);
      reportProgress(merged.byteLength, merged.byteLength);
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Modell-Download Zeitüberschreitung (${STALL_TIMEOUT_MS / 1000} s ohne Daten) für ${key}`, {
        cause: err,
      });
    }
    throw err;
  } finally {
    globalThis.clearTimeout(stallTimer);
  }

  const downloadMs = Math.round(performance.now() - startedAt);
  await verifyModel(merged, model);

  // Persist without duplicating buffer; OPFS first, Cache API fallback
  const savedOpfs = await writeBufferToOpfs(key, merged);
  if (!savedOpfs) {
    await writeBufferToCacheApi(key, merged);
  }

  return {
    buffer: merged.buffer,
    fromCache: false,
    downloadMs,
  };
}

async function listOpfsEntries(): Promise<{ name: string; bytes: number }[]> {
  const dir = await getOpfsDir(false);
  if (!dir) return [];
  const entries: { name: string; bytes: number }[] = [];
  try {
    // WebKit/TS typing for FileSystemDirectoryHandle.entries()
    const iterable = dir as FileSystemDirectoryHandle & {
      entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    if (typeof iterable.entries !== 'function') return [];
    for await (const [name, handle] of iterable.entries()) {
      if (handle.kind === 'file') {
        if (name.endsWith(PARTIAL_SUFFIX) || (await isPartialWrite(dir, name))) continue;
        const file = await (handle as FileSystemFileHandle).getFile();
        entries.push({ name, bytes: file.size });
      }
    }
  } catch {
    return [];
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

async function listCacheApiEntries(): Promise<{ name: string; bytes: number }[]> {
  if (!hasCacheApi()) return [];
  try {
    const exists = await caches.has(CACHE_API_NAME);
    if (!exists) return [];
    const cache = await caches.open(CACHE_API_NAME);
    const requests = await cache.keys();
    const entries: { name: string; bytes: number }[] = [];
    for (const req of requests) {
      const resp = await cache.match(req);
      if (!resp) continue;
      const cl = resp.headers.get('content-length');
      let bytes = cl ? Number.parseInt(cl, 10) : NaN;
      if (!Number.isFinite(bytes) || bytes < 0) {
        const blob = await resp.blob();
        bytes = blob.size;
      }
      const rawName = req.url.startsWith(CACHE_URL_PREFIX)
        ? decodeURIComponent(req.url.slice(CACHE_URL_PREFIX.length))
        : req.url;
      entries.push({ name: rawName, bytes });
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function getModelCacheStatus(): Promise<CacheStatus> {
  const opfsEntries = (await listOpfsEntries()).filter((entry) => entry.bytes > 0);
  if (opfsEntries.length > 0) {
    return {
      backend: 'opfs',
      cachedModels: opfsEntries,
      totalBytes: opfsEntries.reduce((sum, item) => sum + item.bytes, 0),
    };
  }

  const cacheEntries = await listCacheApiEntries();
  if (cacheEntries.length > 0) {
    return {
      backend: 'cache-api',
      cachedModels: cacheEntries,
      totalBytes: cacheEntries.reduce((sum, item) => sum + item.bytes, 0),
    };
  }

  const backend: CacheStatus['backend'] = hasOpfs()
    ? 'opfs'
    : hasCacheApi()
      ? 'cache-api'
      : 'none';

  return {
    backend,
    cachedModels: [],
    totalBytes: 0,
  };
}

export async function clearModelCache(): Promise<void> {
  if (hasOpfs()) {
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(OPFS_DIR_NAME, { recursive: true });
    } catch {
      // Directory might not exist yet or OPFS unavailable
    }
  }

  if (hasCacheApi()) {
    try {
      await caches.delete(CACHE_API_NAME);
    } catch {
      // Ignore deletion errors
    }
  }
}
