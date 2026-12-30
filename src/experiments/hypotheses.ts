// Design section 1 hypothesis rules, evaluated on summaries. A failed rule is reported as refuted; nothing here
// tunes the model. Readings of the rules where the design is silent:
//  * "CIs overlap" includes touching: [a,b] and [b,c] overlap, so the hypothesis needs a strict gap.
//  * H2/H3 compare the points at the lowest and highest swept value (0/100% connected, 0/60% loss).
//  * H5 compares pooled shares, see h5().
import type { RunRow } from './runOne.js';
import { spearman } from './stats.js';
import type { SummaryRow } from './summary.js';

export type Verdict = 'supported' | 'refuted';
export interface HypothesisResult { id: string; verdict: Verdict; rule: string; reason: string; numbers: Record<string, unknown> }
export const RHO_THRESHOLD = 0.8;

const overlap = (a: { lo: number; hi: number }, b: { lo: number; hi: number }): boolean => a.lo <= b.hi && b.lo <= a.hi;
const result = (id: string, rule: string, ok: boolean, reason: string, numbers: Record<string, unknown>): HypothesisResult =>
  ({ id, verdict: ok ? 'supported' : 'refuted', rule, reason, numbers });
const ci = (s: SummaryRow | undefined) => (s ? { mean: s.collisions.mean, lo: s.collisions.lo, hi: s.collisions.hi } : null);

export function h1(p0: readonly RunRow[]): HypothesisResult {
  const withColl = p0.filter(r => Number(r.collisions) > 0);
  const total = p0.reduce((s, r) => s + Number(r.collisions), 0);
  const ok = p0.length > 0 && withColl.length === 0;
  return result('H1', 'Every P0 run (100% connected, 0% loss, 0 ms, densities 6, 12, 20) has 0 collisions.', ok,
    ok ? 'All P0 runs have 0 collisions.' : `${withColl.length} of ${p0.length} P0 runs have collisions (${total} in total).`,
    { runs: p0.length, runsWithCollisions: withColl.length, totalCollisions: total,
      collisionsByRun: withColl.map(r => ({ run_id: r.run_id, collisions: r.collisions })) });
}
export function h2(s1: readonly SummaryRow[]): HypothesisResult {
  const lo = s1.find(s => s.connectedPct === 0), hi = s1.find(s => s.connectedPct === 100);
  const rho = spearman(s1.map(s => s.connectedPct), s1.map(s => s.collisions.mean));
  const disjoint = !!lo && !!hi && !overlap(lo.collisions, hi.collisions);
  const rhoOk = rho !== null && rho <= -RHO_THRESHOLD;
  const reason = rho === null ? 'Spearman rho is undefined (all means equal).' :
    `rho=${rho} (need <= -0.8); CIs at 0% and 100% ${disjoint ? 'do not overlap' : 'overlap or touch'}.`;
  return result('H2', 'CIs of collisions per 1000 cars at 0% and 100% connected do not overlap (touching counts as overlap) and Spearman rho(connected %, mean rate) <= -0.8 over S1.',
    disjoint && rhoOk, reason, { rho, ci0: ci(lo), ci100: ci(hi), cisDisjoint: disjoint });
}
export function h3(s2: readonly SummaryRow[]): HypothesisResult {
  const lo = s2.find(s => s.lossPct === 0), hi = s2.find(s => s.lossPct === 60);
  const rho = spearman(s2.map(s => s.lossPct), s2.map(s => s.collisions.mean));
  const disjoint = !!lo && !!hi && !overlap(lo.collisions, hi.collisions);
  const rhoOk = rho !== null && rho >= RHO_THRESHOLD;
  const reason = rho === null ? 'Spearman rho is undefined (all means equal).' :
    `rho=${rho} (need >= 0.8); CIs at 0% and 60% loss ${disjoint ? 'do not overlap' : 'overlap or touch'}.`;
  return result('H3', 'Spearman rho(loss %, mean rate) >= 0.8 over S2, and CIs at 0% and 60% loss do not overlap (touching counts as overlap).',
    disjoint && rhoOk, reason, { rho, ci0: ci(lo), ci60: ci(hi), cisDisjoint: disjoint });
}
export function h4(input: readonly SummaryRow[]): HypothesisResult {
  const s3 = [...input].sort((a, b) => a.latencyMs - b.latencyMs); // "lowest" must not depend on caller order
  const first = s3.find(s => s.collisions.lo > 0);
  const table = s3.map(s => ({ latencyMs: s.latencyMs, ...ci(s)! }));
  return result('H4', 'Report the lowest S3 latency whose 95% CI lower bound is above 0; supported if one exists.',
    !!first, first ? `Lowest latency with CI lower bound above 0: ${first.latencyMs} ms.` : 'No S3 latency has a CI lower bound above 0.',
    { threshold_ms: first ? first.latencyMs : null, table });
}
/**
 * H5 reading: over S1 points with 20-80% connected, the collision share is pooled
 * sum(coll_cu + coll_uu) / sum(collisions). The expected pair share at connected share p is 1 - (p/100)^2 (chance
 * that a random pair has at least one unconnected car); it is weighted by each point's collision total, so
 * both shares describe the same pool of collisions. Supported when the collision share is strictly higher.
 */
export function h5(s1: readonly SummaryRow[]): HypothesisResult {
  const pts = s1.filter(s => s.connectedPct >= 20 && s.connectedPct <= 80);
  const total = pts.reduce((s, p) => s + p.collisionTotal, 0);
  const rule = 'Over S1 at 20-80% connected, pooled share of collisions with at least one unconnected car is above the collision-weighted expected share of car pairs with one, 1-(p/100)^2.';
  if (total === 0) return result('H5', rule, false, 'No collisions in S1 at 20-80% connected, so the shares are undefined.', { totalCollisions: 0 });
  const collShare = pts.reduce((s, p) => s + p.collUnconnectedTotal, 0) / total;
  const pairShare = pts.reduce((s, p) => s + p.collisionTotal * (1 - (p.connectedPct / 100) ** 2), 0) / total;
  return result('H5', rule, collShare > pairShare, `collision share ${collShare.toFixed(4)} vs pair share ${pairShare.toFixed(4)}.`,
    { totalCollisions: total, collisionShare: collShare, pairShare,
      perPoint: pts.map(p => ({ connectedPct: p.connectedPct, collisions: p.collisionTotal, withUnconnected: p.collUnconnectedTotal })) });
}
export function evaluateAll(rows: readonly RunRow[], summary: readonly SummaryRow[]): HypothesisResult[] {
  const of = (sweep: string) => summary.filter(s => s.sweep === sweep);
  return [h1(rows.filter(r => r.sweep === 'P0')), h2(of('S1')), h3(of('S2')), h4(of('S3')), h5(of('S1'))];
}
