/** What surrounds the PP-OCR networks: from probability maps to boxes, characters and words. */
import type { OcrWord } from './tableLayout.ts';

/** A line of text: center, size and clockwise tilt in (-45°, 45°], so upright text turned by 90° is tall. */
export interface TextBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
}

export interface TextChar {
  char: string;
  /** First and last time step the character was seen at */
  from: number;
  to: number;
}

export interface TextLine {
  text: string;
  /** Mean probability of the characters, 0..1 */
  confidence: number;
  chars: TextChar[];
  /** Time steps from the left to the right edge of the box */
  steps: number;
}

type Position = [x: number, y: number];

// Post-processing parameters of PP-OCRv6 det
const PIXEL_THRESHOLD = 0.2;
const BOX_THRESHOLD = 0.45;
const UNCLIP_RATIO = 1.4;
const MIN_PIXELS = 12;
const MIN_SIDE = 3;

function convexHull(points: Position[]): Position[] {
  if (points.length < 3) return points;
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Position[]): Position[] => {
    const out: Position[] = [];
    for (const p of list) {
      for (;;) {
        const a = out.at(-2);
        const b = out.at(-1);
        if (!a || !b) break;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function minAreaRect(points: Position[]): TextBox | undefined {
  const hull = convexHull(points);
  let best: TextBox | undefined;
  for (const [i, a] of hull.entries()) {
    const b = hull[(i + 1) % hull.length] ?? a;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const us = hull.map(([x, y]) => x * cos + y * sin);
    const vs = hull.map(([x, y]) => -x * sin + y * cos);
    const [u0, u1] = [Math.min(...us), Math.max(...us)];
    const [v0, v1] = [Math.min(...vs), Math.max(...vs)];
    const w = u1 - u0 + 1;
    const h = v1 - v0 + 1;
    if (best && w * h >= best.w * best.h) continue;
    const u = (u0 + u1 + 1) / 2;
    const v = (v0 + v1 + 1) / 2;
    best = { cx: u * cos - v * sin, cy: u * sin + v * cos, w, h, angle };
  }
  if (!best) return undefined;
  let { w, h, angle } = best;
  for (; angle > Math.PI / 4; angle -= Math.PI / 2) [w, h] = [h, w];
  for (; angle <= -Math.PI / 4; angle += Math.PI / 2) [w, h] = [h, w];
  return { ...best, w, h, angle };
}

/** Lines of text in the detector's probability map, in pixels of the map. */
export function findTextBoxes(map: ArrayLike<number>, width: number, height: number): TextBox[] {
  const isTextAt = (at: number): boolean => (map[at] ?? 0) > PIXEL_THRESHOLD;
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const boxes: TextBox[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !isTextAt(start)) continue;
    let top = 0;
    let count = 0;
    let sum = 0;
    const edge: Position[] = [];
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const at = stack[--top] ?? 0;
      const x = at % width;
      const y = (at - x) / width;
      count++;
      sum += map[at] ?? 0;
      let isInner = true;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          const next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || !isTextAt(next)) isInner = false;
          else if (!seen[next]) {
            seen[next] = 1;
            stack[top++] = next;
          }
        }
      }
      if (!isInner) edge.push([x, y]);
    }
    if (count < MIN_PIXELS || sum / count < BOX_THRESHOLD) continue;
    const box = minAreaRect(edge);
    if (!box || Math.min(box.w, box.h) < MIN_SIDE) continue;
    // The network marks only the core of a line
    const grow = (box.w * box.h * UNCLIP_RATIO) / (box.w + box.h);
    boxes.push({ ...box, w: box.w + grow, h: box.h + grow });
  }
  return boxes;
}

/** The same box in an image that is larger by `sx` and `sy`. */
export function scaleBox({ cx, cy, w, h, angle }: TextBox, sx: number, sy: number): TextBox {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    cx: cx * sx,
    cy: cy * sy,
    w: w * Math.hypot(cos * sx, sin * sy),
    h: h * Math.hypot(sin * sx, cos * sy),
    angle: Math.atan2(sin * sy, cos * sx),
  };
}

/** The characters of a recognizer from its `inference.yml`; index 0 means "no character". */
export function parseCharacters(yaml: string): string[] {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*character_dict:\s*$/.test(line)) + 1;
  if (start === 0) throw new Error('Zeichenliste des Lesemodells fehlt.');
  const characters: string[] = [];
  for (const line of lines.slice(start)) {
    const item = /^\s*- (.+)$/u.exec(line)?.[1];
    if (item === undefined) break;
    if (/^'.*'$/u.test(item)) characters.push(item.slice(1, -1).replaceAll("''", "'"));
    else if (/^".*"$/u.test(item)) characters.push(JSON.parse(item) as string);
    else characters.push(item);
  }
  return ['', ...characters, ' '];
}

/**
 * Greedy CTC decoding of one line. `share`: part of the time steps that belong to the line, the
 * rest is padding.
 */
export function decodeLine(
  scores: ArrayLike<number>,
  timeSteps: number,
  characters: string[],
  share = 1
): TextLine {
  const classes = scores.length / timeSteps;
  const chars: TextChar[] = [];
  let last = 0;
  let total = 0;
  for (let t = 0; t < timeSteps; t++) {
    let best = 0;
    let probability = -1;
    for (let c = 0, at = t * classes; c < classes; c++, at++) {
      const score = scores[at] ?? 0;
      if (score > probability) {
        probability = score;
        best = c;
      }
    }
    const previous = chars.at(-1);
    if (best !== 0 && best !== last) {
      chars.push({ char: characters[best] ?? '', from: t, to: t });
      total += probability;
    } else if (best !== 0 && previous) previous.to = t;
    last = best;
  }
  return {
    text: chars.map(({ char }) => char).join(''),
    confidence: chars.length > 0 ? total / chars.length : 0,
    chars,
    steps: timeSteps * share,
  };
}

/** Splits a line at spaces and wide gaps into words with boxes, like Tesseract's output. */
export function toWords({ chars, steps }: TextLine, box: TextBox, line: number): OcrWord[] {
  const stepWidth = box.w / steps;
  const halfHeight = (box.h * 0.75) / 2;
  const words: OcrWord[] = [];
  let current: TextChar[] = [];
  const flush = (): void => {
    const first = current[0];
    const last = current.at(-1);
    if (!first || !last) return;
    const from = (first.from - 0.3) * stepWidth - box.w / 2;
    const to = (last.to + 1.3) * stepWidth - box.w / 2;
    const middle = (from + to) / 2;
    const x = box.cx + middle * Math.cos(box.angle);
    const y = box.cy + middle * Math.sin(box.angle);
    words.push({
      text: current.map(({ char }) => char).join(''),
      x0: x - (to - from) / 2,
      x1: x + (to - from) / 2,
      y0: y - halfHeight,
      y1: y + halfHeight,
      line,
    });
    current = [];
  };
  for (const entry of chars) {
    const previous = current.at(-1);
    if (entry.char === ' ' || entry.char === '\u3000') {
      flush();
      continue;
    }
    if (previous && (entry.from - previous.to) * stepWidth > box.h * 1.1) flush();
    current.push(entry);
  }
  flush();
  return words;
}
