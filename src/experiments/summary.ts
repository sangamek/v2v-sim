import { toCsv, sortRows } from './csv.js';
import type { RunRow } from './runOne.js';
import { bootstrapCi, type Ci } from './stats.js';
import { POINTS, type Point, type Sweep } from './sweep.js';

export interface SummaryRow {
  sweep: Sweep; pointId: string; connectedPct: number; lossPct: number; latencyMs: number;
  densityPerMin: number; sensorRangeM: number; nRuns: number;
  collisions: Ci; nearMisses: Ci; throughput: Ci;
  /** Totals over the point's runs, used by H5. */
  collisionTotal: number; collUnconnectedTotal: number;
}
const num = (r: RunRow, c: 'collisions' | 'spawned' | 'near_misses' | 'throughput_vpm' | 'coll_cu' | 'coll_uu'): number =>
  Number(r[c]);
const per1000 = (events: number, spawned: number): number => (spawned > 0 ? (events / spawned) * 1000 : 0);

/** Bootstrap seed per (point index, metric) so every CI is reproducible and independent of the others. */
const bootSeed = (pointIndex: number, metric: number): number => 7919 * (pointIndex + 1) + metric;

export function summarisePoint(point: Point, pointIndex: number, rows: readonly RunRow[]): SummaryRow {
  const collRate = rows.map(r => per1000(num(r, 'collisions'), num(r, 'spawned')));
  const nearRate = rows.map(r => per1000(num(r, 'near_misses'), num(r, 'spawned')));
  return {
    sweep: point.sweep, pointId: point.id, connectedPct: point.connectedPct, lossPct: point.lossPct,
    latencyMs: point.latencyMs, densityPerMin: point.densityPerMin, sensorRangeM: point.sensorRangeM,
    nRuns: rows.length, collisions: bootstrapCi(collRate, bootSeed(pointIndex, 1)),
    nearMisses: bootstrapCi(nearRate, bootSeed(pointIndex, 2)),
    throughput: bootstrapCi(rows.map(r => num(r, 'throughput_vpm')), bootSeed(pointIndex, 3)),
    collisionTotal: rows.reduce((s, r) => s + num(r, 'collisions'), 0),
    collUnconnectedTotal: rows.reduce((s, r) => s + num(r, 'coll_cu') + num(r, 'coll_uu'), 0),
  };
}
export function summarise(rows: readonly RunRow[]): SummaryRow[] {
  const sorted = sortRows(rows), byPoint = new Map<string, RunRow[]>();
  for (const r of sorted) {
    const id = String(r.run_id).replace(/-s\d+$/, '');
    byPoint.set(id, [...(byPoint.get(id) ?? []), r]);
  }
  return POINTS.flatMap((p, i) => (byPoint.has(p.id) ? [summarisePoint(p, i, byPoint.get(p.id)!)] : []));
}
export const SUMMARY_COLUMNS = [
  'sweep', 'point_id', 'connected_pct', 'loss_pct', 'latency_ms', 'density_vpm', 'sensor_m', 'n_runs',
  'coll_per_1000_mean', 'coll_per_1000_ci_lo', 'coll_per_1000_ci_hi',
  'near_per_1000_mean', 'near_per_1000_ci_lo', 'near_per_1000_ci_hi',
  'throughput_vpm_mean', 'throughput_vpm_ci_lo', 'throughput_vpm_ci_hi',
] as const;
export function summaryCsv(rows: readonly SummaryRow[]): string {
  return toCsv(SUMMARY_COLUMNS, rows.map(s => [
    s.sweep, s.pointId, s.connectedPct, s.lossPct, s.latencyMs, s.densityPerMin, s.sensorRangeM, s.nRuns,
    s.collisions.mean, s.collisions.lo, s.collisions.hi, s.nearMisses.mean, s.nearMisses.lo, s.nearMisses.hi,
    s.throughput.mean, s.throughput.lo, s.throughput.hi,
  ]));
}
