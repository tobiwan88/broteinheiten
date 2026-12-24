// PP-OCR (detection + recognition) on a canvas, for the benchmark page. Plain onnxruntime-web, one
// thread, no OpenCV: boxes come from connected components and their minimum-area rectangle.
import * as ort from 'onnxruntime-web/wasm';

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;
ort.env.wasm.proxy = false;
ort.env.logLevel = 'error';

const LINE_HEIGHT = 48;
const MAX_LINE_WIDTH = 1920;
const DET_MEAN = [0.485, 0.456, 0.406];
const DET_STD = [0.229, 0.224, 0.225];
const DET_POST = {
  v5: { thresh: 0.3, boxThresh: 0.6, unclip: 1.5 },
  v6: { thresh: 0.2, boxThresh: 0.45, unclip: 1.4 },
};

const sessions = new Map();

export async function loadModel(name) {
  const known = sessions.get(name);
  if (known) return known;
  const startedAt = performance.now();
  const bytes = await (await fetch(`/__models/${name}/inference.onnx`)).arrayBuffer();
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3,
    enableCpuMemArena: false, enableMemPattern: false,
  });
  const dict = name.startsWith('rec') ? await (await fetch(`/__models/${name}/dict.json`)).json() : null;
  const model = { name, session, dict: dict && ['', ...dict, ' '], loadMs: performance.now() - startedAt };
  sessions.set(name, model);
  return model;
}

export async function releaseModel(name) {
  const model = sessions.get(name);
  sessions.delete(name);
  await model?.session.release();
}

export function newCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}
export const freeCanvas = (canvas) => { canvas.width = 0; canvas.height = 0; };

/** Channels in BGR order, as PaddleOCR decodes images. */
function toTensor(ctx, width, height, mean, std, padded = width) {
  const { data } = ctx.getImageData(0, 0, width, height);
  const size = width * height;
  const out = new Float32Array(padded * height * 3);
  for (let c = 0; c < 3; c++) {
    const channel = 2 - c;
    for (let i = 0; i < size; i++) {
      const at = c * padded * height + (padded === width ? i : Math.floor(i / width) * padded + (i % width));
      out[at] = (data[i * 4 + channel] / 255 - mean[c]) / std[c];
    }
  }
  return new ort.Tensor('float32', out, [1, 3, height, padded]);
}

function convexHull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return points.length < 3 ? points : [...half(points), ...half([...points].reverse())];
}

function minAreaRect(points) {
  const hull = convexHull(points);
  let best;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * cos + y * sin;
      const v = -x * sin + y * cos;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const w = u1 - u0 + 1;
    const h = v1 - v0 + 1;
    if (!best || w * h < best.w * best.h) {
      const u = (u0 + u1 + 1) / 2;
      const v = (v0 + v1 + 1) / 2;
      best = { cx: u * cos - v * sin, cy: u * sin + v * cos, w, h, angle };
    }
  }
  if (!best) return undefined;
  // Angle in (-45°, 45°]: a tall box stays tall, so text turned by 90° remains recognizable
  while (best.angle > Math.PI / 4) { best.angle -= Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  while (best.angle <= -Math.PI / 4) { best.angle += Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  return best;
}

/** Text boxes ({cx, cy, w, h, angle, score}) in pixels of `source`. */
export async function detect(model, source, maxSide, { enlarge = false } = {}) {
  const fit = maxSide / Math.max(source.width, source.height);
  const scale = enlarge ? fit : Math.min(1, fit);
  const width = Math.max(32, Math.round((source.width * scale) / 32) * 32);
  const height = Math.max(32, Math.round((source.height * scale) / 32) * 32);
  const { canvas, ctx } = newCanvas(width, height);
  ctx.drawImage(source, 0, 0, width, height);
  const input = toTensor(ctx, width, height, DET_MEAN, DET_STD);
  freeCanvas(canvas);
  const { session } = model;
  const output = await session.run({ [session.inputNames[0]]: input });
  const tensor = output[session.outputNames[0]];
  const map = tensor.data;
  const { thresh, boxThresh, unclip } = DET_POST[model.name.includes('v6') ? 'v6' : 'v5'];
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const boxes = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || map[start] <= thresh) continue;
    let top = 0, count = 0, sum = 0;
    const edge = [];
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const at = stack[--top];
      const x = at % width;
      const y = (at - x) / width;
      count++;
      sum += map[at];
      let inner = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) { inner = false; continue; }
        const next = ny * width + nx;
        if (map[next] <= thresh) { inner = false; continue; }
        if (!seen[next]) { seen[next] = 1; stack[top++] = next; }
      }
      if (!inner) edge.push([x, y]);
    }
    if (count < 12 || sum / count < boxThresh) continue;
    const rect = minAreaRect(edge);
    if (!rect || Math.min(rect.w, rect.h) < 3) continue;
    const grow = (rect.w * rect.h * unclip) / (2 * (rect.w + rect.h));
    const sx = source.width / width, sy = source.height / height;
    const cos = Math.cos(rect.angle), sin = Math.sin(rect.angle);
    boxes.push({
      cx: rect.cx * sx, cy: rect.cy * sy,
      w: (rect.w + 2 * grow) * Math.hypot(cos * sx, sin * sy),
      h: (rect.h + 2 * grow) * Math.hypot(sin * sx, cos * sy),
      angle: Math.atan2(sin * sy, cos * sx), score: sum / count,
    });
  }
  tensor.dispose(); input.dispose();
  return boxes;
}

/** Reads one box; `quarter` turns the crop by 90° steps first. */
export async function recognize(model, source, box, quarter = 0) {
  const swap = quarter % 2 === 1;
  const boxW = swap ? box.h : box.w;
  const boxH = swap ? box.w : box.h;
  const width = Math.min(MAX_LINE_WIDTH, Math.max(16, Math.round((LINE_HEIGHT * boxW) / boxH)));
  const { canvas, ctx } = newCanvas(width, LINE_HEIGHT);
  ctx.translate(width / 2, LINE_HEIGHT / 2);
  ctx.scale(width / boxW, LINE_HEIGHT / boxH);
  ctx.rotate(-box.angle - (quarter * Math.PI) / 2);
  ctx.translate(-box.cx, -box.cy);
  // Only the part around the box: drawing a whole photo for every line costs more than reading it
  const reach = Math.hypot(box.w, box.h) / 2 + 2;
  const x = Math.max(0, Math.floor(box.cx - reach)), y = Math.max(0, Math.floor(box.cy - reach));
  const w = Math.min(source.width - x, Math.ceil(2 * reach)), h = Math.min(source.height - y, Math.ceil(2 * reach));
  if (w > 0 && h > 0) ctx.drawImage(source, x, y, w, h, x, y, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // The Cyrillic v6 models were trained on padded lines and lose letters without the empty space
  const padded = model.name.startsWith('rec-cyr-v6') ? Math.max(640, Math.ceil(width * 1.5))
    : Math.max(model.minWidth ?? 0, width);
  const input = toTensor(ctx, width, LINE_HEIGHT, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], padded);
  freeCanvas(canvas);
  const { session, dict } = model;
  const output = await session.run({ [session.inputNames[0]]: input });
  const tensor = output[session.outputNames[0]];
  const [, steps, classes] = tensor.dims;
  const chars = [];
  let last = 0, total = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, p = -1;
    for (let c = 0, at = t * classes; c < classes; c++, at++) if (tensor.data[at] > p) { p = tensor.data[at]; best = c; }
    if (best !== 0 && best !== last) { chars.push({ char: dict[best] ?? '', from: t, to: t, p }); total += p; }
    else if (best !== 0) chars[chars.length - 1].to = t;
    last = best;
  }
  tensor.dispose(); input.dispose();
  return { text: chars.map(({ char }) => char).join(''), confidence: chars.length ? total / chars.length : 0, chars, steps: (steps * width) / padded };
}

/** Splits a line into words with boxes, like Tesseract's output. A wide gap also separates words. */
function toWords(line, box, index) {
  const { chars, steps } = line;
  const stepWidth = box.w / steps;
  const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
  const textHeight = box.h * 0.75;
  const words = [];
  let current = [];
  const flush = () => {
    if (current.length === 0) return;
    const from = (current[0].from - 0.3) * stepWidth - box.w / 2;
    const to = (current[current.length - 1].to + 1.3) * stepWidth - box.w / 2;
    const middle = (from + to) / 2;
    const cx = box.cx + middle * cos, cy = box.cy + middle * sin;
    words.push({
      text: current.map(({ char }) => char).join(''),
      confidence: Math.min(...current.map(({ p }) => p)),
      x0: cx - (to - from) / 2, x1: cx + (to - from) / 2,
      y0: cy - textHeight / 2, y1: cy + textHeight / 2, line: index,
    });
    current = [];
  };
  for (const entry of chars) {
    const previous = current[current.length - 1];
    if (entry.char === ' ' || entry.char === '\u3000') { flush(); continue; }
    if (previous && (entry.from - previous.to) * stepWidth > box.h * 1.1) flush();
    current.push(entry);
  }
  flush();
  return words;
}

/** Quarter turns (0-3) that put the text upright, judged by the longest lines. */
export async function findQuarter(rec, source, boxes) {
  const weight = (list) => list.reduce((sum, { w, h }) => sum + Math.max(w, h), 0);
  const long = boxes.filter(({ w, h }) => Math.max(w, h) > 2.5 * Math.min(w, h));
  const tall = long.filter(({ w, h }) => h > w);
  const turned = weight(tall) > weight(long) / 2;
  const sample = (turned ? tall : long.filter(({ w, h }) => w >= h))
    .sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h)).slice(0, 5);
  if (sample.length === 0) return 0;
  const [first, second] = turned ? [1, 3] : [0, 2];
  let a = 0, b = 0;
  for (const box of sample) {
    a += (await recognize(rec, source, box, first)).confidence;
    b += (await recognize(rec, source, box, second)).confidence;
  }
  return b > a + 0.05 * sample.length ? second : first;
}

export function turnCanvas(source, quarter) {
  const swap = quarter % 2 === 1;
  const { canvas, ctx } = newCanvas(swap ? source.height : source.width, swap ? source.width : source.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((-quarter * Math.PI) / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

/** Reads all lines of `source`. */
export async function readLines(rec, source, boxes) {
  const words = [];
  const lines = [];
  for (const [index, box] of boxes.entries()) {
    const line = await recognize(rec, source, box);
    if (line.confidence < 0.5) continue;
    lines.push({ text: line.text, confidence: line.confidence, box });
    words.push(...toWords(line, box, index));
  }
  return { words, lines };
}
