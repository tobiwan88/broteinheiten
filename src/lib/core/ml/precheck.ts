import type { PrecheckResult, PrecheckSignals } from '../../types/index.ts';

const SAMPLE_SIZE = 256;
const GRAY_ZONE_LOW = 0.3;
const GRAY_ZONE_HIGH = 0.7;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

async function decodeToCanvasPixels(file: Blob, targetSize: number): Promise<ImageData> {
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('2D Canvas-Kontext nicht verfügbar.');
  }

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      try {
        // Center-crop square for consistent aspect-ratio heuristics
        const minDim = Math.min(bitmap.width, bitmap.height);
        const sx = (bitmap.width - minDim) / 2;
        const sy = (bitmap.height - minDim) / 2;
        ctx.drawImage(bitmap, sx, sy, minDim, minDim, 0, 0, targetSize, targetSize);
      } finally {
        // Crucial for iOS Safari RAM
        bitmap.close();
      }
    } else {
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
          el.src = url;
        });
        const minDim = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - minDim) / 2;
        const sy = (img.naturalHeight - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, targetSize, targetSize);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    return ctx.getImageData(0, 0, targetSize, targetSize);
  } finally {
    // Release backing store immediately on iOS WebKit
    canvas.width = 0;
    canvas.height = 0;
  }
}

function computeSignals(imageData: ImageData): PrecheckSignals {
  const { data, width, height } = imageData;
  const pixelCount = width * height;
  const gray = new Float32Array(pixelCount);

  let satSum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    const r = (data[p] ?? 0) / 255;
    const g = (data[p + 1] ?? 0) / 255;
    const b = (data[p + 2] ?? 0) / 255;

    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    satSum += max > 0.001 ? (max - min) / max : 0;
  }

  const meanSaturation = satSum / pixelCount;

  // 1. 3x3 Sobel edge density + row projection profile
  const rowEdgeCounts = new Float32Array(height);
  let strongEdgeCount = 0;
  const interiorPixels = (width - 2) * (height - 2);
  const edgeThreshold = 0.22;

  for (let y = 1; y < height - 1; y++) {
    let rowEdges = 0;
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOff + x;
      const tl = gray[idx - width - 1] ?? 0;
      const tc = gray[idx - width] ?? 0;
      const tr = gray[idx - width + 1] ?? 0;
      const ml = gray[idx - 1] ?? 0;
      const mr = gray[idx + 1] ?? 0;
      const bl = gray[idx + width - 1] ?? 0;
      const bc = gray[idx + width] ?? 0;
      const br = gray[idx + width + 1] ?? 0;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gx * gx + gy * gy);

      if (mag > edgeThreshold) {
        rowEdges++;
        strongEdgeCount++;
      }
    }
    rowEdgeCounts[y] = rowEdges / (width - 2);
  }

  const edgeDensity = interiorPixels > 0 ? strongEdgeCount / interiorPixels : 0;

  // 2. Projection periodicity: text rows create periodic horizontal bands of edge activity
  let rowMean = 0;
  for (let y = 1; y < height - 1; y++) {
    rowMean += rowEdgeCounts[y] ?? 0;
  }
  rowMean /= Math.max(1, height - 2);

  let rowVar = 0;
  let crossings = 0;
  let prevAbove = (rowEdgeCounts[1] ?? 0) > rowMean;
  for (let y = 1; y < height - 1; y++) {
    const val = rowEdgeCounts[y] ?? 0;
    const diff = val - rowMean;
    rowVar += diff * diff;
    const above = val > rowMean;
    if (above !== prevAbove) {
      crossings++;
      prevAbove = above;
    }
  }
  const rowStd = Math.sqrt(rowVar / Math.max(1, height - 2));
  const cv = rowMean > 0.01 ? rowStd / rowMean : 0;
  // Ideal text tables have ~12..60 row crossings on 256px height and notable row variance
  const crossingScore = clamp01(crossings / 44);
  const varianceScore = clamp01(cv / 1.15);
  const projectionPeriodicity = clamp01(0.55 * crossingScore + 0.45 * varianceScore);

  // 3. Blob / background uniformity on an 8x8 grid (labels often sit on light uniform background)
  const grid = 8;
  const cellW = Math.floor(width / grid);
  const cellH = Math.floor(height / grid);
  const cellMeans: number[] = [];
  const histogram = new Float32Array(16);

  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      let sum = 0;
      let cnt = 0;
      const startY = gy * cellH;
      const startX = gx * cellW;
      for (let y = startY; y < startY + cellH; y += 2) {
        const rowOff = y * width;
        for (let x = startX; x < startX + cellW; x += 2) {
          sum += gray[rowOff + x] ?? 0;
          cnt++;
        }
      }
      const mean = cnt > 0 ? sum / cnt : 0;
      cellMeans.push(mean);
      const bin = Math.min(15, Math.floor(mean * 16));
      histogram[bin] = (histogram[bin] ?? 0) + 1;
    }
  }

  let peakCount = 0;
  for (let b = 0; b < histogram.length; b++) {
    // Include adjacent bin for soft illumination gradients
    const triad =
      (histogram[b - 1] ?? 0) + (histogram[b] ?? 0) + (histogram[b + 1] ?? 0);
    if (triad > peakCount) peakCount = triad;
  }
  const blobUniformity = cellMeans.length > 0 ? clamp01(peakCount / cellMeans.length) : 0;

  return {
    edgeDensity: Math.round(edgeDensity * 1000) / 1000,
    meanSaturation: Math.round(meanSaturation * 1000) / 1000,
    projectionPeriodicity: Math.round(projectionPeriodicity * 1000) / 1000,
    blobUniformity: Math.round(blobUniformity * 1000) / 1000,
  };
}

/**
 * Schnelle Canvas-Heuristik (< 30 ms auf 256×256) zur Vor-Entscheidung
 * zwischen Nährwert-Etikett ('label') und losem Lebensmittel ('food').
 */
export async function runPrecheck(file: Blob): Promise<PrecheckResult> {
  const startedAt = performance.now();
  const imageData = await decodeToCanvasPixels(file, SAMPLE_SIZE);
  const signals = computeSignals(imageData);

  // Labels: high text-edge density (sweet spot ~0.08..0.38), low saturation, strong row periodicity, uniform background
  const edgeScore = clamp01((signals.edgeDensity - 0.04) / 0.22);
  const lowSatScore = clamp01(1 - signals.meanSaturation / 0.45);
  const periodicityScore = signals.projectionPeriodicity;
  const uniformityScore = clamp01((signals.blobUniformity - 0.25) / 0.55);

  const labelScore = Math.round(
    clamp01(
      0.32 * edgeScore +
        0.28 * lowSatScore +
        0.28 * periodicityScore +
        0.12 * uniformityScore
    ) * 1000
  ) / 1000;

  const isGrayZone = labelScore >= GRAY_ZONE_LOW && labelScore <= GRAY_ZONE_HIGH;
  const recommendedRoute = labelScore >= 0.5 ? 'label' : 'food';

  let reason: string;
  if (!isGrayZone && recommendedRoute === 'label') {
    reason = 'Hohe Text-/Kantendichte und geringe Farbsättigung – wahrscheinlich ein Nährwert-Etikett.';
  } else if (!isGrayZone && recommendedRoute === 'food') {
    reason = 'Ruhige Flächen oder höhere Farbsättigung – wahrscheinlich ein loses Lebensmittel.';
  } else {
    reason = 'Grauzone zwischen Verpackung und Lebensmittel – Prüfung per Vision-Anchor.';
  }

  return {
    recommendedRoute,
    labelScore,
    isGrayZone,
    reason,
    signals,
    elapsedMs: Math.round(performance.now() - startedAt),
  };
}
