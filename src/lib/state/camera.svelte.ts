export type CameraProblem = 'denied' | 'unavailable';

/** Owns the camera stream: start, retry, teardown. */
export class Camera {
	stream = $state.raw<MediaStream | null>(null);
	/** The video element shows frames */
	ready = $state(false);
	problem = $state<CameraProblem | null>(null);

	#attempt = 0;

	async start(): Promise<void> {
		this.stop();
		const attempt = this.#attempt;
		this.problem = null;
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				video: {
					facingMode: { ideal: 'environment' },
					width: { ideal: 1280 },
					height: { ideal: 960 },
				},
				audio: false,
			});
			if (attempt !== this.#attempt) {
				stopTracks(stream);
				return;
			}
			// iOS ends the track when another app takes the camera
			stream.getVideoTracks()[0]?.addEventListener('ended', () => {
				if (attempt === this.#attempt) this.#fail('unavailable');
			});
			this.stream = stream;
		} catch (err) {
			// Without HTTPS `mediaDevices` is missing, which also ends up here
			if (attempt !== this.#attempt) return;
			const denied = err instanceof Error && err.name === 'NotAllowedError';
			this.#fail(denied ? 'denied' : 'unavailable');
		}
	}

	stop(): void {
		this.#attempt += 1;
		if (this.stream) stopTracks(this.stream);
		this.stream = null;
		this.ready = false;
	}

	#fail(problem: CameraProblem): void {
		this.stop();
		this.problem = problem;
	}
}

function stopTracks(stream: MediaStream): void {
	for (const track of stream.getTracks()) track.stop();
}
