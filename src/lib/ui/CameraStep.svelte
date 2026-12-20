<script lang="ts">
	import { untrack } from 'svelte';
	import AlertTriangle from 'lucide-svelte/icons/triangle-alert';
	import Camera from 'lucide-svelte/icons/camera';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Coffee from 'lucide-svelte/icons/coffee';
	import ImagePlus from 'lucide-svelte/icons/image-plus';
	import LayoutGrid from 'lucide-svelte/icons/layout-grid';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import X from 'lucide-svelte/icons/x';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { getFoodEmoji } from '#lib/core/catalog/meta.ts';
	import {
		resetLiveVisionCanvas,
		runLiveVisionFrame,
		type LiveVisionOptions,
	} from '#lib/core/ml/vision.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type {
		AnalysisMode,
		FoodItem,
		FoodPackId,
		VisionCandidate,
	} from '#lib/types/index.ts';
	import type { BrowseTab } from './BrowseSheet.svelte';

	interface Props {
		onOpenBrowse: (tab: BrowseTab) => void;
		onAnalyzeFile: (file: File) => void;
		onPickFood: (food: FoodItem, source?: 'vision' | 'manual', confidence?: number) => void;
	}

	const MODE_OPTIONS: { id: AnalysisMode; label: string }[] = [
		{ id: 'auto', label: 'Automatisch' },
		{ id: 'label', label: 'Etikett / Tabelle' },
		{ id: 'food', label: 'Loses Essen' },
	];

	const PACK_CHIPS: { id: FoodPackId; label: string }[] = [
		{ id: 'de-auswaerts', label: 'Zu Gast / Auswärts' },
		{ id: 'east-europe', label: 'Osteuropa' },
	];

	const QUICK_PICK_IDS = ['apfel', 'mandarine', 'praline', 'broetchen'] as const;

	let { onOpenBrowse, onAnalyzeFile, onPickFood }: Props = $props();

	let fileInputEl = $state<HTMLInputElement | null>(null);
	let videoEl = $state<HTMLVideoElement | null>(null);

	let cameraOpen = $state(false);
	let cameraStarting = $state(false);
	let cameraReady = $state(false);
	let cameraError = $state<string | null>(null);
	let cameraDenied = $state(false);
	let liveEnabled = $state(true);
	let liveCandidates = $state<VisionCandidate[]>([]);
	let liveMs = $state<number | null>(null);
	let liveStatus = $state<string | null>(null);

	let dragActive = $state(false);
	let quickPicksOpen = $state(false);

	let cameraEpoch = 0;
	let liveLoopEpoch = 0;
	let activeStream = $state.raw<MediaStream | null>(null);
	let liveTimer: ReturnType<typeof setTimeout> | null = null;
	let liveInFlight = false;

	let quickPickFoods = $derived(
		QUICK_PICK_IDS.map((id) => FOOD_MAP[id]).filter((f): f is FoodItem => Boolean(f))
	);

	function stopLiveLoop() {
		liveLoopEpoch += 1;
		if (liveTimer) {
			clearTimeout(liveTimer);
			liveTimer = null;
		}
		liveInFlight = false;
	}

	function stopStreamOnly() {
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
		liveMs = null;
		liveStatus = null;
	}

	function closeCamera() {
		cameraEpoch += 1;
		stopStreamOnly();
		cameraOpen = false;
		cameraStarting = false;
	}

	function markCameraReady() {
		const el = videoEl;
		if (el && el.videoWidth > 0) {
			cameraReady = true;
		}
	}

	async function openCamera() {
		if (cameraDenied) {
			cameraError = 'Kamerazugriff wurde blockiert. Bitte erlaube ihn in den Browser-Einstellungen oder wähle ein Foto.';
			return;
		}
		if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
			fileInputEl?.click();
			return;
		}

		const epoch = ++cameraEpoch;
		cameraOpen = true;
		cameraStarting = true;
		cameraReady = false;
		cameraError = null;
		liveCandidates = [];
		liveMs = null;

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
			cameraStarting = false;
		} catch (err) {
			if (epoch !== cameraEpoch) return;
			cameraStarting = false;
			cameraOpen = false;
			const name = err instanceof Error ? err.name : '';
			if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
				cameraDenied = true;
				cameraError = 'Kamerazugriff wurde abgelehnt. Bitte wähle stattdessen ein Foto aus der Mediathek.';
			} else {
				cameraError = 'Kamera nicht verfügbar. Bitte wähle ein Foto aus der Mediathek.';
			}
		}
	}

	$effect(() => {
		const el = videoEl;
		if (!cameraOpen || !activeStream || !el) return;
		if (el.srcObject !== activeStream) {
			el.srcObject = activeStream;
		}
		if (el.readyState >= 2 && el.videoWidth > 0) {
			cameraReady = true;
		}
		const playPromise = el.play();
		if (playPromise && typeof playPromise.catch === 'function') {
			playPromise.catch(() => {
				// Autoplay may wait briefly for frame readiness on iOS Safari
			});
		}
	});

	function scheduleNextLiveFrame(delayMs: number, options: LiveVisionOptions, loopEpoch: number) {
		if (loopEpoch !== liveLoopEpoch || !liveEnabled || !cameraOpen || !cameraReady) return;
		if (liveTimer) clearTimeout(liveTimer);
		liveTimer = setTimeout(() => {
			void runLiveTick(options);
		}, delayMs);
	}

	async function runLiveTick(options: LiveVisionOptions) {
		if (!liveEnabled || !cameraOpen || !cameraReady) return;
		const loopEpoch = liveLoopEpoch;
		if (typeof document !== 'undefined' && document.hidden) {
			scheduleNextLiveFrame(900, options, loopEpoch);
			return;
		}
		const el = videoEl;
		if (!el || liveInFlight) {
			scheduleNextLiveFrame(500, options, loopEpoch);
			return;
		}

		const epoch = cameraEpoch;
		liveInFlight = true;
		try {
			const res = await runLiveVisionFrame(el, options, (progress) => {
				if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || !liveEnabled) return;
				if (progress.message) {
					liveStatus = progress.message;
				}
			});
			if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || !liveEnabled) return;
			if (res) {
				liveCandidates = res.candidates.slice(0, 3);
				liveMs = Math.round(res.inferenceMs);
				liveStatus = null;
				const adaptiveDelay = Math.min(1800, Math.max(450, Math.round(res.inferenceMs * 1.15)));
				scheduleNextLiveFrame(adaptiveDelay, options, loopEpoch);
			} else {
				scheduleNextLiveFrame(350, options, loopEpoch);
			}
		} catch (err) {
			if (loopEpoch !== liveLoopEpoch || epoch !== cameraEpoch || !liveEnabled) return;
			liveStatus = err instanceof Error ? err.message : 'Live-Erkennung pausiert.';
			scheduleNextLiveFrame(1600, options, loopEpoch);
		} finally {
			if (loopEpoch === liveLoopEpoch) {
				liveInFlight = false;
			}
		}
	}

	$effect(() => {
		const open = cameraOpen;
		const ready = cameraReady;
		const enabled = liveEnabled;
		const variant = settingsStore.visionVariant;
		const backend = settingsStore.backend;
		const enabledPacks = [...settingsStore.enabledPacks];

		if (!open || !ready || !enabled) {
			stopLiveLoop();
			if (!enabled) {
				liveCandidates = [];
				liveMs = null;
				liveStatus = null;
			}
			return;
		}

		liveCandidates = [];
		liveMs = null;
		liveStatus = 'Modell wird gestartet…';
		const options: LiveVisionOptions = { variant, backend, enabledPacks };
		untrack(() => {
			void runLiveTick(options);
		});

		return () => {
			stopLiveLoop();
		};
	});

	function toggleLiveRecognition() {
		liveEnabled = !liveEnabled;
		if (!liveEnabled) {
			stopLiveLoop();
			liveCandidates = [];
			liveMs = null;
			liveStatus = null;
		}
	}

	function pickLiveCandidate(candidate: VisionCandidate) {
		const food = FOOD_MAP[candidate.foodId];
		if (!food) return;
		closeCamera();
		onPickFood(food, 'vision', candidate.confidence);
	}

	function capturePhoto() {
		const el = videoEl;
		if (!el || el.videoWidth <= 0 || el.videoHeight <= 0) return;

		stopLiveLoop();

		const canvas = document.createElement('canvas');
		canvas.width = el.videoWidth;
		canvas.height = el.videoHeight;
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			canvas.width = 0;
			canvas.height = 0;
			return;
		}
		ctx.drawImage(el, 0, 0, canvas.width, canvas.height);

		canvas.toBlob(
			(blob) => {
				canvas.width = 0;
				canvas.height = 0;
				if (!blob) return;
				const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
				const file = new File([blob], `kamera-${stamp}.jpg`, { type: 'image/jpeg' });
				closeCamera();
				onAnalyzeFile(file);
			},
			'image/jpeg',
			0.9
		);
	}

	function handleFileSelection(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		if (cameraOpen) closeCamera();
		onAnalyzeFile(file);
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		dragActive = false;
		const file = event.dataTransfer?.files?.[0];
		if (file && file.type.startsWith('image/')) {
			if (cameraOpen) closeCamera();
			onAnalyzeFile(file);
		}
	}

	$effect(() => {
		return () => {
			cameraEpoch += 1;
			stopStreamOnly();
		};
	});
</script>

<section class="capture-step" aria-label="Schritt 1: Foto aufnehmen">
	{#if sessionStore.crashMarker}
		<div class="banner banner-warning" role="alert">
			<AlertTriangle size={18} class="banner-icon" />
			<div class="banner-content">
				<span>Letzte Analyse wurde unerwartet beendet. Tipp: Im Labor auf INT8 wechseln.</span>
				<button type="button" class="banner-dismiss" onclick={() => sessionStore.dismissCrashMarker()}>
					OK
				</button>
			</div>
		</div>
	{/if}

	<div class="hero-copy">
		<h1>Wie viele BE sind das?</h1>
		<p>Foto vom Essen, Etikett oder Barcode — die Berechnung bleibt lokal.</p>
	</div>

	{#if cameraOpen}
		<div class="card camera-card">
			<div class="webcam-stage">
				<video
					bind:this={videoEl}
					class="webcam-video"
					playsinline
					muted
					autoplay
					onloadedmetadata={markCameraReady}
					onloadeddata={markCameraReady}
				></video>
				<div class="focus-frame" aria-hidden="true"></div>
				<button type="button" class="cam-close" aria-label="Kamera schließen" onclick={closeCamera}>
					<X size={18} />
				</button>

				{#if liveEnabled && (liveCandidates.length > 0 || liveStatus)}
					<div class="live-overlay">
						{#if liveCandidates.length > 0}
							<div class="live-pills">
								{#each liveCandidates as cand (cand.foodId)}
									<button
										type="button"
										class="live-pill"
										onclick={() => pickLiveCandidate(cand)}
									>
										<span>{getFoodEmoji(cand.foodId, cand.category)}</span>
										<span class="live-pill-name">{cand.nameDe}</span>
										<span class="live-pill-pct tabular">{Math.round(cand.confidence * 100)} %</span>
									</button>
								{/each}
							</div>
							{#if liveMs !== null}
								<span class="live-ms tabular">{liveMs} ms</span>
							{/if}
						{:else if liveStatus}
							<span class="live-status">{liveStatus}</span>
						{/if}
					</div>
				{/if}
			</div>

			<div class="camera-controls">
				<button
					type="button"
					class="btn btn-primary capture-trigger"
					disabled={!cameraReady || cameraStarting}
					onclick={capturePhoto}
				>
					<Camera size={19} />
					<span>Auslösen &amp; prüfen</span>
				</button>
				<button
					type="button"
					class="btn btn-secondary live-toggle"
					aria-pressed={liveEnabled}
					onclick={toggleLiveRecognition}
				>
					<Sparkles size={16} />
					<span>Live-Erkennung {liveEnabled ? 'an' : 'aus'}</span>
				</button>
			</div>
		</div>
	{:else}
		<div
			class={['card capture-dropzone', dragActive && 'drag-active']}
			role="region"
			aria-label="Foto-Upload"
			ondragover={(e) => {
				e.preventDefault();
				dragActive = true;
			}}
			ondragleave={() => (dragActive = false)}
			ondrop={handleDrop}
		>
			<div class="primary-actions">
				<button type="button" class="btn btn-primary full-btn" onclick={openCamera}>
					<Camera size={20} />
					<span>Essen fotografieren</span>
				</button>
				<button
					type="button"
					class="btn btn-secondary full-btn"
					onclick={() => fileInputEl?.click()}
				>
					<ImagePlus size={19} />
					<span>Foto aus Mediathek</span>
				</button>
			</div>

			{#if cameraError}
				<p class="camera-error" role="status">{cameraError}</p>
			{/if}

			<p class="drop-hint">Oder ein Bild hier ablegen.</p>
		</div>
	{/if}

	<input
		bind:this={fileInputEl}
		class="sr-only"
		type="file"
		accept="image/*"
		aria-label="Foto aus Mediathek wählen"
		onchange={handleFileSelection}
	/>

	<!-- Ruhige 2-Button-Schnellleiste -->
	<div class="quick-bar">
		<button type="button" class="btn btn-secondary quick-bar-btn" onclick={() => onOpenBrowse('getraenke')}>
			<Coffee size={18} />
			<span>Getränk</span>
		</button>
		<button type="button" class="btn btn-secondary quick-bar-btn" onclick={() => onOpenBrowse('all')}>
			<LayoutGrid size={18} />
			<span>Kategorien &amp; BLS 4.0</span>
		</button>
	</div>

	<!-- Kompakter Modus-Umschalter + Paket-Chips -->
	<div class="options-block">
		<div class="segmented mode-segmented" role="radiogroup" aria-label="Analyse-Modus">
			{#each MODE_OPTIONS as option (option.id)}
				<button
					type="button"
					role="radio"
					class="segmented-item mode-item"
					aria-checked={settingsStore.analysisMode === option.id}
					onclick={() => settingsStore.setAnalysisMode(option.id)}
				>
					{option.label}
				</button>
			{/each}
		</div>

		<div class="pack-chips" role="group" aria-label="Katalog-Pakete">
			{#each PACK_CHIPS as chip (chip.id)}
				<button
					type="button"
					class="pack-chip"
					aria-pressed={settingsStore.enabledPacks.includes(chip.id)}
					onclick={() => settingsStore.togglePack(chip.id)}
				>
					<span class="chip-dot" aria-hidden="true"></span>
					<span>{chip.label}</span>
				</button>
			{/each}
		</div>
	</div>

	<!-- Aufklappbares "Oder ohne Foto testen" -->
	<div class="quick-picks-section">
		<button
			type="button"
			class="quick-picks-toggle"
			aria-expanded={quickPicksOpen}
			onclick={() => (quickPicksOpen = !quickPicksOpen)}
		>
			<span>Oder ohne Foto testen</span>
			<ChevronDown size={16} class={quickPicksOpen ? 'chevron open' : 'chevron'} />
		</button>

		{#if quickPicksOpen}
			<div class="quick-picks-grid">
				{#each quickPickFoods as food (food.id)}
					<button
						type="button"
						class="quick-pick-card"
						onclick={() => onPickFood(food, 'manual')}
					>
						<span class="qp-emoji" aria-hidden="true">{getFoodEmoji(food.id, food.category)}</span>
						<span class="qp-name">{food.nameDe}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
</section>

<style>
	.capture-step {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	.banner-content {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex: 1;
	}

	.banner-dismiss {
		font-weight: 700;
		text-decoration: underline;
		flex-shrink: 0;
	}

	.hero-copy {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-top: 6px;
	}

	.hero-copy h1 {
		font-size: clamp(1.75rem, 6vw, 2.2rem);
		font-weight: 700;
		letter-spacing: -0.03em;
		line-height: 1.12;
		color: var(--ink);
	}

	.hero-copy p {
		font-size: 0.96rem;
		color: var(--muted);
		line-height: 1.45;
	}

	.capture-dropzone {
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		transition: border-color 140ms ease, background-color 140ms ease;
	}

	.capture-dropzone.drag-active {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.primary-actions {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.full-btn {
		width: 100%;
	}

	.camera-error {
		font-size: 0.86rem;
		color: var(--danger);
		text-align: center;
	}

	.drop-hint {
		font-size: 0.8rem;
		color: var(--muted);
		text-align: center;
	}

	/* Live Camera Viewfinder */
	.camera-card {
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.webcam-stage {
		position: relative;
		aspect-ratio: 4 / 3;
		background: #0e1012;
		overflow: hidden;
	}

	.webcam-video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.focus-frame {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 72%;
		aspect-ratio: 1 / 1;
		max-height: 72%;
		transform: translate(-50%, -50%);
		border: 1.5px solid rgba(255, 255, 255, 0.72);
		border-radius: 18px;
		box-shadow: 0 0 0 9999px rgba(10, 12, 14, 0.24);
		pointer-events: none;
	}

	.cam-close {
		position: absolute;
		top: 12px;
		right: 12px;
		width: 36px;
		height: 36px;
		border-radius: var(--radius-pill);
		background: rgba(20, 22, 24, 0.58);
		color: #ffffff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
	}

	.live-overlay {
		position: absolute;
		left: 10px;
		right: 10px;
		bottom: 10px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
	}

	.live-pills {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 6px;
	}

	.live-pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 11px;
		border-radius: var(--radius-pill);
		background: rgba(255, 255, 255, 0.94);
		color: var(--ink);
		font-size: 0.82rem;
		font-weight: 600;
		box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
	}

	.live-pill-pct {
		color: var(--accent);
		font-weight: 700;
	}

	.live-ms,
	.live-status {
		padding: 3px 9px;
		border-radius: var(--radius-pill);
		background: rgba(20, 22, 24, 0.62);
		color: #ffffff;
		font-size: 0.74rem;
		font-weight: 600;
	}

	.camera-controls {
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.capture-trigger {
		width: 100%;
	}

	.live-toggle {
		width: 100%;
		min-height: 44px;
		font-size: 0.88rem;
	}

	.live-toggle[aria-pressed='true'] {
		border-color: var(--accent-border);
		background: var(--accent-soft);
		color: var(--accent);
	}

	/* Quick 2-button bar */
	.quick-bar {
		display: grid;
		grid-template-columns: 1fr 1.3fr;
		gap: 10px;
	}

	.quick-bar-btn {
		padding: 0 12px;
		font-size: 0.9rem;
		white-space: nowrap;
	}

	/* Options */
	.options-block {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}

	.mode-segmented {
		width: 100%;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}

	.mode-item {
		min-height: 36px;
		padding: 0 8px;
		font-size: 0.82rem;
	}

	.pack-chips {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
	}

	.pack-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 12px;
		border-radius: var(--radius-pill);
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--muted);
		font-size: 0.8rem;
		font-weight: 600;
		transition: border-color 130ms ease, background-color 130ms ease, color 130ms ease;
	}

	.pack-chip[aria-pressed='true'] {
		border-color: var(--accent-border);
		background: var(--accent-soft);
		color: var(--accent);
	}

	.chip-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: currentColor;
		opacity: 0.45;
	}

	.pack-chip[aria-pressed='true'] .chip-dot {
		opacity: 1;
	}

	/* Quick picks disclosure */
	.quick-picks-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 2px;
	}

	.quick-picks-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 40px;
		color: var(--muted);
		font-size: 0.86rem;
		font-weight: 600;
	}

	.quick-picks-toggle:hover {
		color: var(--ink);
	}

	.quick-picks-toggle :global(.chevron) {
		transition: transform 150ms ease;
	}

	.quick-picks-toggle :global(.chevron.open) {
		transform: rotate(180deg);
	}

	.quick-picks-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	.quick-pick-card {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 50px;
		padding: 0 14px;
		border-radius: var(--radius-md);
		background: var(--surface);
		border: 1px solid var(--border);
		font-size: 0.9rem;
		font-weight: 600;
		text-align: left;
		transition: border-color 120ms ease, background-color 120ms ease;
	}

	.quick-pick-card:hover {
		border-color: var(--accent-border);
		background: var(--accent-soft);
	}

	.qp-emoji {
		font-size: 1.25rem;
		line-height: 1;
	}

	.qp-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
