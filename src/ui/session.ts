import {
  cars, counters, createWorld, events, snapshot, step, type WorldSnapshot, type CarView, type CountersView, type SimConfig, type World,
} from '../core/index.js';
import { paneConfigs } from './config.js';
import { PaneSeries } from './sparkline.js';
import { CollisionWatch, SnapshotRing } from './history.js';
import { RadioLog } from './radioViz.js';

export type PaneId = 'without' | 'with';
export const PANE_IDS: readonly PaneId[] = ['without', 'with'];
export const PANE_TITLES: Record<PaneId, string> = { without: 'Without V2V', with: 'With V2V' };

export interface Pane {
  id: PaneId; world: World; series: PaneSeries; history: SnapshotRing<WorldSnapshot>; watch: CollisionWatch;
}
/** `panes`: every pane that recorded a collision on the stopping tick (both can, on the same tick); `pane` is the first. */
export interface CollisionStop {
  panes: PaneId[]; pane: PaneId; tick: number;
  /** The first collision event of each pane that stopped on this tick (who crashed and whether they had V2V). */
  hits: Partial<Record<PaneId, CollisionHit>>;
}
export interface CollisionHit { carA: number; carB: number; kind: CollisionKind }
export type CollisionKind = 'connectedConnected' | 'connectedUnconnected' | 'unconnectedUnconnected';
/** Both worlds, stepped in lockstep. Rendering reads only through the core's public selectors. */
export class Session {
  panes!: Record<PaneId, Pane>;
  seed = 0;
  config!: SimConfig;
  /** True once the core has emitted any `detected` event, so "sensor sees" is known rather than unknown. */
  sawDetected = false;
  /** Radio events of the With V2V pane for the last 0.5 s, fed once per tick. */
  radio = new RadioLog();
  /** Set when `advance` stopped on a new collision (auto-pause); cleared by the next `advance`. */
  collision: CollisionStop | null = null;
  constructor(config: SimConfig, seed: number) { this.reset(config, seed); }

  /** Recreate both worlds from the config and seed. */
  reset(config: SimConfig, seed: number): void {
    const cfg = paneConfigs(config, seed);
    this.config = config; this.seed = seed; this.sawDetected = false;
    this.collision = null; this.radio.clear();
    const pane = (id: PaneId, c: SimConfig): Pane => {
      const p: Pane = { id, world: createWorld(c, seed), series: new PaneSeries(), history: new SnapshotRing(),
        watch: new CollisionWatch() };
      p.history.offer(0, () => snapshot(p.world));
      return p;
    };
    this.panes = { without: pane('without', cfg.without), with: pane('with', cfg.with) };
  }
  get tick(): number { return this.panes.with.world.tick; }
  /**
   * Advance both worlds by up to `n` ticks, in lockstep. Stops after the first tick in which either pane records a
   * new collision (`this.collision` is then set) so the view can auto-pause on that exact state.
   */
  advance(n: number): void {
    this.collision = null;
    for (let i = 0; i < n && this.collision === null; i++) {
      for (const id of PANE_IDS) {
        const pane = this.panes[id];
        step(pane.world);
        pane.series.sample(pane.world.tick, () => counters(pane.world));
        pane.history.offer(pane.world.tick, () => snapshot(pane.world));
        if (id === 'with') this.radio.add(pane.world.tick, events(pane.world, pane.world.tick - 1));
        if (pane.watch.update(pane.world.collisionCounts.total)) {
          const tick = pane.world.tick - 1;
          const hit = this.hitOf(pane);
          if (this.collision) { this.collision.panes.push(id); if (hit) this.collision.hits[id] = hit; }
          else this.collision = { panes: [id], pane: id, tick, hits: hit ? { [id]: hit } : {} };
        }
      }
      if (!this.sawDetected) this.sawDetected = this.hasDetected();
    }
  }
  private hitOf(pane: Pane): CollisionHit | null {
    const w = pane.world;
    for (const e of events(w, w.tick - 1)) {
      if (e.type === 'collision') return { carA: e.carA, carB: e.carB, kind: e.kind };
    }
    return null;
  }
  private hasDetected(): boolean {
    return PANE_IDS.some(id => {
      const w = this.panes[id].world;
      return events(w, w.tick - 1).some(e => e.type === 'detected');
    });
  }
  cars(id: PaneId): CarView[] { return cars(this.panes[id].world); }
  counters(id: PaneId): CountersView { return counters(this.panes[id].world); }
  /** Ids of the cars whose sensor reported a sighting in the last second, or null before any `detected` event. */
  sensorSeers(id: PaneId): Set<number> | null {
    if (!this.sawDetected) return null;
    const w = this.panes[id].world;
    return new Set(events(w, w.tick - 20).flatMap(e => (e.type === 'detected' ? [e.carId] : [])));
  }
}
