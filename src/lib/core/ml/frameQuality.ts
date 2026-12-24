/** Judges camera frames of a label from their pixels alone. Free of DOM APIs. */
import type { GrayImage } from './tableImage.ts';
import { median } from './tableLayout.ts';

export interface FrameQuality {
	/** Luminance of the brightest areas, usually the paper (0–255) */
	brightness: number;
	/** Typical height of a line of text in px; undefined without several lines of text */
	textHeight?: number;
	/** How abruptly dark turns to light: near 1 for crisp edges, near 0 for blur */
	sharpness: number;
}

/** What to tell the user about a frame. */
export type FrameHint = 'dark' | 'no-text' | 'small' | 'blurry' | 'good';

const STRIPS = 6;
const MIN_LINES = 4;
/** Luminance difference that counts as an edge of a character */
const EDGE = 28;

const MIN_BRIGHTNESS = 70;
const MIN_TEXT_HEIGHT = 10;
const MIN_SHARPNESS = 0.55;

/** Heights of the lines of text in one vertical strip; narrow strips forgive a tilted label. */
function lineHeights({ data, width, height }: GrayImage, x0: number, x1: number): number[] {
	const edges = new Float32Array(height);
	for (let y = 0; y < height; y++) {
		let count = 0;
		for (let x = x0 + 2; x < x1; x++) {
			const at = y * width + x;
			if (Math.abs((data[at] ?? 0) - (data[at - 2] ?? 0)) > EDGE) count++;
		}
		edges[y] = count / (x1 - x0);
	}
	const heights: number[] = [];
	let run = 0;
	for (let y = 0; y <= height; y++) {
		if ((edges[y] ?? 0) > 0.06) run++;
		else {
			if (run >= 3) heights.push(run);
			run = 0;
		}
	}
	return heights;
}

export function measureFrame(image: GrayImage): FrameQuality {
	const { data, width, height } = image;
	const histogram = new Uint32Array(256);
	for (const value of data) histogram[value] = (histogram[value] ?? 0) + 1;
	let above = 0;
	let brightness = 255;
	for (; brightness > 0; brightness--) {
		above += histogram[brightness] ?? 0;
		if (above >= data.length * 0.1) break;
	}

	// Share of the contrast within 7 px that is crossed within 2 px
	let steps = 0;
	let edges = 0;
	for (let y = 0; y < height; y += 6) {
		for (let x = 3; x < width - 3; x += 3) {
			const at = y * width + x;
			let low = 255;
			let high = 0;
			let step = 0;
			for (let i = at - 3; i <= at + 3; i++) {
				const value = data[i] ?? 0;
				low = Math.min(low, value);
				high = Math.max(high, value);
				if (i > at - 2) step = Math.max(step, Math.abs(value - (data[i - 2] ?? 0)));
			}
			if (high - low < EDGE * 1.5) continue;
			steps += step / (high - low);
			edges++;
		}
	}

	const strips = Array.from({ length: STRIPS }, (_, i) =>
		lineHeights(image, Math.floor((i * width) / STRIPS), Math.floor(((i + 1) * width) / STRIPS))
	).filter((lines) => lines.length >= MIN_LINES);
	return {
		brightness,
		textHeight: strips.length >= 2 ? median(strips.flat()) : undefined,
		sharpness: edges > 0 ? steps / edges : 0,
	};
}

/** `scale`: measured px per px of the camera image. */
export function judgeFrame(
	{ brightness, textHeight, sharpness }: FrameQuality,
	scale = 1
): FrameHint {
	if (brightness < MIN_BRIGHTNESS) return 'dark';
	// Without any edge there is nothing in the frame yet
	if (sharpness > 0 && sharpness < MIN_SHARPNESS) return 'blurry';
	if (textHeight === undefined) return 'no-text';
	return textHeight / scale < MIN_TEXT_HEIGHT ? 'small' : 'good';
}

/** Changes the hint only when two frames in a row agree, so that it does not flicker. */
export class HintSmoother {
	#shown: FrameHint | null = null;
	#last: FrameHint | null = null;

	push(hint: FrameHint): FrameHint | null {
		if (hint === this.#last) this.#shown = hint;
		this.#last = hint;
		return this.#shown;
	}
}

export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** The part of the camera image behind `frame`, for a video that covers `view` completely. */
export function areaBehind(video: Pick<Box, 'width' | 'height'>, view: Box, frame: Box): Box {
	const scale = Math.max(view.width / video.width, view.height / video.height);
	const left = view.x + (view.width - video.width * scale) / 2;
	const top = view.y + (view.height - video.height * scale) / 2;
	const x0 = Math.max(0, (frame.x - left) / scale);
	const y0 = Math.max(0, (frame.y - top) / scale);
	const x1 = Math.min(video.width, (frame.x + frame.width - left) / scale);
	const y1 = Math.min(video.height, (frame.y + frame.height - top) / scale);
	return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}
