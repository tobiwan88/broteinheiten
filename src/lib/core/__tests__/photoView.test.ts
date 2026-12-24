import { describe, expect, it } from 'vitest';
import { fitView, panView, toPhotoPoint, zoomView } from '../photoView.ts';

const photo = { width: 1000, height: 2000 };
const box = { width: 300, height: 200 };
const table = { centerX: 600, centerY: 900, width: 600, height: 300, angle: 0.1 };

describe('photo view', () => {
	it('shows the whole photo or the whole table', () => {
		expect(fitView(photo, box)).toEqual({ center: { x: 500, y: 1000 }, scale: 0.1, angle: 0 });
		expect(fitView(photo, box, table)).toEqual({ center: { x: 600, y: 900 }, scale: 0.5, angle: 0.1 });
	});

	it('maps a tap to the photo, also when the table is tilted', () => {
		const view = fitView(photo, box, table);
		expect(toPhotoPoint(view, box, { x: 150, y: 100 })).toEqual({ x: 600, y: 900 });
		const right = toPhotoPoint(view, box, { x: 250, y: 100 });
		// The text runs down to the right in the photo
		expect(right.x).toBeCloseTo(600 + 200 * Math.cos(0.1));
		expect(right.y).toBeCloseTo(900 + 200 * Math.sin(0.1));
	});

	it('zooms around the fingers within limits', () => {
		const view = fitView(photo, box, table);
		const point = { x: 220, y: 60 };
		const before = toPhotoPoint(view, box, point);
		const after = toPhotoPoint(zoomView(view, photo, box, 2, point), box, point);
		expect(after.x).toBeCloseTo(before.x);
		expect(after.y).toBeCloseTo(before.y);
		expect(zoomView(view, photo, box, 1000).scale).toBe(8);
		expect(zoomView(view, photo, box, 0.001).scale).toBe(0.1);
	});

	it('moves with the finger, but never off the photo', () => {
		const view = fitView(photo, box);
		expect(panView(view, photo, { x: 10, y: -20 }).center).toEqual({ x: 400, y: 1200 });
		expect(panView(view, photo, { x: 999, y: 999 }).center).toEqual({ x: 0, y: 0 });
	});
});
