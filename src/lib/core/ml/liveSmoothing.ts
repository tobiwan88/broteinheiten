import type { VisionCandidate } from '../../types/index.ts';

const MAX_CANDIDATES = 3;

/** Two-frame smoothing: a single odd frame neither swaps nor clears the shown suggestions. */
export class CandidateSmoother {
  #shown: VisionCandidate[] = [];
  #pendingTopId: string | null = null;
  #missedFrames = 0;

  /** `frame` is empty when the camera shows no food. Returns the suggestions to show. */
  push(frame: readonly VisionCandidate[]): VisionCandidate[] {
    const topId = frame[0]?.foodId;
    if (topId === undefined) {
      this.#missedFrames += 1;
      this.#pendingTopId = null;
      if (this.#missedFrames >= 2) this.#shown = [];
      return this.#shown;
    }

    this.#missedFrames = 0;
    const shownTopId = this.#shown[0]?.foodId;
    if (shownTopId === undefined || topId === shownTopId || topId === this.#pendingTopId) {
      this.#shown = frame.slice(0, MAX_CANDIDATES);
      this.#pendingTopId = null;
    } else {
      this.#pendingTopId = topId;
    }
    return this.#shown;
  }

  /** Forgets half-seen frames, e.g. after the camera was paused. */
  resume(): void {
    this.#pendingTopId = null;
    this.#missedFrames = 0;
  }
}

const BARCODE_AWAY_MS = 4000;

/** Reports a barcode once, and again only after it was out of sight for a while. */
export class BarcodeGate {
  #code: string | null = null;
  #lastSeenAt = 0;

  accept(code: string, now: number): boolean {
    const isNew = code !== this.#code || now - this.#lastSeenAt >= BARCODE_AWAY_MS;
    this.#code = code;
    this.#lastSeenAt = now;
    return isNew;
  }

  /** Time with a paused camera does not count as out of sight. */
  resume(now: number): void {
    this.#lastSeenAt = now;
  }
}
