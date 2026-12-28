import type { CountersView } from '../core/index.js';
import { TICKS_PER_SECOND } from './timeControl.js';

export const WINDOW_SECONDS = 60;
export type SeriesKey = 'collisions' | 'nearMisses' | 'throughput';
export const SERIES_KEYS: readonly SeriesKey[] = ['collisions', 'nearMisses', 'throughput'];

/** Fixed-capacity ring buffer; the oldest sample is dropped when full. */
export class Ring {
  private buf: number[] = [];
  constructor(readonly capacity = WINDOW_SECONDS) {}
  push(v: number): void { this.buf.push(v); if (this.buf.length > this.capacity) this.buf.shift(); }
  values(): readonly number[] { return this.buf; }
  sum(): number { return this.buf.reduce((a, b) => a + b, 0); }
}

/** Per-pane rolling series: one sample per simulated second, as deltas of cumulative counters. */
export class PaneSeries {
  readonly series: Record<SeriesKey, Ring> = {
    collisions: new Ring(), nearMisses: new Ring(), throughput: new Ring(),
  };
  private last = { collisions: 0, nearMisses: 0, exited: 0 };
  isDue(tick: number): boolean { return tick > 0 && tick % TICKS_PER_SECOND === 0; }
  /** Call after each tick with a lazy counters getter; only reads counters on second boundaries. */
  sample(tick: number, getCounters: () => CountersView): void {
    if (!this.isDue(tick)) return;
    const c = getCounters();
    this.series.collisions.push(Math.max(0, c.collisions.total - this.last.collisions));
    this.series.nearMisses.push(Math.max(0, c.nearMisses - this.last.nearMisses));
    this.series.throughput.push(Math.max(0, c.exited - this.last.exited));
    this.last = { collisions: c.collisions.total, nearMisses: c.nearMisses, exited: c.exited };
  }
}
