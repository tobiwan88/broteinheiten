/** Pixel work on a grayscale crop of the nutrition table. Free of DOM APIs. */
export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Ink darker than this counts as part of a glyph (after `cleanTable`). */
const INK = 150;

/** Mean over a (2r+1)² box. */
function boxBlur({ data, width, height }: GrayImage, radius: number): Float32Array {
  const rows = new Float32Array(data.length);
  const result = new Float32Array(data.length);
  const size = 2 * radius + 1;
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
  for (let y = 0; y < height; y++) {
    const at = y * width;
    let sum = 0;
    for (let x = -radius; x <= radius; x++) sum += data[at + clamp(x, width - 1)] ?? 0;
    for (let x = 0; x < width; x++) {
      rows[at + x] = sum / size;
      sum +=
        (data[at + Math.min(width - 1, x + radius + 1)] ?? 0) -
        (data[at + Math.max(0, x - radius)] ?? 0);
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = -radius; y <= radius; y++) sum += rows[clamp(y, height - 1) * width + x] ?? 0;
    for (let y = 0; y < height; y++) {
      result[y * width + x] = sum / size;
      sum +=
        (rows[Math.min(height - 1, y + radius + 1) * width + x] ?? 0) -
        (rows[Math.max(0, y - radius) * width + x] ?? 0);
    }
  }
  return result;
}

/** Brightest (or darkest) pixel within a (2r+1)² box, in linear time per line. */
function extreme(image: GrayImage, radius: number, brightest: boolean): GrayImage {
  const { data, width, height } = image;
  const rows = new Uint8Array(data.length);
  const result = new Uint8Array(data.length);
  const queue = new Int32Array(Math.max(width, height));
  const scan = (from: Uint8Array, to: Uint8Array, start: number, step: number, count: number) => {
    let head = 0;
    let tail = 0;
    for (let i = 0; i < count + radius; i++) {
      if (i < count) {
        const value = from[start + i * step] ?? 0;
        while (tail > head) {
          const last = from[start + (queue[tail - 1] ?? 0) * step] ?? 0;
          if (brightest ? last > value : last < value) break;
          tail--;
        }
        queue[tail++] = i;
      }
      const center = i - radius;
      if (center < 0) continue;
      while ((queue[head] ?? 0) < center - radius) head++;
      to[start + center * step] = from[start + (queue[head] ?? 0) * step] ?? 0;
    }
  };
  for (let y = 0; y < height; y++) scan(data, rows, y * width, 1, width);
  for (let x = 0; x < width; x++) scan(rows, result, x, width, height);
  return { data: result, width, height };
}

/** Erases table rules: dark runs longer than any letter. */
function removeRules({ data, width, height }: GrayImage, textHeight: number): void {
  const dark = 170;
  const erase = new Uint8Array(data.length);
  const mark = (start: number, step: number, count: number, side: number, longest: number) => {
    let run = 0;
    for (let i = 0; i <= count; i++) {
      const at = start + i * step;
      // Slightly tilted rules move sideways by a pixel
      const isDark =
        i < count &&
        ((data[at] ?? 255) < dark ||
          (data[at - side] ?? 255) < dark ||
          (data[at + side] ?? 255) < dark);
      if (isDark) run++;
      else {
        if (run >= longest) for (let k = i - run; k < i; k++) erase[start + k * step] = 1;
        run = 0;
      }
    }
  };
  for (let x = 0; x < width; x++) mark(x, width, height, 1, Math.round(textHeight * 1.7));
  for (let y = 0; y < height; y++) mark(y * width, 1, width, width, Math.round(textHeight * 3));
  for (let i = 0; i < data.length; i++) if (erase[i]) data[i] = 255;
}

/**
 * Black text on plain white, whatever the packaging: shading, stripes, dark backgrounds and table
 * rules disappear because only strokes thinner than a letter are kept. `opposite` shows the text of
 * the other polarity, such as a white heading above black values.
 */
export function cleanTable(
  image: GrayImage,
  textHeight: number
): { text: GrayImage; opposite: GrayImage } {
  const { data, width, height } = image;
  const radius = Math.max(3, Math.round(textHeight * 0.45));
  const darkStrokes = extreme(extreme(image, radius, true), radius, false).data;
  const brightStrokes = extreme(extreme(image, radius, false), radius, true).data;
  let darkSum = 0;
  let brightSum = 0;
  for (let i = 0; i < data.length; i++) {
    const value = data[i] ?? 0;
    darkSum += darkStrokes[i] = (darkStrokes[i] ?? 0) - value;
    brightSum += brightStrokes[i] = value - (brightStrokes[i] ?? 0);
  }
  const inkOnWhite = (strokes: Uint8Array): GrayImage => {
    const peaks = extreme({ data: strokes, width, height }, Math.round(textHeight), true);
    const strength = boxBlur(peaks, Math.round(textHeight * 0.8));
    let mean = 0;
    for (const value of strength) mean += value;
    const floor = Math.max(18, (mean / strength.length) * 0.5);
    const result = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const ink = (strokes[i] ?? 0) / Math.max(floor, (strength[i] ?? 0) * 0.9);
      result[i] = Math.round(255 * (1 - Math.min(1, Math.max(0, (ink - 0.12) / 0.88))));
    }
    const cleaned = { data: result, width, height };
    removeRules(cleaned, textHeight);
    return cleaned;
  };
  // Letters cover less area than the gaps between them
  const [text, opposite] =
    darkSum > brightSum ? [brightStrokes, darkStrokes] : [darkStrokes, brightStrokes];
  return { text: inkOnWhite(text), opposite: inkOnWhite(opposite) };
}

/**
 * Straightens curved lines by moving every column of pixels up or down. `slope` gives the rise of a
 * text line at a point of the straightened image.
 */
export function straighten(
  { data, width, height }: GrayImage,
  slope: (x: number, y: number) => number
): GrayImage {
  const result = new Uint8Array(data.length).fill(255);
  const center = width >> 1;
  const step = 8;
  for (let y = 0; y < height; y++) {
    for (const direction of [-1, 1]) {
      let shift = 0;
      let rise = slope(center, y);
      for (let x = center; x >= 0 && x < width; x += direction) {
        if (x % step === 0) rise = slope(x, y + shift);
        if (x !== center) shift += rise * direction;
        const from = y + shift;
        const top = Math.floor(from);
        if (top < 0 || top + 1 >= height) continue;
        const part = from - top;
        const at = top * width + x;
        result[y * width + x] = (data[at] ?? 0) * (1 - part) + (data[at + width] ?? 0) * part;
      }
    }
  }
  return { data: result, width, height };
}

/** A connected piece of ink, usually one character. */
export interface Glyph {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function findGlyphs({ data, width, height }: GrayImage, textHeight: number): Glyph[] {
  const seen = new Uint8Array(data.length);
  const glyphs: Glyph[] = [];
  const stack: number[] = [];
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || (data[start] ?? 255) >= INK) continue;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    let area = 0;
    seen[start] = 1;
    stack.push(start);
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      const x = at % width;
      const y = (at - x) / width;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (seen[next] || (data[next] ?? 255) >= INK) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (area >= textHeight * textHeight * 0.006 && y1 - y0 < textHeight * 2) {
      glyphs.push({ x0, y0, x1: x1 + 1, y1: y1 + 1 });
    }
  }
  return glyphs;
}
