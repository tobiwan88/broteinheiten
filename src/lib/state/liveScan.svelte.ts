import { runExclusiveLiveFrame } from '../core/ml/exclusive.ts';
import { BarcodeGate, CandidateSmoother } from '../core/ml/liveSmoothing.ts';
import { isLikelyFood, resetLiveVisionCanvas } from '../core/ml/vision.ts';
import type { ExecutionBackend, FoodPackId, VisionCandidate } from '../types/index.ts';

const HIDDEN_DELAY_MS = 900;
const NOT_READY_DELAY_MS = 450;
const SKIPPED_DELAY_MS = 350;
const ERROR_DELAY_MS = 1800;

export interface LiveScanSource {
	video: HTMLVideoElement;
	backend: ExecutionBackend;
	enabledPacks: FoodPackId[];
	onBarcode: (code: string, format: string) => void;
}

/** Recognizes food and barcodes in the live camera image, one frame at a time. */
export class LiveScan {
	candidates = $state.raw<VisionCandidate[]>([]);
	/** Progress of the first frame, which may have to download the model */
	status = $state<string | null>(null);
	noFood = $state(false);

	#smoother = new CandidateSmoother();
	#gate = new BarcodeGate();
	#hadFrame = false;
	#tick = 0;
	#busy = false;
	#run = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;

	start(source: LiveScanSource): void {
		this.stop();
		this.#smoother.resume();
		this.#gate.resume(Date.now());
		void this.#loop(this.#run, source);
	}

	stop(): void {
		this.#run += 1;
		clearTimeout(this.#timer);
	}

	/** Stops and forgets everything seen. */
	reset(): void {
		this.stop();
		this.#smoother = new CandidateSmoother();
		this.#gate = new BarcodeGate();
		this.candidates = [];
		this.status = null;
		this.noFood = false;
		resetLiveVisionCanvas();
	}

	async #loop(run: number, source: LiveScanSource): Promise<void> {
		let delay = NOT_READY_DELAY_MS;
		if (document.hidden) {
			delay = HIDDEN_DELAY_MS;
		} else if (!this.#busy) {
			this.#busy = true;
			try {
				delay = await this.#scanFrame(run, source);
			} catch {
				if (run === this.#run) this.status = null;
				delay = ERROR_DELAY_MS;
			} finally {
				this.#busy = false;
			}
		}
		if (run === this.#run) {
			this.#timer = setTimeout(() => void this.#loop(run, source), delay);
		}
	}

	/** Returns the delay until the next frame. */
	async #scanFrame(run: number, source: LiveScanSource): Promise<number> {
		const { video, backend, enabledPacks, onBarcode } = source;
		if (video.readyState < 2 || video.videoWidth <= 0) return NOT_READY_DELAY_MS;

		if (this.#tick++ % 2 === 0) {
			const hit = await findBarcode(video);
			if (run !== this.#run) return 0;
			if (hit && this.#gate.accept(hit.rawValue, Date.now())) {
				this.stop();
				onBarcode(hit.rawValue, hit.format);
				return 0;
			}
		}

		const frame = await runExclusiveLiveFrame(video, { backend, enabledPacks }, ({ message }) => {
			if (run === this.#run && !this.#hadFrame) this.status = message;
		});
		if (run !== this.#run) return 0;
		if (!frame) return SKIPPED_DELAY_MS;

		this.#hadFrame = true;
		this.status = null;
		this.candidates = this.#smoother.push(isLikelyFood(frame.candidates) ? frame.candidates : []);
		this.noFood = this.candidates.length === 0;
		return Math.min(1800, Math.max(450, Math.round(frame.inferenceMs * 1.15)));
	}
}

/** Barcode failures must never break live recognition. */
async function findBarcode(video: HTMLVideoElement) {
	try {
		const { detectBarcodeFromVideo } = await import('../core/ml/barcode.ts');
		return await detectBarcodeFromVideo(video);
	} catch {
		return null;
	}
}
