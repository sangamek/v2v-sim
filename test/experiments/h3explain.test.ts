import { describe, expect, it } from 'vitest';
import { h3Evidence, h3Paragraphs } from '../../src/experiments/h3explain.js';
import { buildHtml } from '../../src/experiments/html.js';
import { evaluateAll } from '../../src/experiments/hypotheses.js';
import { collectGaps, gapStats, measureStaleness, percentile } from '../../src/experiments/staleness.js';
import type { SimEvent } from '../../src/core/index.js';
import { failAfterTerminate } from '../../src/experiments/workerPool.js';
import { summaryRow, ci, allSummary } from './helpers.js';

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
    const s = gapStats([2, 2, 2, 10, 11, 20, 21, 30]); // 0.5 s = 10 ticks, 1.0 s = 20 ticks; exactly equal is not over
    expect(s).toMatchObject({ shareOver05s: 4 / 8, shareOver10s: 2 / 8 });
    expect(gapStats([10, 20])).toMatchObject({ shareOver05s: 0.5, shareOver10s: 0 });
    expect(gapStats([10])).toMatchObject({ shareOver05s: 0, shareOver10s: 0 });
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
    const summary = allSummary(), notes = h3Paragraphs(h3Evidence(summary, stale));
    const text = notes.join('\n');
    const page = buildHtml({ summary, hypotheses: evaluateAll([], summary), modelVersion: 'x', h3Notes: notes });
    expect(text).toContain('Measured (S2');
    expect(text).toContain(`${stale[1]!.p95GapS} s at 60%`);
    expect(text).toContain('consistent with');
    expect(text).toContain('25 m sensor');
    expect(text).toContain('During a gap longer than 0.5 s, the newest message held from that sender grew older than 0.5 s before the next one arrived');
    expect(text).toContain('plus the 0.1 s transit');
    expect(text).toContain("The core widens the sender's window once a message is older than 0.5 s and drops it once it is older than 1 s.");
    expect(text).toContain('consistent with, not proof of, loss adding little');
    expect(text).not.toContain('so there is little');
    expect(text).not.toContain('a message that old');
    expect(text).not.toContain('X s');
    expect(text).not.toContain('the age at which');
    expect(page).not.toContain('X s');
    expect(page).not.toContain('the age at which');
    expect(text).toContain('S1, 0% connected');
  });
  it('counts zero-collision levels from raw run totals, not the rounded rate', () => {
    const rows = [0, 10, 20].map(l => summaryRow({ sweep: 'S2', lossPct: l, collisionTotal: l === 10 ? 1 : 0 }, ci(l === 10 ? 0.001 : 0, 0)));
    const e = h3Evidence(rows, []);
    expect(e.s2[1]!.collisionsPer1000).toBe(0); // the rounded rate hides the collision
    expect(e.levelsWithoutCollision).toBe(2);
    expect(h3Paragraphs(e)[0]).toContain('2 of 3 loss levels had no collision in any seed');
  });
  it('is empty without S2 data', () => expect(h3Paragraphs(h3Evidence([], []))).toEqual([]));
});

describe('failAfterTerminate', () => {
  it('terminates every worker and waits for all to settle before rejecting', async () => {
    const order: string[] = [];
    let release!: () => void;
    const slow = { terminate: () => new Promise<void>(res => { release = () => { order.push('slow settled'); res(); }; }) };
    const failing = { terminate: () => { order.push('failing called'); return Promise.reject(new Error('x')); } };
    const fast = { terminate: () => { order.push('fast called'); return Promise.resolve(0); } };
    const err = new Error('boom'), rejected: unknown[] = [];
    const done = failAfterTerminate([slow, failing, fast], err, e => { order.push('reject'); rejected.push(e); });
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(['failing called', 'fast called']);
    expect(rejected).toEqual([]); // the slow worker has not settled yet
    release(); await done;
    expect(order).toEqual(['failing called', 'fast called', 'slow settled', 'reject']);
    expect(rejected).toEqual([err]);
  });
});
