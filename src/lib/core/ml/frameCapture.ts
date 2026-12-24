import { judgeFrame, measureFrame, type Box, type FrameHint } from './frameQuality.ts';
import { releaseCanvas } from './image.ts';
import { createCanvas, readGray } from './ocrImage.ts';
import { runPrecheck } from './precheck.ts';

/** Enough to judge small print, few enough pixels for several checks per second */
const MAX_MEASURED_DIMENSION = 720;
const BURST_FRAMES = 4;
const BURST_INTERVAL_MS = 90;

export interface Shot {
	/** The sharpest frame */
	file: File;
	/** The next best one, for a second opinion */
	secondFile?: File;
	hint: FrameHint;
}

const hasFrame = (video: HTMLVideoElement): boolean =>
	video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;

function checkArea(source: CanvasImageSource, area: Box): { hint: FrameHint; sharpness: number } {
	const scale = Math.min(1, MAX_MEASURED_DIMENSION / Math.max(area.width, area.height));
	const width = Math.max(1, Math.round(area.width * scale));
	const height = Math.max(1, Math.round(area.height * scale));
	const { canvas, ctx } = createCanvas(width, height);
	try {
		ctx.drawImage(source, area.x, area.y, area.width, area.height, 0, 0, width, height);
		const quality = measureFrame({
			data: readGray(ctx.getImageData(0, 0, width, height)),
			width,
			height,
		});
		return { hint: judgeFrame(quality, scale), sharpness: quality.sharpness };
	} finally {
		releaseCanvas(canvas);
	}
}

/** What stands between the current camera image and a legible photo of a label. */
export function checkVideo(video: HTMLVideoElement, area: Box): FrameHint | null {
	return hasFrame(video) ? checkArea(video, area).hint : null;
}

function toFile(canvas: HTMLCanvasElement): Promise<File | undefined> {
	return new Promise((resolve) =>
		canvas.toBlob(
			(blob) => resolve(blob ? new File([blob], 'kamera.jpg', { type: 'image/jpeg' }) : undefined),
			'image/jpeg',
			0.9
		)
	);
}

/** Takes a few frames in quick succession and keeps the two sharpest; `null` without an image. */
export async function captureSharpest(video: HTMLVideoElement, area: Box): Promise<Shot | null> {
	let shots: { canvas: HTMLCanvasElement; hint: FrameHint; sharpness: number }[] = [];
	try {
		for (let i = 0; i < BURST_FRAMES; i++) {
			if (i > 0) await new Promise((resolve) => setTimeout(resolve, BURST_INTERVAL_MS));
			if (!hasFrame(video)) break;
			const { canvas, ctx } = createCanvas(video.videoWidth, video.videoHeight);
			const shot = { canvas, hint: 'no-text' as FrameHint, sharpness: 0 };
			shots.push(shot);
			ctx.drawImage(video, 0, 0);
			Object.assign(shot, checkArea(canvas, area));
			shots.sort((a, b) => b.sharpness - a.sharpness);
			for (const { canvas } of shots.slice(2)) releaseCanvas(canvas);
			shots = shots.slice(0, 2);
		}
		const [best, second] = shots;
		const file = best && (await toFile(best.canvas));
		return file ? { file, secondFile: second && (await toFile(second.canvas)), hint: best.hint } : null;
	} catch {
		return null;
	} finally {
		for (const { canvas } of shots) releaseCanvas(canvas);
	}
}

/** Whether the photo clearly shows a label that a better photo would make legible. */
export async function isPoorLabel({ file, hint }: Shot): Promise<boolean> {
	if (hint === 'good' || hint === 'no-text') return false;
	const { recommendedRoute, isGrayZone } = await runPrecheck(file);
	return recommendedRoute === 'label' && !isGrayZone;
}
