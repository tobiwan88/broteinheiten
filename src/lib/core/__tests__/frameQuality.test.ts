import { describe, expect, it } from 'vitest';
import { areaBehind, HintSmoother, judgeFrame, measureFrame } from '../ml/frameQuality.ts';

/** Lines of vertical strokes, like small print; `ramp`: px from ink to paper. */
function page({ lineHeight = 16, ramp = 1, paper = 230, ink = 40 } = {}) {
	const width = 480;
	const height = 400;
	const data = new Uint8Array(width * height).fill(paper);
	const pitch = 12 + 2 * ramp;
	for (let y = 0; y < height; y++) {
		if (y % (lineHeight * 2) >= lineHeight) continue;
		for (let x = 0; x < width; x++) {
			const distance = Math.abs((x % pitch) - pitch / 2);
			const share = Math.min(1, Math.max(0, (distance - 1) / ramp));
			data[y * width + x] = ink + (paper - ink) * share;
		}
	}
	return { data, width, height };
}

describe('frame quality', () => {
	it('finds crisp lines of text and their height', () => {
		const quality = measureFrame(page());
		expect(quality.textHeight).toBe(16);
		expect(quality.sharpness).toBeGreaterThan(0.8);
		expect(judgeFrame(quality)).toBe('good');
	});

	it('names what is wrong', () => {
		expect(judgeFrame(measureFrame(page({ ramp: 9 })))).toBe('blurry');
		expect(judgeFrame(measureFrame(page({ lineHeight: 6 })))).toBe('small');
		expect(judgeFrame(measureFrame(page({ paper: 50, ink: 5 })))).toBe('dark');
		expect(judgeFrame(measureFrame(page({ paper: 200, ink: 200 })))).toBe('no-text');
	});

	it('judges the size in pixels of the camera image', () => {
		const quality = { brightness: 200, textHeight: 8, sharpness: 0.9 };
		expect(judgeFrame(quality, 1)).toBe('small');
		expect(judgeFrame(quality, 0.5)).toBe('good');
	});

	it('shows a hint only once it is stable', () => {
		const smoother = new HintSmoother();
		expect(smoother.push('blurry')).toBeNull();
		expect(smoother.push('blurry')).toBe('blurry');
		expect(smoother.push('good')).toBe('blurry');
		expect(smoother.push('blurry')).toBe('blurry');
		expect(smoother.push('good')).toBe('blurry');
		expect(smoother.push('good')).toBe('good');
	});

	it('finds the image behind the frame when the video is cropped to the screen', () => {
		const view = { x: 0, y: 0, width: 400, height: 800 };
		const frame = { x: 50, y: 200, width: 300, height: 400 };
		// 1000 x 1000 is shown at 0.8; 200 px are cut off on both sides
		expect(areaBehind({ width: 1000, height: 1000 }, view, frame)).toEqual({
			x: 312.5,
			y: 250,
			width: 375,
			height: 500,
		});
	});
});
