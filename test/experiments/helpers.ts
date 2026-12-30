import type { Ci } from '../../src/experiments/stats.js';
import type { SummaryRow } from '../../src/experiments/summary.js';
import { POINTS, type Point } from '../../src/experiments/sweep.js';

export const ci = (mean: number, half = 0.5): Ci => ({ mean, lo: Math.max(0, mean - half), hi: mean + half });
export function summaryRow(p: Partial<SummaryRow> & { sweep: SummaryRow['sweep'] }, coll: Ci = ci(1)): SummaryRow {
  return {
    pointId: 'x', connectedPct: 100, lossPct: 0, latencyMs: 100, densityPerMin: 12, sensorRangeM: 25, nRuns: 20,
    collisions: coll, nearMisses: ci(2), throughput: ci(40), collisionTotal: 0, collUnconnectedTotal: 0, ...p,
  };
}
export const fromPoint = (p: Point, coll: Ci = ci(1)): SummaryRow => summaryRow({
  sweep: p.sweep, pointId: p.id, connectedPct: p.connectedPct, lossPct: p.lossPct, latencyMs: p.latencyMs,
  densityPerMin: p.densityPerMin, sensorRangeM: p.sensorRangeM,
}, coll);
export const allSummary = (): SummaryRow[] => POINTS.map((p, i) => fromPoint(p, ci(i % 7)));
