// H3 evidence: how stale a receiver's latest message from each sender gets, measured with the core's public API.
import { createWorld, events, step, tick, type SimEvent } from '../core/index.js';
import { DT } from '../core/types.js';
import { MAX_AGE_TICKS, STALE_AGE_TICKS } from '../core/v2v.js';
import { REACTION_TICKS } from '../core/sensing.js';

export interface StalenessRow {
  lossPct: number; seed: number; simS: number; pairs: number; gaps: number;
  medianGapS: number; p95GapS: number; maxGapS: number;
  /** Share of gaps longer than 0.5 s (a message older than 0.5 s widens the sender's window) and 1.0 s (older than 1.0 s is dropped). */
  shareOver05s: number; shareOver10s: number;
  reactionS: number; staleAfterS: number; dropAfterS: number;
}
const LATENCY_MS = 100;
/** One-way transit in seconds: the latency of this measurement. */
export const TRANSIT_S = LATENCY_MS / 1000;
const key = (a: number, b: number): string => `${a}>${b}`;

/**
 * Gaps (in ticks) between successive deliveries for each sender->receiver pair. A pair's chain restarts when a
 * message to that receiver is lost for range (the pair was out of radio range), so leaving and re-entering range
 * is not counted as a gap. Events must be in tick order.
 */
export function collectGaps(all: readonly SimEvent[]): { gaps: number[]; pairs: number } {
  const last = new Map<string, number>(), seen = new Set<string>(), gaps: number[] = [];
  for (const e of all) {
    if (e.type === 'msgDelivered') {
      const k = key(e.sender, e.receiver);
      const before = last.get(k);
      if (before !== undefined) gaps.push(e.tick - before);
      last.set(k, e.tick); seen.add(k);
    } else if (e.type === 'msgLost' && e.reason === 'range') last.delete(key(e.sender, e.receiver));
  }
  return { gaps, pairs: seen.size };
}
/** Nearest-rank percentile of an ascending list. */
const secs = (ticks: number): number => Math.round(ticks * DT * 1000) / 1000;
export const percentile = (sorted: readonly number[], p: number): number =>
  sorted.length ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]! : 0;

export function gapStats(gapTicks: readonly number[]): Pick<StalenessRow, 'medianGapS' | 'p95GapS' | 'maxGapS' | 'shareOver05s' | 'shareOver10s'> {
  const sorted = [...gapTicks].sort((a, b) => a - b), n = sorted.length || 1;
  return {
    medianGapS: secs(percentile(sorted, 0.5)), p95GapS: secs(percentile(sorted, 0.95)),
    maxGapS: secs(sorted[sorted.length - 1] ?? 0),
    shareOver05s: sorted.filter(g => g > STALE_AGE_TICKS).length / n,
    shareOver10s: sorted.filter(g => g > MAX_AGE_TICKS).length / n,
  };
}
/** One deterministic run at 100% connected, 100 ms latency, density 12, sensor 25 m (section 9 defaults). */
export function measureStaleness(lossPct: number, seed: number, simS: number): StalenessRow {
  const w = createWorld({ connectedPct: 100, lossPct, latencyMs: LATENCY_MS, densityPerMin: 12, sensorRangeM: 25 }, seed);
  const all: SimEvent[] = [];
  for (let i = 0; i < Math.round(simS / DT); i++) { step(w); all.push(...events(w, tick(w) - 1)); }
  const { gaps, pairs } = collectGaps(all);
  return {
    lossPct, seed, simS, pairs, gaps: gaps.length, ...gapStats(gaps),
    reactionS: secs(REACTION_TICKS), staleAfterS: secs(STALE_AGE_TICKS), dropAfterS: secs(MAX_AGE_TICKS),
  };
}
