<script lang="ts">
	import { untrack } from 'svelte';
	import { estimateFoodUnits } from '#lib/core/be/calculator.ts';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { captureSharpest, isPoorLabel } from '#lib/core/ml/frameCapture.ts';
	import { areaBehind, type FrameHint } from '#lib/core/ml/frameQuality.ts';
	import { Camera } from '#lib/state/camera.svelte.ts';
	import { decimal, progressText, t } from '#lib/state/i18n.ts';
	import { LabelGuide } from '#lib/state/labelGuide.svelte.ts';
	import { LiveScan } from '#lib/state/liveScan.svelte.ts';
	import { portionDefaultsStore } from '#lib/state/portionDefaults.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { FoodItem } from '#lib/types/index.ts';
	import BottomDock from './BottomDock.svelte';
	import CameraProblemNotice from './CameraProblemNotice.svelte';
	import FoodIcon from './FoodIcon.svelte';
	import TopOverlay from './TopOverlay.svelte';

	interface Props {
		dimmed?: boolean;
		frozenImageUrl?: string | null;
		/** The next photo should show a nutrition table */
		labelWanted?: boolean;
		/** A message is on screen, which would cover the suggestions with large text */
		hideSuggestions?: boolean;
		onAnalyzeFile: (file: File, secondFrame?: File) => void;
		onLabelWanted: (wanted: boolean) => void;
		onPickFood: (food: FoodItem, source: 'vision', confidence: number) => void;
		onLiveBarcode: (barcode: string, format: string) => void;
		onOpenDrinks: () => void;
		onOpenSearch: () => void;
		onOpenPreferences: () => void;
	}

	let {
		dimmed = false,
		frozenImageUrl = null,
		labelWanted = false,
		hideSuggestions = false,
		onAnalyzeFile,
		onLabelWanted,
		onPickFood,
		onLiveBarcode,
		onOpenDrinks,
		onOpenSearch,
		onOpenPreferences,
	}: Props = $props();

	const camera = new Camera();
	const live = new LiveScan();
	const guide = new LabelGuide();

	const LABEL_HINTS: Record<FrameHint, string> = {
		dark: 'Zu dunkel. Mehr Licht hilft.',
		'no-text': 'Nährwerttabelle in den Rahmen halten',
		small: 'Schrift zu klein. Näher herangehen.',
		blurry: 'Unscharf. Kurz stillhalten.',
		good: 'Gut lesbar. Jetzt aufnehmen.',
	};

	let frameEl = $state<HTMLElement | null>(null);
	/** Taking several frames for one photo */
	let capturing = $state(false);
	let videoEl = $state<HTMLVideoElement | null>(null);
	let fallbackInputEl = $state<HTMLInputElement | null>(null);
	let dragActive = $state(false);
	/** An unreadable photo would show the browser's broken-image icon */
	let brokenImageUrl = $state<string | null>(null);

	let livePills = $derived(
		live.candidates.flatMap(({ foodId, confidence }) => {
			const food = FOOD_MAP[foodId];
			if (!food) return [];
			const { units } = estimateFoodUnits(
				food,
				settingsStore.unitMode,
				portionDefaultsStore.get(food.id)
			);
			return [{ food, confidence, estimate: `~${decimal(units)} ${settingsStore.unitMode}` }];
		})
	);

	function markCameraReady() {
		if (camera.stream && videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
			camera.ready = true;
		}
	}

	function startLiveScan() {
		if (!videoEl) return;
		live.start({
			video: videoEl,
			backend: settingsStore.backend,
			enabledPacks: [...settingsStore.enabledPacks],
			onBarcode: onLiveBarcode,
		});
	}

	/** Part of the camera image behind the frame on the screen. */
	function getArea(video: HTMLVideoElement) {
		const view = video.getBoundingClientRect();
		return areaBehind(
			{ width: video.videoWidth, height: video.videoHeight },
			view,
			frameEl?.getBoundingClientRect() ?? view
		);
	}

	async function capturePhoto() {
		if (!videoEl || capturing) return;
		// Live recognition and guidance pause meanwhile
		capturing = true;
		try {
			const shot = await captureSharpest(videoEl, getArea(videoEl));
			// A sheet was opened or the camera was closed in the meantime
			if (!shot || dimmed || !camera.ready) return;
			// The first press waits for a legible label, a second one takes what there is
			if (!guide.armed && (await isPoorLabel(shot))) {
				if (dimmed) return;
				if (!labelWanted) onLabelWanted(true);
				guide.armed = true;
				guide.hint = shot.hint;
				return;
			}
			onAnalyzeFile(shot.file, shot.secondFile);
		} finally {
			capturing = false;
		}
	}

	function triggerFallbackUpload() {
		fallbackInputEl?.click();
	}

	function handleFallbackChange(event: Event & { currentTarget: HTMLInputElement }) {
		const input = event.currentTarget;
		const file = input.files?.[0];
		input.value = '';
		if (file) onAnalyzeFile(file);
	}

	function handleDragOver(event: DragEvent) {
		event.preventDefault();
		dragActive = true;
	}

	function handleDragLeave(event: DragEvent) {
		if (event.currentTarget === event.target) dragActive = false;
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		dragActive = false;
		const file = event.dataTransfer?.files[0];
		if (file?.type.startsWith('image/')) onAnalyzeFile(file);
	}

	$effect(() => {
		untrack(() => void camera.start());
		return () => {
			camera.stop();
			live.reset();
			guide.reset();
		};
	});

	$effect(() => {
		if (!videoEl) return;
		videoEl.srcObject = camera.stream;
		if (!camera.stream) return;
		videoEl.play().catch(() => {
			// iOS may refuse until the next frame; the element also has autoplay
		});
	});

	// Live recognition pauses while a sheet covers the camera
	$effect(() => {
		if (!camera.ready || dimmed || labelWanted || capturing) return;
		startLiveScan();
		return () => live.stop();
	});

	$effect(() => {
		const video = videoEl;
		if (!video || !camera.ready || dimmed || !labelWanted || capturing) return;
		guide.start({ video, getArea: () => getArea(video), onReady: () => void capturePhoto() });
		return () => guide.pause();
	});

	$effect(() => {
		if (!labelWanted) return;
		return () => guide.reset();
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
			class={['camera-media', !camera.ready && 'is-invisible']}
			playsinline
			muted
			autoplay
			onloadedmetadata={markCameraReady}
			onloadeddata={markCameraReady}
			oncanplay={markCameraReady}
		></video>

		{#if frozenImageUrl && frozenImageUrl !== brokenImageUrl}
			<img
				class="camera-media frozen-layer"
				src={frozenImageUrl}
				alt=""
				aria-hidden="true"
				onerror={() => (brokenImageUrl = frozenImageUrl)}
			/>
		{:else if !camera.ready}
			<div class="studio-backdrop" aria-hidden="true"></div>
		{/if}

		{#if !dimmed}
			<div class={['focus-stage', labelWanted && 'is-label']}>
				{#if camera.problem}
					<CameraProblemNotice
						problem={camera.problem}
						onRetry={() => void camera.start()}
						onUpload={triggerFallbackUpload}
					/>
				{:else}
					<div bind:this={frameEl} class="focus-frame" aria-hidden="true">
						<span class="corner corner-tl"></span>
						<span class="corner corner-tr"></span>
						<span class="corner corner-bl"></span>
						<span class="corner corner-br"></span>
					</div>
				{/if}
			</div>

			{#if !camera.problem && !hideSuggestions}
				<div class="live-anchor">
					{#if labelWanted}
						<p class="live-hint" role="status">
							{t(capturing ? 'Kurz stillhalten…' : LABEL_HINTS[guide.hint ?? 'no-text'])}
							{#if guide.armed && !capturing}
								<small>{t('Das Foto folgt, sobald es lesbar ist.')}</small>
							{/if}
						</p>
						<button type="button" class="live-pill" onclick={() => onLabelWanted(false)}>
							{t('Abbrechen')}
						</button>
					{:else if livePills.length > 0}
						{#each livePills as { food, confidence, estimate } (food.id)}
							<button
								type="button"
								class="live-pill"
								onclick={() => onPickFood(food, 'vision', confidence)}
							>
								<span class="live-pill-icon" aria-hidden="true">
									<FoodIcon category={food.category} size={17} />
								</span>
								<span class="live-pill-label">
									{t(food.nameDe)}&nbsp;·&nbsp;<span class="tabular">{estimate}</span>
								</span>
							</button>
						{/each}
					{:else if live.status}
						<span class="live-status" role="status">{progressText(live.status)}</span>
					{:else if live.noFood}
						<span class="live-hint" role="status">{t('Essen in den Rahmen halten')}</span>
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

	<TopOverlay onUploadFile={(file) => onAnalyzeFile(file)} {onOpenPreferences} hidden={dimmed} />

	<BottomDock
		cameraReady={camera.ready}
		labelMode={labelWanted}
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
		padding: max(68px, env(safe-area-inset-top)) 20px
			calc(56px + 4.5rem + env(safe-area-inset-bottom, 0px));
		pointer-events: none;
	}

	.focus-frame {
		position: relative;
		width: min(72vw, 72dvh);
		height: min(72vw, 72dvh);
		max-width: 440px;
		max-height: 440px;
	}

	.is-label {
		/* Room for the hint and the button below it */
		padding-bottom: calc(150px + 7rem + env(safe-area-inset-bottom, 0px));
	}

	.is-label .focus-frame {
		width: min(88vw, 520px);
		height: 100%;
		max-width: none;
		max-height: 470px;
		border-radius: 20px;
		box-shadow: 0 0 0 100vmax rgba(var(--camera-scrim), 0.45);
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

	.live-anchor {
		position: fixed;
		left: 20px;
		right: 20px;
		/* Above the dock, whose labels grow with the text size */
		bottom: calc(88px + 1.1rem + env(safe-area-inset-bottom, 0px));
		z-index: 32;
		max-width: 380px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		pointer-events: none;
	}

	.live-pill {
		pointer-events: auto;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		max-width: 100%;
		min-height: 44px;
		padding: 8px 16px 8px 12px;
		border-radius: 22px;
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
		background: rgba(18, 19, 20, 0.82);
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
		overflow-wrap: anywhere;
		text-align: left;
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
		font-size: 0.84rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.live-hint {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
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

	.live-hint small {
		font-size: 0.8rem;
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
		.live-pill {
			transition: none;
		}
	}
</style>
