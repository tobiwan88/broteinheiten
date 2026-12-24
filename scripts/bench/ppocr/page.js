// Runs in the benchmark page: one photo through one reader. The PP-OCR reader feeds the app's own
// table logic (`readNutritionLabel`), so both readers differ only in who recognizes the text.
import { openLabelImage, readGray, writeGray } from '/src/lib/core/ml/ocrImage.ts';
import { readNutritionLabel } from '/src/lib/core/ml/labelReading.ts';
import { straighten } from '/src/lib/core/ml/tableImage.ts';
import { estimateBend, layoutRows, rowText, toRegion } from '/src/lib/core/ml/tableLayout.ts';
import { detect, findQuarter, freeCanvas, loadModel, newCanvas, readLines, recognize, releaseModel, turnCanvas } from './ppocr.js';

const PAGE_SIDES = { text: 1280, page: 1920, sparse: 1600 };

/** Letters of a text by script; letters that look alike in both alphabets do not count. */
export function countScripts(text) {
  return {
    cyrillic: (text.match(/[бвгджзийклмнптфцчшщъыьэюяіїєґқңғүұөһ]/giu) ?? []).length,
    latin: (text.match(/[bdfghijklmnqrstuvwzäöüßàâçéèêëîïôûñčšžłęąśćź]/giu) ?? []).length,
  };
}

async function openTurned(blob, det, rec, stats) {
  const image = await openLabelImage(blob);
  const boxes = await detect(det, image.canvas, 960);
  const quarter = await findQuarter(rec, image.canvas, boxes);
  stats.quarter = quarter;
  if (quarter === 0) return image;
  const canvas = turnCanvas(image.canvas, quarter);
  image.dispose();
  const swap = quarter % 2 === 1;
  return {
    canvas, scale: image.scale,
    width: swap ? image.height : image.width, height: swap ? image.width : image.height,
    dispose: () => freeCanvas(canvas),
  };
}

const scaled = (words, k) => words.map((w) => ({ ...w, x0: w.x0 * k, x1: w.x1 * k, y0: w.y0 * k, y1: w.y1 * k }));

export async function readWithPaddle(blob, { det: detName, rec: recName, flatten, minWidth = 0 }) {
  const det = await loadModel(detName);
  const rec = await loadModel(recName);
  rec.minWidth = minWidth;
  const startedAt = performance.now();
  const stats = { detMs: 0, recMs: 0, lines: 0, runs: 0 };
  const timed = async (key, task) => {
    const t = performance.now();
    const result = await task();
    stats[key] += performance.now() - t;
    return result;
  };
  const image = await openTurned(blob, det, rec, stats);
  const read = async (canvas, side, options) => {
    const boxes = await timed('detMs', () => detect(det, canvas, side, options));
    const result = await timed('recMs', () => readLines(rec, canvas, boxes));
    stats.lines += boxes.length;
    stats.runs++;
    return result;
  };
  const texts = [];
  try {
    const reading = await readNutritionLabel({
      width: image.width,
      height: image.height,
      readPage: async ({ layout }) => {
        const { words, lines } = await read(image.canvas, PAGE_SIDES[layout], { enlarge: layout === 'text' });
        const rawText = layoutRows(words).map(rowText).join('\n');
        texts.push(rawText);
        const confidence = lines.reduce((sum, line) => sum + line.confidence, 0) / (lines.length || 1);
        return { rawText, confidence: confidence * 100, words: scaled(words, image.scale) };
      },
      readTable: async (region, pageWords, textHeight) => {
        // Region in photo pixels, crop upright with letters `textHeight` high, at most 1600 px
        const wanted = textHeight / region.textHeight;
        const zoom = Math.min(wanted, 1600 / Math.max(region.width, region.height));
        const { canvas, ctx } = newCanvas(region.width * zoom, region.height * zoom);
        try {
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate(-region.angle);
          ctx.scale(zoom * image.scale, zoom * image.scale);
          ctx.drawImage(image.canvas, -region.centerX / image.scale, -region.centerY / image.scale);
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const known = scaled(toRegion(pageWords, region), zoom)
            .filter(({ x0, y0, x1, y1 }) => x1 > 0 && y1 > 0 && x0 < canvas.width && y0 < canvas.height);
          const bend = flatten && estimateBend(known);
          if (bend) {
            // Cans and jars: values sit half a line above or below their names otherwise
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const gray = { data: readGray(pixels), width: canvas.width, height: canvas.height };
            writeGray(pixels, straighten(gray, (x, y) => bend.base + bend.acrossX * x + bend.acrossY * y).data);
            ctx.putImageData(pixels, 0, 0);
          }
          const { words } = await read(canvas, Math.max(canvas.width, canvas.height), {});
          return { words: scaled(words, 1 / zoom) };
        } finally {
          freeCanvas(canvas);
        }
      },
    });
    const { parsed } = reading;
    return {
      kh: parsed.khPer100g ?? null, support: parsed.khSupport ?? null, sugar: parsed.sugarPer100g ?? null,
      kcal: parsed.kcalPer100g ?? null, isLiquid: parsed.isLiquid === true,
      ms: Math.round(performance.now() - startedAt), ...stats,
      scripts: countScripts(texts[0] ?? ''), rawText: reading.rawText, texts,
    };
  } finally {
    image.dispose();
  }
}

export async function readWithTesseract(blob, { russian }) {
  const { runOcr } = await import('/src/lib/core/ml/ocr.ts');
  const startedAt = performance.now();
  const r = await runOcr(blob, undefined, russian);
  return {
    kh: r.khPer100g ?? null, sugar: r.sugarPer100g ?? null, kcal: r.kcalPer100g ?? null, isLiquid: r.isLiquid === true,
    ms: Math.round(performance.now() - startedAt), scripts: countScripts(r.rawText), rawText: r.rawText, texts: [r.rawText],
  };
}

/** The way the app reads a label, with either engine. */
export async function readWithApp(blob, { engine }) {
  const { runExclusiveOcr } = await import('/src/lib/core/ml/exclusive.ts');
  const russian = engine === 'tesseract-rus';
  const r = await runExclusiveOcr(blob, { engine: russian ? 'tesseract' : engine, includeRussian: russian });
  return {
    kh: r.khPer100g ?? null, sugar: r.sugarPer100g ?? null, kcal: r.kcalPer100g ?? null, isLiquid: r.isLiquid === true,
    ms: r.elapsedMs, script: r.script, tableAngle: r.table?.angle ?? null, rawText: r.rawText, texts: [r.rawText],
  };
}

/** Script of the label from its `count` longest lines, without reading the rest. */
export async function detectScript(blob, { det: detName, rec: recName, side = 960, count = 12 }) {
  const det = await loadModel(detName);
  const rec = await loadModel(recName);
  const startedAt = performance.now();
  const image = await openLabelImage(blob);
  try {
    const boxes = await detect(det, image.canvas, side);
    const quarter = await findQuarter(rec, image.canvas, boxes);
    // Lines of middle length spread over the photo, not one paragraph: rank by length, take every other
    const picked = boxes.map((box) => ({ box, long: quarter % 2 ? box.h / box.w : box.w / box.h }))
      .filter(({ long }) => long > 2).sort((a, b) => b.long - a.long);
    const step = Math.max(1, picked.length / count);
    const total = { cyrillic: 0, latin: 0 };
    const lines = [];
    for (let i = 0; i < picked.length; i += step) {
      const line = await recognize(rec, image.canvas, picked[Math.floor(i)].box, quarter);
      if (line.confidence < 0.6) continue;
      const found = countScripts(line.text);
      total.cyrillic += found.cyrillic;
      total.latin += found.latin;
      lines.push(line.text);
    }
    return { scripts: total, quarter, ms: Math.round(performance.now() - startedAt), text: lines.join(' | ').slice(0, 600) };
  } finally {
    image.dispose();
  }
}

export { releaseModel };
