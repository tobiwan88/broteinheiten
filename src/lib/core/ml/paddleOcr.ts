import type { OcrNutritionResult } from '../../types/index.ts';
import { releaseCanvas } from './image.ts';
import { detectScript, hasCyrillic, translateTableWords, type LabelScript } from './labelScript.ts';
import {
  isConfirmedBy,
  readNutritionLabel,
  rejectCarbs,
  type LabelReading,
  type PageOptions,
  useRunningText,
} from './labelReading.ts';
import { readRunningText } from './runningText.ts';
import type { TablePass } from './labelTable.ts';
import { createCanvas, openLabelImage, type LabelImage } from './ocrImage.ts';
import { MAX_MS_BEFORE_SECOND_FRAME, SECOND_FRAME_TEXT_HEIGHT, toOcrResult } from './ocrResult.ts';
import type { Pixels } from './paddle.worker.ts';
import { openPaddleClient, type PaddleClient, type PaddleProgress } from './paddleClient.ts';
import type { PaddleRecognizer } from './paddleModels.ts';
import { scaleBox, toWords, type TextBox, type TextLine } from './paddleText.ts';
import {
  layoutRows,
  rowText,
  turnRegion,
  type OcrWord,
  type TableRegion,
} from './tableLayout.ts';

export { terminatePaddleWorker } from './paddleClient.ts';

/** Quarter turns that put a photo upright, counterclockwise */
type Quarter = 0 | 1 | 2 | 3;
type ReadableScript = Exclude<LabelScript, 'unclear'>;

const LINE_HEIGHT = 48;
const MAX_LINE_WIDTH = 1920;
/** Longest side when looking for text; the lines are always read from the full photo */
const OVERVIEW_SIDE = 960;
const PAGE_SIDES: Record<PageOptions['layout'], number> = { text: 1280, page: 1920, sparse: 1600 };
const MAX_CROP_SIDE = 1600;
const MIN_LINE_CONFIDENCE = 0.5;
const SCRIPT_SAMPLE = { lines: 12, minConfidence: 0.6 };

function takePixels(ctx: CanvasRenderingContext2D, width: number, height: number): Pixels {
  return { data: ctx.getImageData(0, 0, width, height).data.buffer, width, height };
}

interface Size {
  width: number;
  height: number;
}

/** Size at which the detector sees an image with the longest side at `maxSide` px. */
function detectorSize(source: Size, maxSide: number, enlarge = false): Size {
  const fit = maxSide / Math.max(source.width, source.height);
  const scale = enlarge ? fit : Math.min(1, fit);
  // The network needs multiples of 32
  const round = (length: number): number => Math.max(32, Math.round((length * scale) / 32) * 32);
  return { width: round(source.width), height: round(source.height) };
}

async function findLines(
  client: PaddleClient,
  source: HTMLCanvasElement,
  { width, height }: Size
): Promise<TextBox[]> {
  const { canvas, ctx } = createCanvas(width, height);
  let image: Pixels;
  try {
    ctx.drawImage(source, 0, 0, width, height);
    image = takePixels(ctx, width, height);
  } finally {
    releaseCanvas(canvas);
  }
  const boxes = await client.run({ type: 'detect', image }, [image.data]);
  return boxes.map((box) => scaleBox(box, source.width / width, source.height / height));
}

/** Cuts out one line, upright and `LINE_HEIGHT` px high. */
function cutLine(source: HTMLCanvasElement, box: TextBox, quarter: Quarter): Pixels {
  const isSwapped = quarter % 2 === 1;
  const boxWidth = isSwapped ? box.h : box.w;
  const boxHeight = isSwapped ? box.w : box.h;
  const width = Math.min(
    MAX_LINE_WIDTH,
    Math.max(16, Math.round((LINE_HEIGHT * boxWidth) / boxHeight))
  );
  const { canvas, ctx } = createCanvas(width, LINE_HEIGHT);
  try {
    ctx.translate(width / 2, LINE_HEIGHT / 2);
    ctx.scale(width / boxWidth, LINE_HEIGHT / boxHeight);
    ctx.rotate(-box.angle - (quarter * Math.PI) / 2);
    ctx.translate(-box.cx, -box.cy);
    // Only what is around the line: drawing the whole photo for each would take longer than reading
    const reach = Math.hypot(box.w, box.h) / 2 + 2;
    const x = Math.max(0, Math.floor(box.cx - reach));
    const y = Math.max(0, Math.floor(box.cy - reach));
    const w = Math.min(source.width - x, Math.ceil(2 * reach));
    const h = Math.min(source.height - y, Math.ceil(2 * reach));
    if (w > 0 && h > 0) ctx.drawImage(source, x, y, w, h, x, y, w, h);
    return takePixels(ctx, width, LINE_HEIGHT);
  } finally {
    releaseCanvas(canvas);
  }
}

async function readLines(
  client: PaddleClient,
  recognizer: PaddleRecognizer,
  source: HTMLCanvasElement,
  boxes: TextBox[],
  quarter: Quarter = 0
): Promise<TextLine[]> {
  if (boxes.length === 0) return [];
  const lines = boxes.map((box) => cutLine(source, box, quarter));
  return client.run({ type: 'recognize', recognizer, lines }, lines.map(({ data }) => data));
}

/** Decides by the longest lines which way up the photo is. */
async function findQuarter(
  client: PaddleClient,
  recognizer: PaddleRecognizer,
  source: HTMLCanvasElement,
  boxes: TextBox[]
): Promise<Quarter> {
  const lengthOf = ({ w, h }: TextBox): number => Math.max(w, h);
  const total = (list: TextBox[]): number => list.reduce((sum, box) => sum + lengthOf(box), 0);
  const long = boxes.filter(({ w, h }) => Math.max(w, h) > 2.5 * Math.min(w, h));
  const tall = long.filter(({ w, h }) => h > w);
  const isTurned = total(tall) > total(long) / 2;
  const sample = (isTurned ? tall : long.filter(({ w, h }) => w >= h))
    .sort((a, b) => lengthOf(b) - lengthOf(a))
    .slice(0, 5);
  if (sample.length === 0) return 0;
  const confidence = async (quarter: Quarter): Promise<number> =>
    (await readLines(client, recognizer, source, sample, quarter)).reduce(
      (sum, line) => sum + line.confidence,
      0
    );
  const [first, second]: [Quarter, Quarter] = isTurned ? [1, 3] : [0, 2];
  const lead = (await confidence(second)) - (await confidence(first));
  return lead > 0.05 * sample.length ? second : first;
}

/** Turns the photo upright. The result replaces `image`, which it disposes of. */
function turnUpright(image: LabelImage, quarter: Quarter): LabelImage {
  if (quarter === 0) return image;
  const { canvas: source } = image;
  const isSwapped = quarter % 2 === 1;
  const { canvas, ctx } = createCanvas(
    isSwapped ? source.height : source.width,
    isSwapped ? source.width : source.height
  );
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((-quarter * Math.PI) / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  image.dispose();
  return {
    canvas,
    scale: image.scale,
    width: isSwapped ? image.height : image.width,
    height: isSwapped ? image.width : image.height,
    dispose: () => releaseCanvas(canvas),
  };
}

const scaleWords = (words: OcrWord[], factor: number): OcrWord[] =>
  words.map((word) => ({
    ...word,
    x0: word.x0 * factor,
    x1: word.x1 * factor,
    y0: word.y0 * factor,
    y1: word.y1 * factor,
  }));

interface TextPage {
  words: OcrWord[];
  confidence: number;
}

async function readText(
  client: PaddleClient,
  script: ReadableScript,
  source: HTMLCanvasElement,
  size: Size
): Promise<TextPage> {
  const boxes = await findLines(client, source, size);
  const lines = await readLines(client, script, source, boxes);
  const words: OcrWord[] = [];
  const confidences: number[] = [];
  lines.forEach((line, i) => {
    const box = boxes[i];
    if (!box || line.confidence < MIN_LINE_CONFIDENCE) return;
    confidences.push(line.confidence);
    words.push(...toWords(line, box, i));
  });
  const sum = confidences.reduce((a, b) => a + b, 0);
  return { words, confidence: (100 * sum) / (confidences.length || 1) };
}

/** Names and units as the table reader knows them. */
const forTable = (words: OcrWord[], script: ReadableScript): OcrWord[] =>
  script === 'cyrillic' ? translateTableWords(words) : words;

/** Enlarges the letters of the table to `textHeight` px, as far as the crop stays small enough. */
const cropZoom = (region: TableRegion, textHeight: number): number =>
  Math.min(
    textHeight / region.textHeight,
    MAX_CROP_SIDE / Math.max(region.width, region.height)
  );

/** Reads the table once more on its own. */
async function readTable(
  client: PaddleClient,
  script: ReadableScript,
  image: LabelImage,
  region: TableRegion,
  zoom: number
): Promise<TablePass> {
  const { canvas, ctx } = createCanvas(
    Math.max(1, Math.round(region.width * zoom)),
    Math.max(1, Math.round(region.height * zoom))
  );
  try {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(-region.angle);
    ctx.scale(zoom * image.scale, zoom * image.scale);
    ctx.drawImage(image.canvas, -region.centerX / image.scale, -region.centerY / image.scale);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const size = detectorSize(canvas, Math.max(canvas.width, canvas.height));
    const { words } = await readText(client, script, canvas, size);
    return { words: forTable(scaleWords(words, 1 / zoom), script) };
  } finally {
    releaseCanvas(canvas);
  }
}

function remember<K, V>(known: Map<K, Promise<V>>, key: K, read: () => Promise<V>): Promise<V> {
  const result = known.get(key) ?? read();
  known.set(key, result);
  return result;
}

interface ScriptReading {
  reading: LabelReading;
  script: ReadableScript;
  quarter: Quarter;
  /** The value comes from a sentence: the table reader cannot find it again in a second frame */
  fromRunningText: boolean;
}

/** Reads the label in one script. Only values that the table itself proves count. */
async function readInScript(
  client: PaddleClient,
  file: Blob,
  script: ReadableScript,
  overview: TextBox[]
): Promise<ScriptReading> {
  let image = await openLabelImage(file);
  try {
    const quarter = await findQuarter(client, script, image.canvas, overview);
    image = turnUpright(image, quarter);
    const upright = image;
    // Small photos and large tables come out the same at several of the requested sizes
    const pages = new Map<string, Promise<TextPage>>();
    const crops = new Map<number, Promise<TablePass>>();
    /** The text as printed, by the text that was given to the table reader */
    const printed = new Map<string, string>();
    const reading = await readNutritionLabel({
      width: image.width,
      height: image.height,
      readPage: async ({ layout }) => {
        const size = detectorSize(upright.canvas, PAGE_SIDES[layout], layout === 'text');
        const key = `${size.width}x${size.height}`;
        const page = await remember(pages, key, () =>
          readText(client, script, upright.canvas, size)
        );
        const words = scaleWords(page.words, upright.scale);
        const textOf = (list: OcrWord[]) => layoutRows(list).map(rowText).join('\n');
        const translated = forTable(words, script);
        const rawText = textOf(translated);
        printed.set(rawText, textOf(words));
        return { rawText, confidence: page.confidence, words: translated };
      },
      // There is only one region per reading
      readTable: (region, _words, textHeight) => {
        const zoom = cropZoom(region, textHeight);
        return remember(crops, zoom, () => readTable(client, script, upright, region, zoom));
      },
    });
    const rawText = printed.get(reading.rawText) ?? reading.rawText;
    // The Cyrillic model also reads Latin text, but there it gets one value in six wrong
    const isForeign = script === 'cyrillic' && !hasCyrillic(rawText);
    const isCertified = reading.parsed.khSupport === 'table' && !isForeign;
    // Russian labels often print their values as sentences instead of a table
    const sentence =
      !isCertified && script === 'cyrillic' && !isForeign
        ? readRunningText(printed.values())
        : undefined;
    const certified = isCertified
      ? reading
      : sentence
        ? useRunningText(reading, sentence)
        : rejectCarbs(reading);
    return {
      reading: { ...certified, rawText },
      script,
      quarter,
      fromRunningText: sentence !== undefined,
    };
  } finally {
    image.dispose();
  }
}

/** The scripts worth reading a label in, the likelier one first. */
function readingOrder(sample: string[]): ReadableScript[] {
  const script = detectScript(sample);
  if (script === 'cyrillic') return ['cyrillic', 'latin'];
  // The Cyrillic model takes seconds and could not prove a value on a purely Latin label
  return script === 'latin' && !hasCyrillic(sample.join('\n')) ? ['latin'] : ['latin', 'cyrillic'];
}

/** Finds the lines of the photo and tells by a sample of them in which script it is written. */
async function surveyLabel(
  client: PaddleClient,
  file: Blob
): Promise<{ overview: TextBox[]; scripts: ReadableScript[] }> {
  const image = await openLabelImage(file);
  try {
    const overview = await findLines(client, image.canvas, detectorSize(image.canvas, OVERVIEW_SIDE));
    const quarter = await findQuarter(client, 'script', image.canvas, overview);
    const lengthOf = ({ w, h }: TextBox): number => (quarter % 2 === 1 ? h / w : w / h);
    const long = overview
      .filter((box) => lengthOf(box) > 2)
      .sort((a, b) => lengthOf(b) - lengthOf(a));
    // Spread over all lengths, or a single paragraph in another language would decide
    const step = Math.max(1, long.length / SCRIPT_SAMPLE.lines);
    const sample = Array.from(
      { length: Math.min(long.length, SCRIPT_SAMPLE.lines) },
      (_, i) => long[Math.floor(i * step)]
    ).filter((box) => box !== undefined);
    const lines = await readLines(client, 'script', image.canvas, sample, quarter);
    const legible = lines.filter(({ confidence }) => confidence >= SCRIPT_SAMPLE.minConfidence);
    return { overview, scripts: readingOrder(legible.map(({ text }) => text)) };
  } finally {
    image.dispose();
  }
}

/** Reads the table once more in a second frame, taken moments after the first. */
async function isConfirmedInFrame(
  client: PaddleClient,
  frame: Blob,
  { reading, script, quarter }: ScriptReading,
  region: TableRegion
): Promise<boolean> {
  let image = await openLabelImage(frame);
  try {
    image = turnUpright(image, quarter);
    const zoom = cropZoom(region, SECOND_FRAME_TEXT_HEIGHT);
    return isConfirmedBy(reading, await readTable(client, script, image, region, zoom));
  } finally {
    image.dispose();
  }
}

/** Where the table is in the photo as taken. */
function turnBack({ reading, quarter }: ScriptReading): LabelReading {
  if (quarter === 0) return reading;
  const { width, height, table } = reading;
  const isSwapped = quarter % 2 === 1;
  return {
    ...reading,
    width: isSwapped ? height : width,
    height: isSwapped ? width : height,
    table: table && { ...table, region: turnRegion(table.region, { width, height }, quarter) },
  };
}

/**
 * Reads a label with PP-OCR: finds out the script by itself, reads with the matching model and, if
 * that proves no value and the label has text in the other script, with the other one. The worker
 * lives only as long as this call.
 */
export async function runPaddleOcr(
  file: Blob,
  onProgress?: PaddleProgress,
  secondFrame?: Blob
): Promise<OcrNutritionResult> {
  const startedAt = performance.now();
  const client = openPaddleClient(onProgress);
  const elapsed = (): number => performance.now() - startedAt - client.downloadMs;
  try {
    const { overview, scripts } = await surveyLabel(client, file);
    const [first = 'latin', second] = scripts;
    let result = await readInScript(client, file, first, overview);
    if (second && result.reading.parsed.khPer100g === undefined) {
      // Offline, the other model may be missing: that must not cost the first reading
      const other = await readInScript(client, file, second, overview).catch(() => null);
      const { table } = result.reading;
      // Without a value, the place of the table still helps to tap the number
      if (other && (other.reading.parsed.khPer100g !== undefined || (!table && other.reading.table))) {
        result = other;
      }
    }
    const { table } = result.reading;
    if (
      secondFrame &&
      table &&
      result.reading.parsed.khPer100g !== undefined &&
      !result.fromRunningText &&
      elapsed() <= MAX_MS_BEFORE_SECOND_FRAME &&
      !(await isConfirmedInFrame(client, secondFrame, result, table.region))
    ) {
      result = { ...result, reading: rejectCarbs(result.reading) };
    }
    return {
      ...(await toOcrResult(turnBack(result), elapsed)),
      script: result.script,
      modelDownloadMs: Math.round(client.downloadMs) || undefined,
    };
  } finally {
    client.close();
  }
}

/** Downloads all models, so that reading works offline. */
export async function preparePaddleModels(onProgress: (progress: number) => void): Promise<void> {
  const client = openPaddleClient((_, progress) => onProgress(progress));
  try {
    await client.run({ type: 'prepare' });
  } finally {
    client.close();
  }
}
