<script lang="ts">
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import type { NumberSpot } from '#lib/core/ml/numberSpot.ts';
	import {
		fitView,
		panView,
		toPhotoPoint,
		toTransform,
		zoomView,
		type PhotoView,
		type Point,
	} from '#lib/core/photoView.ts';
	import { t } from '#lib/state/i18n.ts';
	import type { PhotoRegion } from '#lib/types/index.ts';

	interface Props {
		url: string;
		/** Shown first; the rest of the photo is within reach */
		region?: PhotoRegion;
		onPick: (spot: NumberSpot) => void;
	}

	let { url, region, onPick }: Props = $props();

	/** Half a fingertip in CSS px */
	const FINGER = 22;
	/** Movement that is still a tap */
	const TAP_SLOP = 8;
	const ZOOM_STEP = 1.6;
	const PAN_STEP = 40;

	let width = $state(0);
	let height = $state(0);
	let naturalWidth = $state(0);
	let naturalHeight = $state(0);

	let box = $derived({ width, height });
	let photo = $derived({ width: naturalWidth, height: naturalHeight });
	let visible = $derived(width > 0 && naturalWidth > 0);
	let moved = $state.raw<PhotoView | null>(null);
	let view = $derived(moved ?? fitView(photo, box, region));
	let picked = $state.raw<Point | null>(null);

	/** Fingers on the photo */
	let pointers: (Point & { id: number })[] = [];
	let start: Point | null = null;

	function pick(point: Point) {
		if (!visible) return;
		picked = toPhotoPoint(view, box, point);
		onPick({ ...picked, reach: FINGER / view.scale, angle: view.angle });
	}

	const zoom = (factor: number, point?: Point) =>
		(moved = zoomView(view, photo, box, factor, point));

	function pointOf(event: PointerEvent & { currentTarget: HTMLElement }): Point {
		const { left, top } = event.currentTarget.getBoundingClientRect();
		return { x: event.clientX - left, y: event.clientY - top };
	}

	function handleDown(event: PointerEvent & { currentTarget: HTMLElement }) {
		event.currentTarget.setPointerCapture(event.pointerId);
		const point = pointOf(event);
		pointers = [...pointers, { id: event.pointerId, ...point }];
		start = pointers.length === 1 ? point : null;
	}

	function handleMove(event: PointerEvent & { currentTarget: HTMLElement }) {
		const before = pointers.find(({ id }) => id === event.pointerId);
		if (!before || !visible) return;
		const point = pointOf(event);
		if (start && Math.hypot(point.x - start.x, point.y - start.y) <= TAP_SLOP) return;
		start = null;
		pointers = pointers.map((pointer) => (pointer === before ? { ...pointer, ...point } : pointer));
		const other = pointers.find(({ id }) => id !== event.pointerId);
		if (other) {
			const distance = (from: Point) => Math.max(1, Math.hypot(from.x - other.x, from.y - other.y));
			zoom(distance(point) / distance(before), other);
		} else moved = panView(view, photo, { x: point.x - before.x, y: point.y - before.y });
	}

	function handleUp(event: PointerEvent) {
		pointers = pointers.filter(({ id }) => id !== event.pointerId);
		if (start && event.type === 'pointerup') pick(start);
		start = null;
	}

	/** Arrow keys move the photo under the cross in the middle, Enter picks what is there. */
	function handleKey(event: KeyboardEvent) {
		const by = {
			ArrowLeft: { x: PAN_STEP, y: 0 },
			ArrowRight: { x: -PAN_STEP, y: 0 },
			ArrowUp: { x: 0, y: PAN_STEP },
			ArrowDown: { x: 0, y: -PAN_STEP },
		}[event.key];
		if (by) moved = panView(view, photo, by);
		else if (event.key === 'Enter') pick({ x: width / 2, y: height / 2 });
		else return;
		event.preventDefault();
	}
</script>

<div class="picker">
	<button
		type="button"
		class="photo"
		aria-label={t('Foto des Etiketts: Zahl antippen')}
		bind:clientWidth={width}
		bind:clientHeight={height}
		onpointerdown={handleDown}
		onpointermove={handleMove}
		onpointerup={handleUp}
		onpointercancel={handleUp}
		onkeydown={handleKey}
	>
		<span class="layer" style:transform={visible ? toTransform(view, box) : null}>
			<img
				src={url}
				alt=""
				draggable="false"
				class={{ visible }}
				bind:naturalWidth
				bind:naturalHeight
			/>
			{#if picked}
				<span
					class="mark"
					style:left="{picked.x}px"
					style:top="{picked.y}px"
					style:--size="{(2 * FINGER) / view.scale}px"
				></span>
			{/if}
		</span>
		<span class="cross" aria-hidden="true"></span>
	</button>
	<div class="zoom">
		<button type="button" aria-label={t('Verkleinern')} onclick={() => zoom(1 / ZOOM_STEP)}>
			<Minus size={20} aria-hidden="true" />
		</button>
		<button type="button" aria-label={t('Vergrößern')} onclick={() => zoom(ZOOM_STEP)}>
			<Plus size={20} aria-hidden="true" />
		</button>
	</div>
</div>

<style>
	.picker {
		position: relative;
		flex-shrink: 0;
	}

	.photo {
		position: relative;
		display: block;
		width: 100%;
		height: clamp(170px, 36dvh, 340px);
		border-radius: 14px;
		overflow: hidden;
		background: #121314;
		/* Pan and pinch belong to the photo here */
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	.layer {
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
	}

	img {
		display: block;
		max-width: none;
		opacity: 0;
	}

	img.visible {
		opacity: 1;
	}

	.mark {
		position: absolute;
		width: var(--size);
		height: var(--size);
		margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
		border: calc(var(--size) / 16) solid var(--accent);
		border-radius: 50%;
		box-shadow: 0 0 0 calc(var(--size) / 28) #ffffff;
	}

	.cross {
		display: none;
		position: absolute;
		inset: calc(50% - 12px);
		border: 2px solid var(--accent);
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.4);
	}

	.photo:focus-visible .cross {
		display: block;
	}

	.zoom {
		position: absolute;
		right: 8px;
		bottom: 8px;
		display: flex;
		gap: 8px;
	}

	.zoom button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: rgba(18, 19, 20, 0.78);
		border: 1px solid var(--glass-border);
		color: #ffffff;
	}
</style>
