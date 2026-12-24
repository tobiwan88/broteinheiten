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
  terminateOcrWorker: vi.fn(async () => {}),
}));

const { analyzeImage } = await import('../ml/pipeline.ts');
const { prepareOfflineModel, runExclusiveLiveFrame } = await import('../ml/exclusive.ts');

const scanLabel = () =>
  analyzeImage(new Blob(['x']), { mode: 'label', backend: 'wasm' });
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
    expect(events).toEqual(['live', 'ocr']);
  });

  it('lets later model work run normally', async () => {
    await prepareOfflineModel(() => {});
    expect(events).toEqual(['prepare']);
  });
});
