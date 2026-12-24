import { describe, expect, it } from 'vitest';
import type { VisionCandidate } from '../../types/index.ts';
import { BarcodeGate, CandidateSmoother } from '../ml/liveSmoothing.ts';

const frame = (...ids: string[]) => ids.map((foodId) => ({ foodId }) as VisionCandidate);
const ids = (shown: VisionCandidate[]) => shown.map(({ foodId }) => foodId);

describe('CandidateSmoother', () => {
  it('needs two frames to change or clear the suggestions', () => {
    const smoother = new CandidateSmoother();
    expect(ids(smoother.push(frame('a', 'b', 'c', 'd')))).toEqual(['a', 'b', 'c']);
    expect(ids(smoother.push(frame('x')))[0]).toBe('a');
    expect(ids(smoother.push(frame('x')))).toEqual(['x']);
    expect(ids(smoother.push([]))).toEqual(['x']);
    expect(smoother.push([])).toEqual([]);
  });

  it('forgets half-seen frames after a pause', () => {
    const smoother = new CandidateSmoother();
    smoother.push(frame('a'));
    smoother.push(frame('x'));
    smoother.resume();
    expect(ids(smoother.push(frame('x')))).toEqual(['a']);
  });
});

describe('BarcodeGate', () => {
  it('reports a barcode again only after it was out of sight', () => {
    const gate = new BarcodeGate();
    expect(gate.accept('1', 0)).toBe(true);
    expect(gate.accept('1', 3000)).toBe(false);
    expect(gate.accept('1', 6000)).toBe(false);
    expect(gate.accept('2', 6100)).toBe(true);
    expect(gate.accept('2', 10_100)).toBe(true);
  });

  it('does not count a paused camera as out of sight', () => {
    const gate = new BarcodeGate();
    gate.accept('1', 0);
    gate.resume(60_000);
    expect(gate.accept('1', 60_500)).toBe(false);
  });
});
