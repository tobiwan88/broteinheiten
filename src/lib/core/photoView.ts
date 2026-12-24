/** Pan and zoom of a photo in a box on the screen. Free of DOM APIs. */
import type { PhotoRegion } from '../types/index.ts';

export interface Point {
	x: number;
	y: number;
}

export interface Size {
	width: number;
	height: number;
}

export interface PhotoView {
	/** Point of the photo in the middle of the box */
	center: Point;
	/** Screen px per photo px */
	scale: number;
	/** Clockwise tilt in the photo that the view levels, in radians */
	angle: number;
}

const MAX_SCALE = 8;

/** Shows the region as large as possible, or the whole photo. */
export function fitView(photo: Size, box: Size, region?: PhotoRegion): PhotoView {
	const { width, height } = region ?? photo;
	return {
		center: region
			? { x: region.centerX, y: region.centerY }
			: { x: photo.width / 2, y: photo.height / 2 },
		scale: Math.min(box.width / width, box.height / height),
		angle: region?.angle ?? 0,
	};
}

/** Photo px for a distance on the screen. */
function toPhotoDistance({ scale, angle }: PhotoView, { x, y }: Point): Point {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return { x: (cos * x - sin * y) / scale, y: (sin * x + cos * y) / scale };
}

/** Point of the photo under a point of the box. */
export function toPhotoPoint(view: PhotoView, box: Size, point: Point): Point {
	const offset = toPhotoDistance(view, {
		x: point.x - box.width / 2,
		y: point.y - box.height / 2,
	});
	return { x: view.center.x + offset.x, y: view.center.y + offset.y };
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/** Moves the photo with the finger; its edge stops in the middle of the box. */
export function panView(view: PhotoView, photo: Size, by: Point): PhotoView {
	const { x, y } = toPhotoDistance(view, by);
	return {
		...view,
		center: {
			x: clamp(view.center.x - x, photo.width),
			y: clamp(view.center.y - y, photo.height),
		},
	};
}

/** Zooms so that the photo stays in place under `point`. */
export function zoomView(
	view: PhotoView,
	photo: Size,
	box: Size,
	factor: number,
	point: Point = { x: box.width / 2, y: box.height / 2 }
): PhotoView {
	const smallest = Math.min(fitView(photo, box).scale, view.scale);
	const scale = Math.min(Math.max(MAX_SCALE, view.scale), Math.max(smallest, view.scale * factor));
	const zoomed = { ...view, scale };
	const before = toPhotoPoint(view, box, point);
	const after = toPhotoPoint(zoomed, box, point);
	return {
		...zoomed,
		center: {
			x: clamp(view.center.x + before.x - after.x, photo.width),
			y: clamp(view.center.y + before.y - after.y, photo.height),
		},
	};
}

/** CSS transform for the photo in its natural size, with its origin in the top left corner. */
export function toTransform({ center, scale, angle }: PhotoView, box: Size): string {
	const cos = Math.cos(angle) * scale;
	const sin = Math.sin(angle) * scale;
	const x = box.width / 2 - cos * center.x - sin * center.y;
	const y = box.height / 2 + sin * center.x - cos * center.y;
	return `matrix(${cos}, ${-sin}, ${sin}, ${cos}, ${x}, ${y})`;
}
