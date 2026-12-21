<script lang="ts">
	import { t, decimal, progressText } from '#lib/state/i18n.ts';
	import { untrack } from 'svelte';
	import { estimateFoodUnits } from '#lib/core/be/calculator.ts';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { releaseCanvas } from '#lib/core/ml/image.ts';
	import {
		isLikelyFood,
		resetLiveVisionCanvas,
		runLiveVisionFrame,
		type LiveVisionOptions,
	} from '#lib/core/ml/vision.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { FoodItem, VisionCandidate } from '#lib/types/index.ts';
	import BottomDock from './BottomDock.svelte';
	import FoodIcon from './FoodIcon.svelte';
	import TopOverlay from './TopOverlay.svelte';

	interface Props {
		dimmed?: boolean;
		frozenImageUrl?: string | null;
		onAnalyzeFile: (file: File) => void;
		onPickFood: (food: FoodItem, source: 'vision' | 'manual', confidence?: number) => void;
		onLiveBarcode?: (barcode: string, format: string) => void;
		onOpenDrinks: () => void;
		onOpenSearch: () => void;
		onOpenPreferences: () => void;
		onOpenLab: () => void;
	}

	let {
		dimmed = false,
		frozenImageUrl = null,
		onAnalyzeFile,
		onPickFood,
		onLiveBarcode,
		onOpenDrinks,
		onOpenSearch,
		onOpenPreferences, onOpenLab,
	}: Props = $props();

	let videoEl = $state<HTMLVideoElement | null>(null);
	let fallbackInputEl = $state<HTMLInputElement | null>(null);

	let activeStream = $state.raw<MediaStream | null>(null);
	let cameraReady = $state(false);
	let cameraUnavailable = $state(false);
	let dragActive = $state(false);

	let liveCandidates = $state<VisionCandidate[]>([]);
	let liveHint = $state<string | null>(null);
	let liveStatus = $state<string | null>(null);
	let hasFirstFrame = $state(false);

	const BARCODE_COOLDOWN_MS = 4000;

	let cameraEpoch = 0;
	let liveLoopEpoch = 0;
	let liveTimer: ReturnType<typeof setTimeout> | null = null;
	let liveInFlight = false;
	let pendingTopFoodId: string | null = null;
	let consecutiveNonFoodFrames = 0;
	let liveTickCount = 0;
	let lastLiveBarcode: string | null = null;
	let lastLiveBarcodeAt = 0;

	function stopLiveLoop() {
		liveLoopEpoch += 1;
		if (liveTimer) {
			clearTimeout(liveTimer);
			liveTimer = null;
		}
	}

	function teardownCamera() {
		cameraEpoch += 1;
		stopLiveLoop();
		if (activeStream) {
			for (const track of activeStream.getTracks()) {
				track.stop();
			}
			activeStream = null;
		}
		if (videoEl) {
			videoEl.srcObject = null;
		}
		resetLiveVisionCanvas();
		cameraReady = false;
		liveCandidates = [];
		liveHint = null;
		liveStatus = null;
		pendingTopFoodId = null;
		consecutiveNonFoodFrames = 0;
		liveTickCount = 0;
		lastLiveBarcode = null;
		lastLiveBarcodeAt = 0;
	}

	function markCameraReady() {
		const el = videoEl;
		if (el && el.readyState >= 2 && el.videoWidth > 0) {
			cameraReady = true;
		}
	}

	async function startCamera() {
		if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
			cameraUnavailable = true;
			return;
		}

		const epoch = ++cameraEpoch;
		cameraReady = false;
		cameraUnavailable = false;

		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				video: {
					facingMode: { ideal: 'environment' },
					width: { ideal: 1280 },
					height: { ideal: 960 },
				},
				audio: false,
			});

			if (epoch !== cameraEpoch) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}

			activeStream = stream;
		} catch {
			if (epoch !== cameraEpoch) return;
			cameraUnavailable = true;
			cameraReady = false;
		}
	}

	function scheduleNextLiveFrame(delayMs: number, options: LiveVisionOptions, loopEpoch: number) {
		if (loopEpoch !== liveLoopEpoch || dimmed || !cameraReady) return;
		if (liveTimer) clearTimeout(liveTimer);
		liveTimer = setTimeout(() => {
			void runLiveTick(options);
		}, delayMs);
	}

	async function runLiveTick(options: LiveVisionOptions) {
		if (dimmed || !cameraReady) return;
		const loopEpoch = liveLoopEpoch;
		if (typeof document !== 'undefined' && document.hidden) {
			scheduleNextLiveFrame(900, options, loopEpoch);
			return;
		}

		const el = videoEl;
		if (!el || liveInFlight || el.readyState < 2 || el.videoWidth <= 0) {
			scheduleNextLiveFrame(450, options, loopEpoch);
			return;
		}

		const epoch = cameraEpoch;
		liveInFlight = true;
		try {
			const shouldScanBarcode = onLiveBarcode !== undefined && liveTickCount % 2 === 0;
			liveTickCount += 1;
			if (shouldScanBarcode) {
				try {
					const { detectBarcodeFromVideo } = await import('#lib/core/ml/barcode.ts');
					const hit = await detectBarcodeFromVideo(el);
					if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || dimmed) return;
					if (hit) {
						const now = Date.now();
						const isCooldown =
							hit.rawValue === lastLiveBarcode && now - lastLiveBarcodeAt < BARCODE_COOLDOWN_MS;
						if (!isCooldown) {
							lastLiveBarcode = hit.rawValue;
							lastLiveBarcodeAt = now;
							stopLiveLoop();
							onLiveBarcode(hit.rawValue, hit.format);
							return;
						}
					}
				} catch {
					// Barcode detection failures must never break live vision
				}
			}

			const res = await runLiveVisionFrame(el, options, (progress) => {
				if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || dimmed || hasFirstFrame) {
					return;
				}
				if (progress.message) {
					liveStatus = progress.message;
				}
			});
			if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || dimmed) return;

			if (res) {
				hasFirstFrame = true;
				liveStatus = null;
				if (isLikelyFood(res.candidates)) {
					if (liveCandidates.length === 0) {
						liveCandidates = res.candidates.slice(0, 3);
						liveHint = null;
						pendingTopFoodId = null;
						consecutiveNonFoodFrames = 0;
					} else {
						consecutiveNonFoodFrames = 0;
						const newTopId = res.candidates[0]?.foodId ?? null;
						const currentTopId = liveCandidates[0]?.foodId ?? null;
						if (newTopId === currentTopId) {
							liveCandidates = res.candidates.slice(0, 3);
							liveHint = null;
							pendingTopFoodId = null;
						} else if (newTopId === pendingTopFoodId) {
							liveCandidates = res.candidates.slice(0, 3);
							liveHint = null;
							pendingTopFoodId = null;
						} else {
							pendingTopFoodId = newTopId;
						}
					}
				} else {
					consecutiveNonFoodFrames += 1;
					pendingTopFoodId = null;
					if (liveCandidates.length === 0) {
						liveHint = 'Essen in den Rahmen halten';
					} else if (consecutiveNonFoodFrames >= 2) {
						liveCandidates = [];
						liveHint = 'Essen in den Rahmen halten';
					}
				}
				const adaptiveDelay = Math.min(1800, Math.max(450, Math.round(res.inferenceMs * 1.15)));
				scheduleNextLiveFrame(adaptiveDelay, options, loopEpoch);
			} else {
				scheduleNextLiveFrame(350, options, loopEpoch);
			}
		} catch {
			if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || dimmed) return;
			liveStatus = null;
			scheduleNextLiveFrame(1800, options, loopEpoch);
		} finally {
			liveInFlight = false;
		}
	}

	function formatCandidateEstimate(candidate: VisionCandidate): string {
		const food = FOOD_MAP[candidate.foodId];
		if (!food) return '';
		const { units } = estimateFoodUnits(food, settingsStore.unitMode);
		return `~${decimal(units)} ${settingsStore.unitMode}`;
	}

	let displayCandidates = $derived(
		liveCandidates.map((candidate) => ({
			candidate,
			estimate: formatCandidateEstimate(candidate),
		}))
	);

	function pickLiveCandidate(candidate: VisionCandidate) {
		const food = FOOD_MAP[candidate.foodId];
		if (!food) return;
		stopLiveLoop();
		onPickFood(food, 'vision', candidate.confidence);
	}

	function capturePhoto() {
		const el = videoEl;
		if (!el || el.readyState < 2 || el.videoWidth <= 0 || el.videoHeight <= 0) return;

		const epoch = cameraEpoch;
		stopLiveLoop();

		const canvas = document.createElement('canvas');
		canvas.width = el.videoWidth;
		canvas.height = el.videoHeight;
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			releaseCanvas(canvas);
			return;
		}
		try {
			ctx.drawImage(el, 0, 0, canvas.width, canvas.height);

			canvas.toBlob(
				(blob) => {
					releaseCanvas(canvas);
					if (epoch !== cameraEpoch || dimmed) return;
					if (!blob) {
						if (cameraReady && !dimmed) {
							void runLiveTick({
								variant: settingsStore.visionVariant,
								backend: settingsStore.backend,
								enabledPacks: [...settingsStore.enabledPacks],
							});
						}
						return;
					}
					const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
					const file = new File([blob], `kamera-${stamp}.jpg`, { type: 'image/jpeg' });
					onAnalyzeFile(file);
				},
				'image/jpeg',
				0.9
			);
		} catch {
			releaseCanvas(canvas);
		}
	}

	function triggerFallbackUpload() {
		fallbackInputEl?.click();
	}

	function handleFallbackChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		onAnalyzeFile(file);
	}

	function handleDragOver(event: DragEvent) {
		event.preventDefault();
		if (!dragActive) dragActive = true;
	}

	function handleDragLeave(event: DragEvent) {
		if (event.currentTarget === event.target) {
			dragActive = false;
		}
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		dragActive = false;
		const file = event.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/')) {
			onAnalyzeFile(file);
		}
	}

	// Start camera on mount and tear down strictly on unmount
	$effect(() => {
		untrack(() => {
			void startCamera();
		});
		return () => {
			teardownCamera();
		};
	});

	// Attach MediaStream to <video> whenever stream or element changes
	$effect(() => {
		const el = videoEl;
		const stream = activeStream;
		if (!el || !stream) return;
		if (el.srcObject !== stream) {
			el.srcObject = stream;
		}
		if (el.readyState >= 2 && el.videoWidth > 0) {
			cameraReady = true;
		}
		const playPromise = el.play();
		if (playPromise && typeof playPromise.catch === 'function') {
			playPromise.catch(() => {
				// Autoplay on iOS Safari may resolve on the next frame
			});
		}
	});

	// Run live recognition when camera is ready and not dimmed by an open sheet
	$effect(() => {
		const ready = cameraReady;
		const paused = dimmed;
		const variant = settingsStore.visionVariant;
		const backend = settingsStore.backend;
		const enabledPacks = [...settingsStore.enabledPacks];

		if (!ready || paused) {
			if (paused) {
				pendingTopFoodId = null;
				consecutiveNonFoodFrames = 0;
			}
			stopLiveLoop();
			return;
		}

		const options: LiveVisionOptions = { variant, backend, enabledPacks };
		untrack(() => {
			void runLiveTick(options);
		});

		return () => {
			stopLiveLoop();
		};
	});
</script>

<div
	class={['camera-root', dragActive && 'is-dragging']}
	role="region"
	aria-label={t('Kamerasucher')}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
>
	<div class={['camera-stage', dimmed && 'is-dimmed']}>
		<video
			bind:this={videoEl}
			class={['camera-media', !cameraReady && 'is-invisible']}
			playsinline
			muted
			autoplay
			onloadedmetadata={markCameraReady}
			onloadeddata={markCameraReady}
			oncanplay={markCameraReady}
		></video>

		{#if frozenImageUrl}
			<img class="camera-media frozen-layer" src={frozenImageUrl} alt="" aria-hidden="true" />
		{:else if cameraUnavailable || !cameraReady}
			<div class="studio-backdrop" aria-hidden="true"></div>
		{/if}

		{#if !dimmed}
			<div class="focus-stage">
				<div class="focus-frame">
					<span class="corner corner-tl" aria-hidden="true"></span>
					<span class="corner corner-tr" aria-hidden="true"></span>
					<span class="corner corner-bl" aria-hidden="true"></span>
					<span class="corner corner-br" aria-hidden="true"></span>

					{#if cameraUnavailable && !frozenImageUrl}
						<button type="button" class="studio-hint" onclick={triggerFallbackUpload}>
							{t('Foto hochladen oder hierher ziehen')}
						</button>
					{/if}
				</div>
			</div>

			{#if cameraReady && (displayCandidates.length > 0 || (!hasFirstFrame && liveStatus) || (liveHint && !liveStatus))}
				<div class="live-anchor">
					{#if displayCandidates.length > 0}
						<div class="live-pills">
							{#each displayCandidates as item (item.candidate.foodId)}
								<button
									type="button"
									class="live-pill"
									onclick={() => pickLiveCandidate(item.candidate)}
								>
									<span class="live-pill-icon" aria-hidden="true">
										<FoodIcon category={item.candidate.category} size={17} />
									</span>
									<span class="live-pill-label">
										{t(item.candidate.nameDe)}{#if item.estimate}&nbsp;·&nbsp;<span class="tabular">{item.estimate}</span>{/if}
									</span>
								</button>
							{/each}
						</div>
					{:else if !hasFirstFrame && liveStatus}
						<span class="live-status" role="status">{progressText(liveStatus)}</span>
					{:else if liveHint && liveCandidates.length === 0 && !liveStatus}
						<span class="live-hint" role="status">{t(liveHint)}</span>
					{/if}
				</div>
			{/if}
		{/if}

		<div class={['dim-scrim', dimmed && 'is-visible']} aria-hidden="true"></div>
	</div>

	{#if dragActive}
		<div class="drop-scrim" aria-hidden="true">
			<span class="drop-pill">{t('Foto hier ablegen')}</span>
		</div>
	{/if}

	<TopOverlay onUploadFile={onAnalyzeFile} {onOpenPreferences} {onOpenLab} hidden={dimmed} />

	<BottomDock
		{cameraReady}
		{onOpenDrinks}
		onCapture={capturePhoto}
		{onOpenSearch}
		onFallbackUpload={triggerFallbackUpload}
		hidden={dimmed}
	/>

	<input
		bind:this={fallbackInputEl}
		class="sr-only"
		type="file"
		accept="image/*"
		aria-label={t('Foto hochladen')}
		tabindex="-1"
		onchange={handleFallbackChange}
	/>
</div>

<style>
	.camera-root {
		position: relative;
		width: 100%;
		height: 100dvh;
		overflow: hidden;
		background: #0d0e0f;
	}

	.camera-stage {
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		transform-origin: center center;
		transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
			border-radius 320ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.camera-stage.is-dimmed {
		transform: scale(0.95);
		border-radius: 24px;
	}

	.camera-media {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.camera-media.is-invisible {
		opacity: 0;
	}

	.frozen-layer {
		z-index: 2;
	}

	.studio-backdrop {
		position: absolute;
		inset: 0;
		z-index: 1;
		background: radial-gradient(circle at 50% 44%, #25282a 0%, #161819 58%, #0f1011 100%);
	}

	.focus-stage {
		position: absolute;
		inset: 0;
		z-index: 4;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: max(68px, env(safe-area-inset-top)) 20px max(124px, env(safe-area-inset-bottom));
		pointer-events: none;
	}

	.focus-frame {
		position: relative;
		width: min(72vw, 72dvh);
		height: min(72vw, 72dvh);
		max-width: 440px;
		max-height: 440px;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.corner {
		position: absolute;
		width: 34px;
		height: 34px;
		border-color: rgba(255, 255, 255, 0.68);
		border-style: solid;
		border-width: 0;
		pointer-events: none;
	}

	.corner-tl {
		top: 0;
		left: 0;
		border-top-width: 2px;
		border-left-width: 2px;
		border-top-left-radius: 20px;
	}

	.corner-tr {
		top: 0;
		right: 0;
		border-top-width: 2px;
		border-right-width: 2px;
		border-top-right-radius: 20px;
	}

	.corner-bl {
		bottom: 0;
		left: 0;
		border-bottom-width: 2px;
		border-left-width: 2px;
		border-bottom-left-radius: 20px;
	}

	.corner-br {
		bottom: 0;
		right: 0;
		border-bottom-width: 2px;
		border-right-width: 2px;
		border-bottom-right-radius: 20px;
	}

	.studio-hint {
		pointer-events: auto;
		padding: 12px 18px;
		border-radius: var(--radius-pill);
		font-size: 0.9rem;
		font-weight: 500;
		color: rgba(255, 255, 255, 0.64);
		text-align: center;
		transition: color 140ms ease, background-color 140ms ease;
	}

	.studio-hint:hover {
		color: rgba(255, 255, 255, 0.9);
		background: rgba(255, 255, 255, 0.06);
	}

	.live-anchor {
		position: fixed;
		left: 20px;
		right: 20px;
		bottom: calc(104px + env(safe-area-inset-bottom, 0px));
		z-index: 32;
		max-width: 380px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		pointer-events: none;
	}

	.live-pills {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 7px;
		width: 100%;
	}

	.live-pill {
		pointer-events: auto;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		max-width: 100%;
		min-height: 42px;
		padding: 8px 16px 8px 12px;
		border-radius: var(--radius-pill);
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		color: rgba(255, 255, 255, 0.96);
		font-size: 0.9rem;
		font-weight: 500;
		letter-spacing: -0.01em;
		transition: background-color 120ms ease, transform 90ms ease;
	}

	.live-pill:hover {
		background: rgba(36, 36, 36, 0.56);
	}

	.live-pill:active {
		background: var(--glass-bg-active);
		transform: scale(0.97);
	}

	.live-pill-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: rgba(255, 255, 255, 0.82);
		flex-shrink: 0;
	}

	.live-pill-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.live-status {
		display: inline-flex;
		align-items: center;
		min-height: 30px;
		padding: 4px 12px;
		border-radius: var(--radius-pill);
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		color: rgba(255, 255, 255, 0.86);
		font-size: 0.78rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.live-hint {
		display: inline-flex;
		align-items: center;
		min-height: 38px;
		padding: 6px 16px;
		border-radius: var(--radius-pill);
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		color: rgba(255, 255, 255, 0.9);
		font-size: 0.86rem;
		font-weight: 500;
		letter-spacing: -0.01em;
		text-align: center;
	}

	.dim-scrim {
		position: absolute;
		inset: 0;
		z-index: 6;
		background: rgba(0, 0, 0, 0.36);
		opacity: 0;
		pointer-events: none;
		transition: opacity 280ms ease;
	}

	.dim-scrim.is-visible {
		opacity: 1;
	}

	.drop-scrim {
		position: absolute;
		inset: 0;
		z-index: 40;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(18, 19, 20, 0.45);
		backdrop-filter: blur(6px);
		-webkit-backdrop-filter: blur(6px);
		pointer-events: none;
	}

	.drop-pill {
		padding: 12px 20px;
		border-radius: var(--radius-pill);
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		color: #ffffff;
		font-size: 0.94rem;
		font-weight: 600;
	}

	@media (prefers-reduced-motion: reduce) {
		.camera-stage,
		.dim-scrim,
		.live-pill,
		.studio-hint {
			transition: none;
		}
	}
</style>
