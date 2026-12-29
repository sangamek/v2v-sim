import type { SimConfig } from '../core/index.js';

export type SpawnEntry = NonNullable<SimConfig['spawnSchedule']>[number];

/** Outcome assertions for one pane. Every field is optional; an absent field asserts nothing. */
export interface PaneExpect {
  collisionsMin?: number;
  collisionsMax?: number;
  yieldEventsMin?: number;
}
export interface Expected {
  left?: PaneExpect;
  right?: PaneExpect;
  rightFewerCollisionsThanLeft?: true;
}
/**
 * A named, versioned scenario (design section 8).
 * `config` is the right pane ("With V2V"). The left pane ("Without V2V") always runs the same config with
 * `connectedPct: 0` (and every scheduled car forced unconnected) on the same seed.
 * `seed: null` means the seed is not pinned yet; running such a scenario is an error.
 */
export interface Scenario {
  id: string;
  version: number;
  seed: number | null;
  config: SimConfig;
  spawnSchedule?: SpawnEntry[];
  durationS: number;
  expected: Expected;
}
