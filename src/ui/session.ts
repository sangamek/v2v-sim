import {
  cars, counters, createWorld, events, step, type CarView, type CountersView, type SimConfig, type World,
} from '../core/index.js';
import { paneConfigs } from './config.js';
import { PaneSeries } from './sparkline.js';

export type PaneId = 'without' | 'with';
export const PANE_IDS: readonly PaneId[] = ['without', 'with'];
export const PANE_TITLES: Record<PaneId, string> = { without: 'Without V2V', with: 'With V2V' };

export interface Pane { id: PaneId; world: World; series: PaneSeries }
/** Both worlds, stepped in lockstep. Rendering reads only through the core's public selectors. */
export class Session {
  panes!: Record<PaneId, Pane>;
  seed = 0;
  config!: SimConfig;
  /** True once the core has emitted any `detected` event, so "sensor sees" is known rather than unknown. */
  sawDetected = false;
  constructor(config: SimConfig, seed: number) { this.reset(config, seed); }

  /** Recreate both worlds from the config and seed. */
  reset(config: SimConfig, seed: number): void {
    const cfg = paneConfigs(config, seed);
    this.config = config; this.seed = seed; this.sawDetected = false;
    this.panes = {
      without: { id: 'without', world: createWorld(cfg.without, seed), series: new PaneSeries() },
      with: { id: 'with', world: createWorld(cfg.with, seed), series: new PaneSeries() },
    };
  }
  get tick(): number { return this.panes.with.world.tick; }
  /** Advance both worlds by `n` ticks. */
  advance(n: number): void {
    for (let i = 0; i < n; i++) {
      for (const id of PANE_IDS) {
        const pane = this.panes[id];
        step(pane.world);
        pane.series.sample(pane.world.tick, () => counters(pane.world));
      }
      if (!this.sawDetected) this.sawDetected = this.hasDetected();
    }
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
