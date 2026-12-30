import { describe, expect, it } from 'vitest';
import { HM_CONNECTED, HM_LOSS, POINTS, RUNS, RUN_INDEX, SEEDS } from '../../src/experiments/sweep.js';

const of = (sweep: string) => POINTS.filter(p => p.sweep === sweep);
describe('sweep definition (design section 9)', () => {
  it('has 63 points, 1260 runs and seeds 1001-1020', () => {
    expect(POINTS).toHaveLength(63);
    expect(RUNS).toHaveLength(1260);
    expect(SEEDS).toEqual(Array.from({ length: 20 }, (_, i) => 1001 + i));
    expect(Object.fromEntries(['P0', 'S1', 'S2', 'S3', 'S4', 'S5', 'HM'].map(s => [s, of(s).length])))
      .toEqual({ P0: 3, S1: 11, S2: 7, S3: 7, S4: 5, S5: 5, HM: 25 });
  });
  it('lists the exact values of each sweep, with section 9 defaults elsewhere', () => {
    expect(of('P0').map(p => p.densityPerMin)).toEqual([6, 12, 20]);
    expect(of('P0').every(p => p.connectedPct === 100 && p.lossPct === 0 && p.latencyMs === 0)).toBe(true);
    expect(of('S1').map(p => p.connectedPct)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(of('S2').map(p => p.lossPct)).toEqual([0, 5, 10, 20, 30, 40, 60]);
    expect(of('S3').map(p => p.latencyMs)).toEqual([0, 50, 100, 200, 300, 500, 1000]);
    expect(of('S4').map(p => p.densityPerMin)).toEqual([2, 6, 12, 20, 30]);
    expect(of('S5').map(p => p.sensorRangeM)).toEqual([10, 15, 25, 40, 60]);
    expect(of('HM').map(p => [p.connectedPct, p.lossPct])).toEqual(HM_CONNECTED.flatMap(c => HM_LOSS.map(l => [c, l])));
    expect(HM_CONNECTED).toEqual([0, 25, 50, 75, 100]);
    expect(HM_LOSS).toEqual([0, 10, 20, 40, 60]);
    const s2 = of('S2')[0]!;
    expect([s2.connectedPct, s2.latencyMs, s2.densityPerMin, s2.sensorRangeM]).toEqual([100, 100, 12, 25]);
  });
  it('runs S5 at 0% connected and keeps other sweeps at their defaults', () => {
    expect(of('S5').every(p => p.connectedPct === 0)).toBe(true);
    expect(of('S1').every(p => p.lossPct === 0 && p.latencyMs === 100 && p.densityPerMin === 12 && p.sensorRangeM === 25)).toBe(true);
  });
  it('gives every run a unique, stable id', () => {
    expect(new Set(RUNS.map(r => r.runId)).size).toBe(1260);
    expect(RUN_INDEX.size).toBe(1260);
    expect(RUNS.find(r => r.runId === 'S2-loss20-s1007')).toMatchObject({ sweep: 'S2', lossPct: 20, seed: 1007 });
  });
});
