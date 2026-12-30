import { TICKS_PER_SECOND } from './timeControl.js';

/** One snapshot per simulated second, for the last 5 s. */
export const RING_CAPACITY = 5;
export const REPLAY_LEAD_TICKS = 3 * TICKS_PER_SECOND;

export interface Entry<T> { tick: number; state: T }
/** Fixed-size history built from the core's `snapshot` by the session. Pure: it stores what it is given. */
export class SnapshotRing<T> {
  private entries: Entry<T>[] = [];
  constructor(private readonly capacity = RING_CAPACITY) {}
  /** Keeps `state` when `tick` falls on a whole simulated second; evicts the oldest beyond the capacity. */
  offer(tick: number, make: () => T): void {
    if (tick % TICKS_PER_SECOND !== 0) return;
    this.entries.push({ tick, state: make() });
    if (this.entries.length > this.capacity) this.entries.shift();
  }
  get size(): number { return this.entries.length; }
  ticks(): number[] { return this.entries.map(e => e.tick); }
  clear(): void { this.entries = []; }
  /** Latest entry at or before `tick`; the oldest kept entry when none is early enough; null when empty. */
  atOrBefore(tick: number): Entry<T> | null {
    let found: Entry<T> | null = null;
    for (const e of this.entries) if (e.tick <= tick) found = e;
    return found ?? this.entries[0] ?? null;
  }
  /** The entry for the instant replay: 3 s before the collision tick. */
  forReplay(collisionTick: number): Entry<T> | null { return this.atOrBefore(collisionTick - REPLAY_LEAD_TICKS); }
}

/** Auto-pause trigger: true only when the collision total rises above the last value seen. */
export class CollisionWatch {
  private seen = 0;
  update(total: number): boolean {
    const isNew = total > this.seen;
    this.seen = total;
    return isNew;
  }
  reset(): void { this.seen = 0; }
}
