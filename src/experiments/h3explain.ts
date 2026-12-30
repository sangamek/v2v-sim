// Evidence-based note on the H3 verdict card. Every figure comes from a measurement; wording is limited to what
// the numbers show, and the causal reading is phrased as consistent with them.
import { TRANSIT_S, type StalenessRow } from './staleness.js';
import type { SummaryRow } from './summary.js';

export interface H3Evidence {
  s2: Array<{ lossPct: number; collisionsPer1000: number; nearMissesPer1000: number }>;
  s5: Array<{ sensorRangeM: number; collisionsPer1000: number }>;
  /** Loss levels where no run in any seed had a collision, from raw run totals (not the rounded rate). */
  levelsWithoutCollision: number;
  noV2vCollisionsPer1000: number | null;
  staleness: StalenessRow[];
}
const r2 = (x: number): number => Math.round(x * 100) / 100;
export function h3Evidence(summary: readonly SummaryRow[], staleness: readonly StalenessRow[]): H3Evidence {
  const of = (sweep: string) => summary.filter(s => s.sweep === sweep);
  return {
    s2: of('S2').map(s => ({ lossPct: s.lossPct, collisionsPer1000: r2(s.collisions.mean), nearMissesPer1000: r2(s.nearMisses.mean) })),
    s5: of('S5').map(s => ({ sensorRangeM: s.sensorRangeM, collisionsPer1000: r2(s.collisions.mean) })),
    levelsWithoutCollision: of('S2').filter(s => s.collisionTotal === 0).length,
    noV2vCollisionsPer1000: of('S1').find(s => s.connectedPct === 0)?.collisions.mean ?? null,
    staleness: [...staleness],
  };
}
const list = (xs: string[]): string => xs.join(', ');
const pct = (x: number): string => `${Math.round(x * 1000) / 10}%`;

export function h3Paragraphs(e: H3Evidence): string[] {
  if (!e.s2.length) return [];
  const out = [
    `Measured (S2, 20 seeds per level, collisions per 1000 cars) at ${list(e.s2.map(r => `${r.lossPct}%`))} loss: ${list(e.s2.map(r => String(r.collisionsPer1000)))}. ` +
    `${e.levelsWithoutCollision} of ${e.s2.length} loss levels had no collision in any seed. Near-misses per 1000 cars: ${list(e.s2.map(r => String(r.nearMissesPer1000)))}.`,
  ];
  const lo = e.staleness[0], hi = e.staleness[e.staleness.length - 1];
  if (lo && hi) {
    out.push(
      `Message gaps (seed ${hi.seed}, ${hi.simS} s, 100% connected, 100 ms latency, density 12): the median gap between successive deliveries from one sender to one receiver was ${lo.medianGapS} s at ${lo.lossPct}% loss and ${hi.medianGapS} s at ${hi.lossPct}%. ` +
      `The 95th-percentile gap was ${lo.p95GapS} s at ${lo.lossPct}% and ${hi.p95GapS} s at ${hi.lossPct}%; the longest was ${hi.maxGapS} s at ${hi.lossPct}%. ` +
      `At ${hi.lossPct}% loss, ${pct(hi.shareOver05s)} of gaps exceeded ${hi.staleAfterS} s and ${pct(hi.shareOver10s)} exceeded ${hi.dropAfterS} s. ` +
      `During a gap longer than ${hi.staleAfterS} s, the newest message held from that sender grew older than ${hi.staleAfterS} s before the next one arrived (its age on arrival is the gap plus the ${TRANSIT_S} s transit). ` +
      `The core widens the sender's window once a message is older than ${hi.staleAfterS} s and drops it once it is older than ${hi.dropAfterS} s. ` +
`For comparison, the driver reaction delay is ${hi.reactionS} s.`,
      'This is consistent with loss thinning a 10 Hz stream without often silencing it: a receiver usually still held a recent message from a nearby sender. The measurements do not show why collisions are rare overall.',
    );
  }
  if (e.noV2vCollisionsPer1000 !== null) {
    out.push(
      `Other factors checked: with no V2V at all (S1, 0% connected) the model gives ${r2(e.noV2vCollisionsPer1000)} collisions per 1000 cars, which leaves little room for loss to raise collisions; this is consistent with, not proof of, loss adding little. ` +
      `The 25 m sensor also covers cars with no message: at 0% connected (S5), collisions per 1000 cars at ${list(e.s5.map(r => `${r.sensorRangeM} m`))} were ${list(e.s5.map(r => String(r.collisionsPer1000)))}.`,
    );
  }
  return out;
}
