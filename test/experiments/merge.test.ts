import { describe, expect, it } from 'vitest';
import { formatCell, runsCsv, sortRows } from '../../src/experiments/csv.js';
import type { RunRow } from '../../src/experiments/runOne.js';
import { summarise, summaryCsv } from '../../src/experiments/summary.js';
import { RUNS } from '../../src/experiments/sweep.js';

const fake = (i: number): RunRow => ({
  sweep: RUNS[i]!.sweep, run_id: RUNS[i]!.runId, seed: RUNS[i]!.seed, connected_pct: 100, loss_pct: 0,
  latency_ms: 100, density_vpm: 12, sensor_m: 25, sim_s: 300, spawned: 200 + i, exited: 190, collisions: i % 3,
  coll_cc: 0, coll_cu: i % 3, coll_uu: 0, near_misses: i % 5, throughput_vpm: 38, mean_delay_s: 1.5, msgs_sent: 1,
  msgs_delivered: 2, msgs_lost: 0,
});
describe('deterministic merge', () => {
  const ordered = Array.from({ length: 80 }, (_, i) => fake(i));
  it('sorts runs.csv by canonical key whatever order the workers finish in', () => {
    const shuffled = [...ordered].reverse().sort((a, b) => (Number(a.seed) * 7) % 13 - (Number(b.seed) * 7) % 13);
    expect(shuffled.map(r => r.run_id)).not.toEqual(ordered.map(r => r.run_id));
    expect(runsCsv(shuffled)).toBe(runsCsv(ordered));
    expect(sortRows(shuffled).map(r => r.run_id)).toEqual(ordered.map(r => r.run_id));
  });
  it('gives a summary independent of input order', () => {
    expect(summaryCsv(summarise([...ordered].reverse()))).toBe(summaryCsv(summarise(ordered)));
  });
  it('rejects an unknown run id and formats numbers stably', () => {
    expect(() => sortRows([{ ...fake(0), run_id: 'nope' }])).toThrow('unknown run_id');
    expect(formatCell(0.1 + 0.2)).toBe('0.3');
    expect(formatCell(null)).toBe('');
  });
});
