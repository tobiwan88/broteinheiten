/// <reference lib="webworker" />

import * as ort from 'onnxruntime-web/wasm';
import { fetchModelWithCache, getModelCacheStatus, type ModelFile } from './cache.ts';
import {
  isModelCached,
  PADDLE_BYTES,
  PADDLE_DETECTOR,
  PADDLE_FILES,
  PADDLE_RECOGNIZERS,
  type PaddleRecognizer,
} from './paddleModels.ts';
import {
  decodeLine,
  findTextBoxes,
  parseCharacters,
  type TextBox,
  type TextLine,
} from './paddleText.ts';

/** RGBA pixels; transferred, so the sender loses them. */
export interface Pixels {
  data: ArrayBuffer;
  width: number;
  height: number;
}

export type PaddleTask =
  | { type: 'prepare' }
  | { type: 'detect'; image: Pixels }
  | { type: 'recognize'; recognizer: PaddleRecognizer; lines: Pixels[] };

export interface PaddleResults {
  prepare: undefined;
  detect: TextBox[];
  recognize: TextLine[];
}

export type PaddleRequest = PaddleTask & { requestId: number };

export type PaddleResponse = { requestId: number } & (
  | { type: 'progress'; stage: 'download' | 'read'; progress: number }
  | { type: 'result'; result: PaddleResults[keyof PaddleResults]; downloadMs: number }
  | { type: 'error'; message: string }
);

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.simd = true;
ort.env.wasm.proxy = false;
ort.env.wasm.numThreads = 1;

const DETECTOR_NORM = { mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] };
const RECOGNIZER_NORM = { mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5] };

interface Recognizer {
  name: PaddleRecognizer;
  session: ort.InferenceSession;
  characters: string[];
}

let detector: ort.InferenceSession | null = null;
/** Only ever one: the next one is loaded after the previous one was released. */
let recognizer: Recognizer | null = null;
let queue: Promise<void> = Promise.resolve();

type Report = (stage: 'download' | 'read', progress: number) => void;

/** Counts the time spent on downloads, which says nothing about the speed of the reader. */
class Downloads {
  ms = 0;
  readonly #report: Report;

  constructor(report: Report) {
    this.#report = report;
  }

  async fetch(file: ModelFile): Promise<ArrayBuffer> {
    const { buffer, downloadMs } = await fetchModelWithCache(file, (loaded) =>
      this.#report('download', Math.min(1, loaded / file.bytes))
    );
    this.ms += downloadMs;
    return buffer;
  }
}

function createSession(model: ArrayBuffer): Promise<ort.InferenceSession> {
  return ort.InferenceSession.create(model, {
    executionProviders: ['wasm'],
    logSeverityLevel: 3,
    // The arena would keep the memory of the largest page until the worker ends
    enableCpuMemArena: false,
    enableMemPattern: false,
  });
}

async function loadRecognizer(name: PaddleRecognizer, downloads: Downloads): Promise<Recognizer> {
  if (recognizer?.name === name) return recognizer;
  const previous = recognizer;
  recognizer = null;
  await previous?.session.release();
  const { model, config } = PADDLE_RECOGNIZERS[name];
  const characters = parseCharacters(new TextDecoder().decode(await downloads.fetch(config)));
  const session = await createSession(await downloads.fetch(model));
  recognizer = { name, session, characters };
  return recognizer;
}

/** Normalized planes in BGR order, as PaddleOCR decodes images; padded on the right with zeros. */
function toTensor(
  { data, width, height }: Pixels,
  { mean, std }: typeof DETECTOR_NORM,
  paddedWidth = width
): ort.Tensor {
  const rgba = new Uint8ClampedArray(data);
  const planes = new Float32Array(3 * paddedWidth * height);
  for (let plane = 0; plane < 3; plane++) {
    const offset = (mean[plane] ?? 0) * 255;
    const factor = 1 / (255 * (std[plane] ?? 1));
    for (let y = 0; y < height; y++) {
      let from = y * width * 4 + 2 - plane;
      let to = (plane * height + y) * paddedWidth;
      for (let x = 0; x < width; x++, from += 4, to++) {
        planes[to] = ((rgba[from] ?? 0) - offset) * factor;
      }
    }
  }
  return new ort.Tensor('float32', planes, [1, 3, height, paddedWidth]);
}

async function run<T>(
  session: ort.InferenceSession,
  input: ort.Tensor,
  read: (values: Float32Array, dims: readonly number[]) => T
): Promise<T> {
  const [inputName] = session.inputNames;
  const [outputName] = session.outputNames;
  let outputs: ort.InferenceSession.OnnxValueMapType | undefined;
  try {
    outputs = await session.run({ [inputName ?? '']: input });
    const output = outputs[outputName ?? ''];
    if (!output) throw new Error('Lesemodell ohne Ergebnis.');
    return read(output.data as Float32Array, output.dims);
  } finally {
    input.dispose();
    for (const tensor of Object.values(outputs ?? {})) tensor.dispose();
  }
}

async function detect(image: Pixels, downloads: Downloads): Promise<TextBox[]> {
  detector ??= await createSession(await downloads.fetch(PADDLE_DETECTOR));
  return run(detector, toTensor(image, DETECTOR_NORM), (map) =>
    findTextBoxes(map, image.width, image.height)
  );
}

async function recognize(
  name: PaddleRecognizer,
  lines: Pixels[],
  downloads: Downloads,
  report: Report
): Promise<TextLine[]> {
  const { session, characters } = await loadRecognizer(name, downloads);
  const found: TextLine[] = [];
  for (const line of lines) {
    // Trained on padded lines; without the empty space this model loses letters
    const paddedWidth =
      name === 'script' ? Math.max(640, Math.ceil(line.width * 1.5)) : line.width;
    found.push(
      await run(session, toTensor(line, RECOGNIZER_NORM, paddedWidth), (scores, dims) =>
        decodeLine(scores, dims[1] ?? 1, characters, line.width / paddedWidth)
      )
    );
    if (found.length % 8 === 0) report('read', found.length / lines.length);
  }
  return found;
}

/** Stores all models without starting any. */
async function prepare(downloads: Downloads, report: Report): Promise<undefined> {
  const status = await getModelCacheStatus();
  let done = 0;
  for (const file of PADDLE_FILES) {
    if (!isModelCached(status, file)) {
      const step = new Downloads((_, share) =>
        report('download', (done + share * file.bytes) / PADDLE_BYTES)
      );
      await step.fetch(file);
      downloads.ms += step.ms;
    }
    done += file.bytes;
  }
  return undefined;
}

function post(message: PaddleResponse): void {
  self.postMessage(message);
}

async function handle(request: PaddleRequest): Promise<void> {
  const { requestId } = request;
  let lastPercent = -1;
  const report: Report = (stage, progress) => {
    const percent = Math.floor(progress * 100);
    if (percent === lastPercent) return;
    lastPercent = percent;
    post({ type: 'progress', requestId, stage, progress });
  };
  const downloads = new Downloads(report);
  try {
    let result: PaddleResults[keyof PaddleResults];
    if (request.type === 'prepare') result = await prepare(downloads, report);
    else if (request.type === 'detect') result = await detect(request.image, downloads);
    else result = await recognize(request.recognizer, request.lines, downloads, report);
    post({ type: 'result', requestId, result, downloadMs: downloads.ms });
  } catch (err) {
    post({ type: 'error', requestId, message: err instanceof Error ? err.message : String(err) });
  }
}

self.addEventListener('message', (event: MessageEvent<PaddleRequest>) => {
  queue = queue.then(() => handle(event.data));
});
