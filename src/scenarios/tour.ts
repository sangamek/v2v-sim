import type { Scenario, SpawnEntry } from './types.js';

/**
 * Scene 2, "the blind corner": two cars meet at the box, each hidden from the other by a corner building.
 * - A car from the east approach (id 1) spawns at tick 0 and a north-approach car (id 2) at tick 6. Both go
 *   straight at 11 m/s, the free-flow speed, so neither brakes before it senses the other.
 * - The crossing point is 3.5 m (one lane width) further from the east spawn than from the north spawn,
 *   which is 6.36 ticks at 11 m/s. Spawning the north car 6 ticks later makes the first shared box tile
 *   reachable at nearly the same moment (0.36 tick apart), the worst case for a driver using only the sensor.
 * - Buildings occupy the four corner blocks (section 3), so the line between the cars is blocked until both
 *   are within a few metres of the box (section 6). That late detection is the collision mechanism; nothing
 *   here makes the unconnected cars fail on purpose.
 * - Both entries are marked connected. The right pane keeps them connected; the runner clears the flag in the
 *   left pane.
 */
const BLIND_CORNER: SpawnEntry[] = [
  { tick: 0, approach: 'E', route: 'straight', connected: true, speed: 11 },
  { tick: 6, approach: 'N', route: 'straight', connected: true, speed: 11 },
];

/**
 * Densities and durations the design table does not give (documented choices):
 * - Random-traffic scenes use 20 cars/min per approach, the busiest density in the experiment grid, so a
 *   60 s run is likely to produce a collision without V2V.
 * - Scenes 3 to 6 keep loss and latency at 0 except for the one setting the scene is about.
 * - Scene 1 is light traffic (6/min) for 60 s. Scene 7 is free play: 12/min, 50% connected, 120 s.
 * - Scenes 4 to 6 run 120 s, the length the experiment uses. Scene 2 runs 15 s: both cars cross by about 6 s.
 * - Seeds are pinned by scanning seeds 1 to 25 with runScenario and taking one that meets `expected`
 *   (scene 2 is scripted, so any seed works).
 * - Scene 5 uses 90% loss (user decision, 2026-12-29) with seed 7 pinned, the lowest seed that crashes at 90%. Measured
 *   under D26 (the right-of-way redesign, F8) with geometric tiers and the mutual-link guard over seeds 1 to 25
 *   (right-pane collisions): 80% loss none; 90% seed 7 only (one collision); 100% seeds 4, 5 (two collisions), 6, 7
 *   and 13. Seed 14 (the pin before D26) and seed 2 (the pin in the previous round) no longer crash. Loss does not
 *   produce collisions reliably at any level.
 * - Scene 6 (800 ms latency) keeps seed 8. Measured the same way: seeds 2, 6, 8, 14, 19 and 23 collide (one each), all
 *   others none. Seed 8 still crashes, so it is not re-pinned (an earlier round moved it from seed 2, which then
 *   stopped crashing and now crashes again).
 * - Scenes 4 to 6 were re-pinned when traffic rules changed (hysteresis, then D26): scene 4 seed 4, scene 5 seed 7,
 *   scene 6 seed 8; each meets `expected`.
 */
const radio = { lossPct: 0, latencyMs: 0, sensorRangeM: 25 };

export const TOUR: Scenario[] = [
  { id: 'tour-1-meet', version: 1, seed: 1, durationS: 60, expected: {},
    config: { connectedPct: 60, densityPerMin: 6, ...radio } },
  { id: 'tour-2-blind-corner', version: 1, seed: 1, durationS: 15, spawnSchedule: BLIND_CORNER,
    config: { connectedPct: 100, densityPerMin: 2, ...radio },
    expected: { left: { collisionsMin: 1 }, right: { collisionsMax: 0, yieldEventsMin: 1 } } },
  { id: 'tour-3-turn-on-v2v', version: 1, seed: 13, durationS: 60,
    config: { connectedPct: 100, densityPerMin: 20, ...radio },
    expected: { left: { collisionsMin: 1 }, right: { collisionsMax: 0 } } },
  { id: 'tour-4-mixed-fleet', version: 1, seed: 4, durationS: 120,
    config: { connectedPct: 50, densityPerMin: 20, ...radio },
    expected: { rightFewerCollisionsThanLeft: true } },
  { id: 'tour-5-packet-loss', version: 1, seed: 7, durationS: 120,
    config: { connectedPct: 100, densityPerMin: 20, ...radio, lossPct: 90 },
    expected: { right: { collisionsMin: 1 } } },
  { id: 'tour-6-latency', version: 1, seed: 8, durationS: 120,
    config: { connectedPct: 100, densityPerMin: 20, ...radio, latencyMs: 800 },
    expected: { right: { collisionsMin: 1 } } },
  { id: 'tour-7-your-turn', version: 1, seed: 7, durationS: 120, expected: {},
    config: { connectedPct: 50, densityPerMin: 12, ...radio } },
];
