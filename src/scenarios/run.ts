import {
  counters, createWorld, events, step, tick,
  type CountersView, type SimConfig, type SimEvent,
} from '../core/index.js';
import { DT } from '../core/types.js';
import type { Scenario } from './types.js';

const TICKS_PER_SECOND = Math.round(1 / DT);
export interface PaneResult {
  collisions: number;
  yieldEvents: number;
  /** Every event of the run, collected after each step because the core ring buffer keeps only 10 s. */
  events: SimEvent[];
  counters: CountersView;
}

/** Runs both panes of a scenario for `durationS` and returns their outcomes. Throws if the seed is not pinned. */
export function runScenario(s: Scenario): { left: PaneResult; right: PaneResult } {
  if (s.seed === null) throw new Error(`scenario ${s.id} has no pinned seed`);
  return {
    left: runPane(paneConfig(s, false), s.seed, s.durationS),
    right: runPane(paneConfig(s, true), s.seed, s.durationS),
  };
}

function paneConfig(s: Scenario, withV2v: boolean): SimConfig {
  const config: SimConfig = { ...s.config };
  const schedule = s.spawnSchedule ?? s.config.spawnSchedule;
  // Scripted entries carry their own `connected` flag, so the left pane must clear it as well.
  if (schedule) config.spawnSchedule = schedule.map(entry => ({ ...entry, connected: withV2v && entry.connected }));
  if (!withV2v) config.connectedPct = 0;
  return config;
}

function runPane(config: SimConfig, seed: number, durationS: number): PaneResult {
  const world = createWorld(config, seed);
  const all: SimEvent[] = [];
  for (let i = 0, n = Math.round(durationS * TICKS_PER_SECOND); i < n; i++) {
    step(world);
    all.push(...events(world, tick(world) - 1));
  }
  const final = counters(world);
  return {
    collisions: final.collisions.total,
    yieldEvents: all.filter(event => event.type === 'yield').length,
    events: all, counters: final,
  };
}
