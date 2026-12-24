export interface DecodedImage {
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  dispose: () => void;
}

export interface ScaledCanvasResult {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  drawWidth: number;
  drawHeight: number;
}

/**
 * Gibt den Backing-Store einer temporären Canvas sofort frei (wichtig für iOS Safari / WebKit).
 */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Dekodiert ein Bild-Blob via createImageBitmap (mit Fallback auf HTMLImageElement).
 * Der Aufrufer MUSS `dispose()` in einem `finally`-Block aufrufen.
 */
export async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    let disposed = false;
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        bitmap.close();
      },
    };
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      dispose: () => {
        URL.revokeObjectURL(url);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Dekodiert ein Bild und zeichnet es proportional auf maximal `maxDim` skaliert
 * auf eine neue Canvas. Der Aufrufer MUSS `releaseCanvas(canvas)` in `finally` aufrufen.
 */
export async function drawScaledToCanvas(
  file: Blob,
  maxDim: number,
  contextOptions?: CanvasRenderingContext2DSettings
): Promise<ScaledCanvasResult> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', contextOptions);
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('2D Canvas-Kontext nicht verfügbar.');
  }

  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImage(file);
    const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
    const drawWidth = Math.max(1, Math.round(decoded.width * scale));
    const drawHeight = Math.max(1, Math.round(decoded.height * scale));
    canvas.width = drawWidth;
    canvas.height = drawHeight;
    ctx.drawImage(decoded.source, 0, 0, drawWidth, drawHeight);
    return {
      canvas,
      ctx,
      width: decoded.width,
      height: decoded.height,
      drawWidth,
      drawHeight,
    };
  } catch (err) {
    releaseCanvas(canvas);
    throw err;
  } finally {
    decoded?.dispose();
  }
}

/** Speichert das aktuelle Videobild als JPEG; `null`, wenn (noch) kein Bild anliegt. */
export async function captureVideoFrame(video: HTMLVideoElement): Promise<File | null> {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return null;
  const canvas = document.createElement('canvas');
  try {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9)
    );
    return blob && new File([blob], 'kamera.jpg', { type: 'image/jpeg' });
  } catch {
    return null;
  } finally {
    releaseCanvas(canvas);
  }
}
