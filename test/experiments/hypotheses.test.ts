import { describe, expect, it } from 'vitest';
import { h1, h2, h3, h4, h5 } from '../../src/experiments/hypotheses.js';
import type { RunRow } from '../../src/experiments/runOne.js';
import { ci, summaryRow } from './helpers.js';

const run = (id: string, collisions: number): RunRow => ({ run_id: id, collisions }) as RunRow;
// y ranks (as means) whose Spearman rho against x = 1..5 is exactly -0.8 (sum d^2 = 36), -0.7 (34) and -0.9.
const S1_X = [0, 25, 50, 75, 100];
const s1 = (means: number[], half = 0.5) => S1_X.map((c, i) => summaryRow({ sweep: 'S1', connectedPct: c }, ci(means[i]!, half)));
const S2_X = [0, 10, 20, 40, 60];
const s2 = (means: number[], half = 0.5) => S2_X.map((l, i) => summaryRow({ sweep: 'S2', lossPct: l }, ci(means[i]!, half)));

describe('H1', () => {
  it('is supported when every P0 run has 0 collisions', () => expect(h1([run('a', 0), run('b', 0)]).verdict).toBe('supported'));
  it('is refuted by a single P0 collision, and by no data', () => {
    const r = h1([run('a', 0), run('b', 1)]);
    expect(r.verdict).toBe('refuted');
    expect(r.numbers).toMatchObject({ runsWithCollisions: 1, totalCollisions: 1 });
    expect(h1([]).verdict).toBe('refuted');
  });
});
describe('H2', () => {
  it('is supported at rho exactly -0.8 with disjoint CIs (boundary is inclusive)', () => {
    const r = h2(s1([4, 5, 2, 3, 1]));
    expect(r.numbers.rho).toBe(-0.8);
    expect(r.verdict).toBe('supported');
  });
  it('is refuted at rho -0.7', () => {
    const r = h2(s1([3, 5, 4, 2, 1]));
    expect(r.numbers.rho).toBe(-0.7);
    expect(r.verdict).toBe('refuted');
  });
  it('is refuted when the 0% and 100% CIs touch, even with rho -1', () => {
    const rows = s1([5, 4, 3, 2, 1], 1); // 0%: [4,6], 100%: [0,2] -> gap, supported
    expect(h2(rows).verdict).toBe('supported');
    const touching = s1([3, 2.5, 2, 1.5, 1], 1); // 0%: [2,4], 100%: [0,2] touch at 2
    expect(h2(touching).numbers.rho).toBe(-1);
    expect(h2(touching).verdict).toBe('refuted');
  });
  it('is refuted with a recorded reason when rho is undefined', () => {
    const r = h2(s1([2, 2, 2, 2, 2]));
    expect(r.verdict).toBe('refuted');
    expect(r.numbers.rho).toBeNull();
    expect(r.reason).toContain('undefined');
  });
});
describe('H3', () => {
  it('is supported at rho exactly 0.8 with disjoint CIs', () => {
    const r = h3(s2([2, 1, 4, 3, 5]));
    expect(r.numbers.rho).toBe(0.8);
    expect(r.verdict).toBe('supported');
  });
  it('is refuted at rho 0.7', () => expect(h3(s2([3, 5, 4, 2, 1].reverse())).verdict).toBe('refuted'));
  it('is refuted when the 0% and 60% loss CIs touch', () => {
    const r = h3(s2([1, 1.5, 2, 2.5, 3], 1)); // 0%: [0,2], 60%: [2,4]
    expect(r.numbers.rho).toBe(1);
    expect(r.verdict).toBe('refuted');
  });
  it('is refuted when rho is undefined', () => expect(h3(s2([1, 1, 1, 1, 1])).verdict).toBe('refuted'));
});
describe('H4', () => {
  const s3 = (los: number[]) => [0, 50, 100, 200, 300].map((t, i) =>
    summaryRow({ sweep: 'S3', latencyMs: t }, { mean: 1, lo: los[i]!, hi: 2 }));
  it('is supported with the lowest latency whose CI lower bound is above 0', () => {
    const r = h4(s3([0, 0, 0, 0.1, 0.5]));
    expect(r.verdict).toBe('supported');
    expect(r.numbers.threshold_ms).toBe(200);
  });
  it('finds the lowest latency whatever the input order', () => {
    const rows = s3([0, 0, 0, 0.1, 0.5]);
    expect(h4([...rows].reverse()).numbers.threshold_ms).toBe(200);
    expect(h4([...rows].reverse()).numbers.table).toEqual(h4(rows).numbers.table);
  });
  it('is refuted with a null threshold when every lower bound is 0 (0 is not above 0)', () => {
    const r = h4(s3([0, 0, 0, 0, 0]));
    expect(r.verdict).toBe('refuted');
    expect(r.numbers.threshold_ms).toBeNull();
  });
});
describe('H5', () => {
  const pt = (c: number, coll: number, unconn: number) =>
    summaryRow({ sweep: 'S1', connectedPct: c, collisionTotal: coll, collUnconnectedTotal: unconn });
  it('is supported when the collision share exceeds the pair share', () => {
    const r = h5([pt(0, 99, 99), pt(50, 4, 4), pt(100, 9, 0)]);
    expect(r.verdict).toBe('supported');
    expect(r.numbers).toMatchObject({ totalCollisions: 4, collisionShare: 1, pairShare: 0.75 });
  });
  it('is refuted when the collision share is below the pair share', () => expect(h5([pt(50, 4, 1)]).verdict).toBe('refuted'));
  it('is refuted when the shares are equal (strictly above is required)', () => {
    const r = h5([pt(50, 4, 3)]);
    expect(r.numbers).toMatchObject({ collisionShare: 0.75, pairShare: 0.75 });
    expect(r.verdict).toBe('refuted');
  });
  it('weights the pair share by collisions (10 at 20% and 2 at 80% gives 0.86, not the unweighted 0.66)', () => {
    const r = h5([pt(20, 10, 10), pt(80, 2, 0)]);
    expect(r.numbers.pairShare).toBeCloseTo(0.86, 12);
    expect(r.numbers.collisionShare).toBeCloseTo(10 / 12, 12);
  });
  it('weights each point pair share by its collisions and pools across 20-80%', () => {
    const r = h5([pt(20, 10, 8), pt(80, 10, 5)]); // pair shares 0.96 and 0.36 -> pooled 0.66; collision share 0.65
    expect(r.numbers.pairShare).toBeCloseTo(0.66, 12);
    expect(r.numbers.collisionShare).toBeCloseTo(0.65, 12);
    expect(r.verdict).toBe('refuted');
  });
  it('is refuted with a recorded reason when there are no collisions at 20-80%', () => {
    const r = h5([pt(10, 5, 5), pt(50, 0, 0)]);
    expect(r.verdict).toBe('refuted');
    expect(r.reason).toContain('No collisions');
  });
});
