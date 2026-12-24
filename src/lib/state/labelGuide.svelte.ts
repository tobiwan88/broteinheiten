import { checkVideo } from '../core/ml/frameCapture.ts';
import { HintSmoother, type Box, type FrameHint } from '../core/ml/frameQuality.ts';

const INTERVAL_MS = 300;

export interface LabelGuideSource {
	video: HTMLVideoElement;
	/** Part of the camera image in which the table should be */
	getArea: () => Box;
	/** The image has become good while `armed` */
	onReady: () => void;
}

/** Helps to photograph a nutrition table: checks the camera image a few times per second. */
export class LabelGuide {
	hint = $state<FrameHint | null>(null);
	/** The user has already pressed the shutter; the photo is taken once the image is good */
	armed = $state(false);

	#timer: ReturnType<typeof setTimeout> | undefined;

	start(source: LabelGuideSource): void {
		this.pause();
		const smoother = new HintSmoother();
		const check = () => {
			const hint = document.hidden ? null : checkVideo(source.video, source.getArea());
			if (hint) this.hint = smoother.push(hint) ?? this.hint;
			if (hint === 'good' && this.hint === 'good' && this.armed) source.onReady();
			else this.#timer = setTimeout(check, INTERVAL_MS);
		};
		this.#timer = setTimeout(check, INTERVAL_MS);
	}

	pause(): void {
		clearTimeout(this.#timer);
	}

	reset(): void {
		this.pause();
		this.hint = null;
		this.armed = false;
	}
}
