import { counters, createWorld, step } from '../core/index.js';
import { DT } from '../core/types.js';
import { SIM_S, WARMUP_S, type RunSpec } from './sweep.js';

export const COLUMNS = [
  'sweep', 'run_id', 'seed', 'connected_pct', 'loss_pct', 'latency_ms', 'density_vpm', 'sensor_m', 'sim_s',
  'spawned', 'exited', 'collisions', 'coll_cc', 'coll_cu', 'coll_uu', 'near_misses', 'throughput_vpm',
  'mean_delay_s', 'msgs_sent', 'msgs_delivered', 'msgs_lost',
] as const;
export type Column = typeof COLUMNS[number];
export type RunRow = Record<Column, string | number | null>;

const TICKS_PER_S = Math.round(1 / DT);

/**
 * Runs one seed for WARMUP_S + SIM_S seconds and reports the counted window (after warm-up) as a row.
 *
 * mean_delay_s: the core records one delay per exit and `counters().meanDelay` is their mean, so
 * exited * meanDelay is the running sum of delays, up to floating-point rounding (about 1e-14 relative; the
 * CSV rounds to 6 decimals, which hides it). Subtracting the sum at the 30 s mark from the sum at the end leaves
 * the sum over cars that exited after warm-up, and dividing by the exit difference gives their mean.
 * The runner does not read core internals such as `world.delays`.
 * (`warmupS` and `simS` default to the design values; tests shorten them.)
 * Cars that spawned during warm-up and exit later are counted, as the brief says "cars that exit after warm-up".
 */
export function runOne(spec: RunSpec, warmupS = WARMUP_S, simS = SIM_S): RunRow {
  const world = createWorld({
    connectedPct: spec.connectedPct, lossPct: spec.lossPct, latencyMs: spec.latencyMs,
    densityPerMin: spec.densityPerMin, sensorRangeM: spec.sensorRangeM,
  }, spec.seed);
  for (let i = 0; i < warmupS * TICKS_PER_S; i++) step(world);
  const a = counters(world);
  for (let i = 0; i < simS * TICKS_PER_S; i++) step(world);
  const b = counters(world);
  const exited = b.exited - a.exited;
  const delaySum = (b.meanDelay ?? 0) * b.exited - (a.meanDelay ?? 0) * a.exited;
  return {
    sweep: spec.sweep, run_id: spec.runId, seed: spec.seed, connected_pct: spec.connectedPct,
    loss_pct: spec.lossPct, latency_ms: spec.latencyMs, density_vpm: spec.densityPerMin,
    sensor_m: spec.sensorRangeM, sim_s: simS, spawned: b.spawned - a.spawned, exited,
    collisions: b.collisions.total - a.collisions.total,
    coll_cc: b.collisions.connectedConnected - a.collisions.connectedConnected,
    coll_cu: b.collisions.connectedUnconnected - a.collisions.connectedUnconnected,
    coll_uu: b.collisions.unconnectedUnconnected - a.collisions.unconnectedUnconnected,
    near_misses: b.nearMisses - a.nearMisses, throughput_vpm: exited / (simS / 60),
    mean_delay_s: exited > 0 ? delaySum / exited : null,
    msgs_sent: b.messagesSent - a.messagesSent, msgs_delivered: b.messagesDelivered - a.messagesDelivered,
    msgs_lost: b.messagesLost - a.messagesLost,
  };
}
