import { formatSimTime } from './format.js';
import { LiveThrottle } from './liveRegion.js';
import { PANE_TITLES, type CollisionStop, type PaneId } from './session.js';

/** Text for the collision bar and the live region; names every pane that crashed on the stopping tick. */
export function collisionMessage(panes: readonly PaneId[], tick: number, count: number): string {
  const names = panes.map(id => PANE_TITLES[id]);
  // The running count and sim time keep two collisions with the same panes from reading identically.
  return `Collision ${count} at ${formatSimTime(tick)} in the ${names.join(' and ')} ${names.length > 1 ? 'panes' : 'pane'}. The simulation is paused.`;
}
export const playLabel = (paused: boolean): string => (paused ? 'Play' : 'Pause');

/** Reports each stop once. A replay leaves the stop in place, so its tick stays handled and is not announced again. */
export class CollisionTracker {
  private handled: number | null = null;
  private count = 0;
  /** Number for the next collision message; matches the pane counter because both restart on a clear. */
  nextNumber(): number { return ++this.count; }
  /** Reset, scene change or tour step: forget the handled stop and restart the numbering. */
  reset(): void { this.handled = null; this.count = 0; }
  /** The panes to flash and announce for a stop seen now (empty when it was already handled). */
  observe(stop: CollisionStop | null): PaneId[] {
    if (!stop) { this.handled = null; return []; }
    if (stop.tick === this.handled) return [];
    this.handled = stop.tick;
    return stop.panes;
  }
}

/** Polite live-region messages, at most one per second through LiveThrottle; none is dropped, they queue. */
export class Announcer {
  private queue: string[] = [];
  private lastSaid = '';
  private throttle = new LiveThrottle();
  say(text: string): void { this.queue.push(text); }
  /** Drops what is waiting (reset or scene change), so old news is not read out over a new run, and forgets the last text so the same words can be said again. */
  clear(): void { this.queue = []; this.lastSaid = ''; this.throttle.reset(); }
  /** Text to put in the live region now, or null. Call every frame. */
  next(nowMs: number): string | null {
    while (this.queue[0] === this.lastSaid) this.queue.shift(); // repeating the same words adds nothing
    const head = this.queue[0];
    if (head === undefined) return null;
    const out = this.throttle.offer(nowMs, head);
    if (out === null) return null;
    this.queue.shift(); this.lastSaid = out;
    return out;
  }
}

export interface FocusItem { id: string; hidden: boolean; disabled: boolean }
const FALLBACK = ['tour-next', 'tour-play', 'tour-skip'];
/**
 * Where focus must move so it stays inside the tour dialog. `activeId`: the focused dialog button, or null when
 * focus was lost to the page body. Returns null when focus is fine (or lives outside the dialog on purpose).
 */
export function focusFallback(activeId: string | null, items: readonly FocusItem[]): string | null {
  const usable = (id: string): boolean => items.some(i => i.id === id && !i.hidden && !i.disabled);
  if (activeId !== null && (usable(activeId) || !items.some(i => i.id === activeId))) return null;
  return FALLBACK.find(usable) ?? null;
}
