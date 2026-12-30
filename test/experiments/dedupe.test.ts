import { describe, expect, it } from 'vitest';
import { expandRows } from '../../src/experiments/dedupe.js';
import type { RunRow } from '../../src/experiments/runOne.js';
import { RUNS, UNIQUE_RUNS, configKey } from '../../src/experiments/sweep.js';

const body = (spec: { runId: string; sweep: string }, n: number): RunRow =>
  ({ sweep: spec.sweep, run_id: spec.runId, spawned: n, collisions: n % 4 }) as RunRow;
describe('distinct simulations', () => {
  it('needs 1020 simulations for 1260 runs', () => {
    expect(UNIQUE_RUNS).toHaveLength(1020);
    expect(new Set(UNIQUE_RUNS.map(configKey)).size).toBe(1020);
    expect(new Set(RUNS.map(configKey)).size).toBe(1020);
  });
  it('stamps sweep and run_id onto duplicates, which share an identical body', () => {
    const rows = expandRows(UNIQUE_RUNS.map((u, i) => body(u, i)));
    expect(rows).toHaveLength(1260);
    expect(rows.map(r => r.run_id)).toEqual(RUNS.map(r => r.runId));
    const a = rows.find(r => r.run_id === 'S1-conn100-s1005')!, b = rows.find(r => r.run_id === 'S3-lat100-s1005')!;
    expect(a.sweep).toBe('S1');
    expect(b.sweep).toBe('S3');
    expect({ ...a, sweep: '', run_id: '' }).toEqual({ ...b, sweep: '', run_id: '' });
  });
  it('fails when a simulation is missing', () => {
    expect(() => expandRows(UNIQUE_RUNS.slice(1).map((u, i) => body(u, i)))).toThrow('missing simulation');
  });
});
