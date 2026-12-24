import type { PaddleRequest, PaddleResponse, PaddleResults, PaddleTask } from './paddle.worker.ts';
import paddleWorkerUrl from './paddle.worker.ts?worker&url';

export type PaddleProgress = (stage: 'download' | 'read', progress: number) => void;

interface Pending {
  resolve: (result: PaddleResults[keyof PaddleResults]) => void;
  reject: (err: Error) => void;
}

let active: { close(): void } | null = null;

/** One worker for one reading; `close()` frees all its memory. */
export class PaddleClient {
  /** Time spent on downloads so far */
  downloadMs = 0;

  readonly #worker = new Worker(paddleWorkerUrl, { type: 'module' });
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;

  constructor(onProgress?: PaddleProgress) {
    this.#worker.addEventListener('message', ({ data }: MessageEvent<PaddleResponse>) => {
      const request = this.#pending.get(data.requestId);
      if (!request) return;
      if (data.type === 'progress') return onProgress?.(data.stage, data.progress);
      this.#pending.delete(data.requestId);
      if (data.type === 'error') return request.reject(new Error(data.message));
      this.downloadMs += data.downloadMs;
      request.resolve(data.result);
    });
    this.#worker.addEventListener('error', ({ message }) =>
      this.close(message || 'Paddle-Worker abgestürzt.')
    );
  }

  run<T extends PaddleTask>(task: T, transfer: Transferable[] = []): Promise<PaddleResults[T['type']]> {
    if (active !== this) return Promise.reject(new Error('Paddle-Worker wurde beendet.'));
    const requestId = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(requestId, {
        // The worker answers every task with its own kind of result
        resolve: (result) => resolve(result as PaddleResults[T['type']]),
        reject,
      });
      this.#worker.postMessage({ ...task, requestId } satisfies PaddleRequest, transfer);
    });
  }

  close(reason = 'Paddle-Worker wurde beendet.'): void {
    this.#worker.terminate();
    if (active === this) active = null;
    for (const { reject } of this.#pending.values()) reject(new Error(reason));
    this.#pending.clear();
  }
}

/** Starts a worker; there is never more than one. */
export function openPaddleClient(onProgress?: PaddleProgress): PaddleClient {
  active?.close();
  const client = new PaddleClient(onProgress);
  active = client;
  return client;
}

export function terminatePaddleWorker(): void {
  active?.close();
}
