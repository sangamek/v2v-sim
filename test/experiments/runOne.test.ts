import { describe, expect, it } from 'vitest';
import { createWorld, events, step, tick, type SimEvent } from '../../src/core/index.js';
import { runsCsv } from '../../src/experiments/csv.js';
import { COLUMNS, runOne } from '../../src/experiments/runOne.js';
import { RUNS, type RunSpec } from '../../src/experiments/sweep.js';

const spec: RunSpec = {
  sweep: 'S1', id: 'T-x', runId: 'S1-conn50-s1001', seed: 1001, connectedPct: 50, lossPct: 0,
  latencyMs: 100, densityPerMin: 30, sensorRangeM: 25,
};
const WARM = 20, SIM = 40;

/** Independent hand count: step a second world and count events / delays at the warm-up boundary. */
function handCount() {
  const w = createWorld({ connectedPct: 50, lossPct: 0, latencyMs: 100, densityPerMin: 30, sensorRangeM: 25 }, 1001);
  const warmTicks = WARM * 20, all: SimEvent[] = [];
  let delaysAtWarm = 0;
  for (let i = 0; i < (WARM + SIM) * 20; i++) {
    if (i === warmTicks) delaysAtWarm = w.delays.length;
    step(w); all.push(...events(w, tick(w) - 1));
  }
  const after = all.filter(e => e.tick >= warmTicks);
  const delays = w.delays.slice(delaysAtWarm);
  return {
    exits: after.filter(e => e.type === 'exit').length, spawns: after.filter(e => e.type === 'spawn').length,
    collisions: after.filter(e => e.type === 'collision').length, delaysAtWarm,
    meanDelay: delays.reduce((s, d) => s + d, 0) / delays.length,
  };
}
describe('runOne', () => {
  it('subtracts the warm-up counters and derives mean_delay_s from the exits after warm-up', () => {
    const hand = handCount(), row = runOne(spec, WARM, SIM);
    expect(hand.delaysAtWarm).toBeGreaterThan(0); // exits happen during warm-up, so subtraction matters
    expect(row.exited).toBe(hand.exits);
    expect(row.spawned).toBe(hand.spawns);
    expect(row.collisions).toBe(hand.collisions);
    expect(row.mean_delay_s).toBeCloseTo(hand.meanDelay, 9);
    expect(row.sim_s).toBe(SIM);
    expect(row.throughput_vpm).toBeCloseTo(hand.exits / (SIM / 60), 9);
  });
  it('splits collisions into the three kinds that sum to the total', () => {
    const row = runOne({ ...spec, connectedPct: 0, sensorRangeM: 10 }, 5, 120);
    expect(Number(row.coll_cc) + Number(row.coll_cu) + Number(row.coll_uu)).toBe(row.collisions);
  });
  it('gives an identical row for the same seed and config, and different rows for different seeds', () => {
    expect(runOne(spec, 5, 20)).toEqual(runOne(spec, 5, 20));
    expect(runOne(spec, 5, 20).spawned === runOne({ ...spec, seed: 1002 }, 5, 20).spawned
      && runOne(spec, 5, 20).near_misses === runOne({ ...spec, seed: 1002 }, 5, 20).near_misses
      && runOne(spec, 5, 20).msgs_sent === runOne({ ...spec, seed: 1002 }, 5, 20).msgs_sent).toBe(false);
  });
  it('writes the section 9 header in the exact column order', () => {
    expect(runsCsv([runOne(RUNS[0]!, 2, 3)]).split('\n')[0]).toBe(
      'sweep,run_id,seed,connected_pct,loss_pct,latency_ms,density_vpm,sensor_m,sim_s,spawned,exited,collisions,coll_cc,coll_cu,coll_uu,near_misses,throughput_vpm,mean_delay_s,msgs_sent,msgs_delivered,msgs_lost');
    expect(COLUMNS).toHaveLength(21);
  });
  it('leaves mean_delay_s empty when no car exits in the window', () => {
    const row = runOne(spec, 0, 1);
    expect(row.exited).toBe(0);
    expect(row.mean_delay_s).toBeNull();
    expect(runsCsv([row]).split('\n')[1]!.split(',')[17]).toBe('');
  });
});
