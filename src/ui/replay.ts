import { events, restore, snapshot, step, type SimEvent, type WorldSnapshot } from '../core/index.js';
import { PANE_IDS, PANE_TITLES, type PaneId, type Session } from './session.js';
import { TICKS_PER_SECOND, TimeController } from './timeControl.js';

export const REPLAY_SPEED = 0.25;
export interface TraceLine { tick: number; pane: PaneId; text: string }

/** Car ids an event is about. */
export function eventCars(e: SimEvent): number[] {
  switch (e.type) {
    case 'detected': case 'conflictPredicted': case 'yield': return [e.carId, e.otherCarId];
    case 'nearMiss': case 'collision': return [e.carA, e.carB];
    default: return [];
  }
}
/** Plain-English annotation of the events worth reading in a replay; null for the noisy ones (messages, spawns). */
export function annotate(e: SimEvent): string | null {
  switch (e.type) {
    case 'detected': return `#${e.carId} sensor sees #${e.otherCarId}`;
    case 'conflictPredicted': return `#${e.carId} predicts a conflict with #${e.otherCarId}`;
    case 'yield': return `#${e.carId} yields to #${e.otherCarId}`;
    case 'nearMiss': return `near-miss between #${e.carA} and #${e.carB}`;
    case 'collision': return `COLLISION between #${e.carA} and #${e.carB}`;
    default: return null;
  }
}
export const traceText = (l: TraceLine): string => `${(l.tick / TICKS_PER_SECOND).toFixed(1)} s · ${PANE_TITLES[l.pane]}: ${l.text}`;

/**
 * Instant replay: both panes are restored from the snapshot 3 s before the collision and stepped back to the
 * paused tick at 0.25x, directly on the core (so the sparklines and snapshot history are not touched). When the
 * paused tick is reached each pane returns to the exact paused state it had, saved before the replay began.
 */
export class Replay {
  active = false;
  trace: TraceLine[] = [];
  private clock = new TimeController();
  private endTick = 0;
  private saved: Record<PaneId, WorldSnapshot> | null = null;
  private savedRadio: SimEvent[] = [];
  /** Per pane, the cars in its collision; only events about them in that pane are traced, so the crash is not buried. */
  private focus = new Map<PaneId, Set<number>>();
  constructor(private session: Session) { this.clock.setSpeed(REPLAY_SPEED); }

  /** Starts a replay of the collision the session last stopped on; false when there is nothing to replay. */
  start(): boolean {
    const stop = this.session.collision;
    if (!stop || this.active) return false;
    // Panes run in lockstep, so both rings hold the same ticks; use the colliding pane's pick for both.
    const start = this.session.panes[stop.pane].history.forReplay(stop.tick);
    if (!start) return false;
    this.saved = Object.fromEntries(PANE_IDS.map(id => [id, snapshot(this.session.panes[id].world)])) as
      Record<PaneId, WorldSnapshot>;
    this.endTick = this.session.panes[stop.pane].world.tick;
    this.savedRadio = this.session.radio.save();
    this.focus = new Map(stop.panes.map(id => [id, new Set(events(this.session.panes[id].world, stop.tick)
      .flatMap(e => (e.type === 'collision' && e.tick === stop.tick ? eventCars(e) : [])))]));
    for (const id of PANE_IDS) this.session.panes[id].world = restore(
      this.session.panes[id].history.atOrBefore(start.tick)!.state);
    this.session.radio.clear();
    this.trace = []; this.active = true; this.clock.reset();
    return true;
  }
  /** Advance by `dtSeconds` of real time; returns true when the replay finished during this call. */
  advance(dtSeconds: number): boolean {
    if (!this.active) return false;
    for (let n = this.clock.advance(dtSeconds); n > 0 && this.active; n--) this.stepOnce();
    return !this.active;
  }
  private stepOnce(): void {
    for (const id of PANE_IDS) {
      const w = this.session.panes[id].world;
      if (w.tick >= this.endTick) continue;
      step(w);
      for (const e of events(w, w.tick - 1)) {
        const text = annotate(e);
        if (text && eventCars(e).some(car => this.focus.get(id)?.has(car))) this.trace.push({ tick: e.tick, pane: id, text });
      }
      if (id === 'with') this.session.radio.add(w.tick, events(w, w.tick - 1));
    }
    if (PANE_IDS.every(id => this.session.panes[id].world.tick >= this.endTick)) this.finish();
  }
  /** Return both panes to the saved paused state. */
  finish(): void {
    if (this.saved) for (const id of PANE_IDS) this.session.panes[id].world = restore(this.saved[id]);
    this.session.radio.load(this.savedRadio);
    this.saved = null; this.active = false;
  }
  cancel(): void { this.active = false; this.saved = null; this.trace = []; }
}
