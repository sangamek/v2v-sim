import { describe, expect, it } from 'vitest';
import { h3Evidence, h3Paragraphs } from '../../src/experiments/h3explain.js';
import { collectGaps, gapStats, measureStaleness, percentile } from '../../src/experiments/staleness.js';
import type { SimEvent } from '../../src/core/index.js';
import { allSummary } from './helpers.js';

const del = (tick: number, sender = 1, receiver = 2): SimEvent => ({ type: 'msgDelivered', tick, sender, receiver, messageSeq: tick });
describe('delivery gaps', () => {
  it('measures the gap between successive deliveries of one pair and restarts the chain after a range loss', () => {
    const lost: SimEvent = { type: 'msgLost', tick: 11, sender: 1, receiver: 2, messageSeq: 0, reason: 'range' };
    const { gaps, pairs } = collectGaps([del(2), del(4), del(10), lost, del(40), del(42), del(5, 3, 4), del(9, 3, 4)]);
    expect(gaps).toEqual([2, 6, 2, 4]); // the 10 -> 40 jump after leaving range is not a gap
    expect(pairs).toBe(2);
  });
  it('does not restart the chain on a loss-reason drop', () => {
    const lost: SimEvent = { type: 'msgLost', tick: 6, sender: 1, receiver: 2, messageSeq: 0, reason: 'loss' };
    expect(collectGaps([del(2), lost, del(8)]).gaps).toEqual([6]);
  });
  it('computes nearest-rank percentiles and exceedance shares from the core thresholds', () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2);
    const s = gapStats([2, 2, 2, 11, 21]); // 0.5 s = 10 ticks, 1.0 s = 20 ticks
    expect(s).toMatchObject({ medianGapS: 0.1, maxGapS: 1.05, shareOver05s: 0.4, shareOver10s: 0.2 });
  });
  it('shows 0.1 s gaps at 0% loss and longer gaps at 60% loss, deterministically', () => {
    const a = measureStaleness(0, 1001, 10), b = measureStaleness(60, 1001, 10);
    expect(a).toEqual(measureStaleness(0, 1001, 10));
    expect([a.medianGapS, a.p95GapS, a.maxGapS]).toEqual([0.1, 0.1, 0.1]);
    expect(b.p95GapS).toBeGreaterThan(a.p95GapS);
    expect(b.reactionS).toBe(0.3);
  });
});
describe('H3 note', () => {
  it('states only measured figures and the other factors checked', () => {
    const stale = [0, 60].map(l => measureStaleness(l, 1001, 5));
    const text = h3Paragraphs(h3Evidence(allSummary(), stale)).join('\n');
    expect(text).toContain('Measured (S2');
    expect(text).toContain(`${stale[1]!.p95GapS} s at 60%`);
    expect(text).toContain('consistent with');
    expect(text).toContain('25 m sensor');
    expect(text).toContain('S1, 0% connected');
  });
  it('is empty without S2 data', () => expect(h3Paragraphs(h3Evidence([], []))).toEqual([]));
});
