import { beforeEach, describe, expect, it, vi } from 'vitest';

const events: string[] = [];
let rejectLive: ((err: Error) => void) | null = null;

vi.mock('../ml/vision.ts', () => ({
  prepareVisionModel: vi.fn(async () => {
    events.push('prepare');
  }),
  // A live frame stuck on the model download
  runLiveVisionFrame: vi.fn(
    () =>
      new Promise((_resolve, reject) => {
        events.push('live');
        rejectLive = reject;
      })
  ),
  runVision: vi.fn(),
  terminateVisionWorker: vi.fn(() => {
    rejectLive?.(new Error('terminated'));
    rejectLive = null;
  }),
}));
vi.mock('../ml/ocr.ts', () => ({
  runOcr: vi.fn(async () => {
    events.push('ocr');
    return { rawText: '', confidence: 0 };
  }),
  terminateOcrWorker: vi.fn(async () => {
    events.push('ocr ended');
  }),
}));
let rejectDownload: ((err: Error) => void) | null = null;
vi.mock('../ml/paddleOcr.ts', () => ({
  runPaddleOcr: vi.fn(async () => {
    events.push('paddle');
    return { rawText: '', elapsedMs: 5, khPer100g: 12 };
  }),
  preparePaddleModels: vi.fn(
    () =>
      new Promise((_resolve, reject) => {
        events.push('paddle download');
        rejectDownload = reject;
      })
  ),
  terminatePaddleWorker: vi.fn(() => {
    rejectDownload?.(new Error('terminated'));
    rejectDownload = null;
  }),
}));

const { analyzeImage } = await import('../ml/pipeline.ts');
const { prepareOfflineModel, prepareOfflinePaddle, runExclusiveLiveFrame } = await import('../ml/exclusive.ts');

const scanLabel = (ocrEngine?: 'tesseract' | 'paddle') =>
  analyzeImage(new Blob(['x']), { mode: 'label', backend: 'wasm', ocrEngine });
const frame = () => runExclusiveLiveFrame({} as HTMLVideoElement, { backend: 'wasm' });

describe('text scan vs. model download', () => {
  beforeEach(() => {
    events.length = 0;
  });

  it('stops the running frame and skips queued model work', async () => {
    const running = frame().catch(() => 'stopped');
    await vi.waitFor(() => expect(events).toEqual(['live']));
    const queuedFrame = frame();
    const queuedSetup = prepareOfflineModel(() => {}).catch(() => 'stopped');

    await scanLabel();

    expect(await running).toBe('stopped');
    expect(await queuedFrame).toBeNull();
    expect(await queuedSetup).toBe('stopped');
    expect(events.filter((event) => event !== 'ocr ended')).toEqual(['live', 'ocr']);
  });

  it('lets later model work run normally', async () => {
    await prepareOfflineModel(() => {});
    expect(events).toContain('prepare');
  });
});

describe('the experimental label reader', () => {
  beforeEach(() => {
    events.length = 0;
  });

  it('runs only when asked for, and never next to Tesseract', async () => {
    await scanLabel();
    expect(events).toEqual(['ocr']);
    await scanLabel('paddle');
    expect(events).toEqual(['ocr', 'ocr ended', 'paddle']);
  });

  it('gives way to a scan while its models are downloading', async () => {
    const setup = prepareOfflinePaddle(() => {}).catch(() => 'stopped');
    await vi.waitFor(() => expect(events).toContain('paddle download'));
    await scanLabel('paddle');
    expect(await setup).toBe('stopped');
    expect(events.at(-1)).toBe('paddle');
  });
});
