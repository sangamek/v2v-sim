import { describe, expect, it } from 'vitest';
import { createWorld, events, step, tick, type SimEvent } from '../../src/core/index.js';
import { runOne } from '../../src/experiments/runOne.js';
import { RUNS, type RunSpec } from '../../src/experiments/sweep.js';

function stream(spec: RunSpec, seconds: number): SimEvent[] {
  const w = createWorld({ connectedPct: spec.connectedPct, lossPct: spec.lossPct, latencyMs: spec.latencyMs,
    densityPerMin: spec.densityPerMin, sensorRangeM: spec.sensorRangeM }, spec.seed);
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 20; i++) { step(w); all.push(...events(w, tick(w) - 1)); }
  return all;
}
const count = (all: SimEvent[], type: string, from: number): number => all.filter(e => e.type === type && e.tick >= from).length;

describe('warm-up window', () => {
  it('counts only collisions after tick 600 on a run that collides during warm-up (S5-sens10-s1003)', () => {
    const spec = RUNS.find(r => r.runId === 'S5-sens10-s1003')!, all = stream(spec, 330);
    expect(count(all, 'collision', 0)).toBeGreaterThanOrEqual(3);
    expect(count(all, 'collision', 0)).toBeGreaterThan(count(all, 'collision', 600)); // subtraction matters
    const row = runOne(spec);
    expect(row.collisions).toBe(count(all, 'collision', 600));
    expect(Number(row.coll_cc) + Number(row.coll_cu) + Number(row.coll_uu)).toBe(row.collisions);
    expect(row.near_misses).toBe(count(all, 'nearMiss', 600));
  });
  it('counts messages from the first counted tick, matching the event stream, with traffic on the boundary tick', () => {
    const spec: RunSpec = { sweep: 'S1', id: 't', runId: 't', seed: 1001, connectedPct: 100, lossPct: 40,
      latencyMs: 100, densityPerMin: 30, sensorRangeM: 25 };
    const all = stream(spec, 60), from = 20 * 20; // 20 s warm-up, 40 s counted
    expect(all.some(e => e.type === 'msgSent' && e.tick === from - 1)).toBe(true); // a one-tick-short cut would add it
    expect(count(all, 'msgSent', 0)).toBeGreaterThan(count(all, 'msgSent', from));
    const row = runOne(spec, 20, 40);
    expect(row.msgs_sent).toBe(count(all, 'msgSent', from));
    expect(row.msgs_delivered).toBe(count(all, 'msgDelivered', from));
    expect(row.msgs_lost).toBe(count(all, 'msgLost', from));
  });
});
