import { TOUR } from '../scenarios/index.js';
import type { Scenario } from '../scenarios/index.js';
import type { SimConfig } from '../core/index.js';
import type { Speed } from './timeControl.js';

export type WatchTarget = 'without' | 'with' | 'both' | 'sliders';
export interface TourScene {
  scenario: Scenario; title: string; caption: string; watch: WatchTarget; watchText: string; speed: Speed;
}
/**
 * Captions claim only what each scene's `expected` asserts, over the scene's full duration, and say "In this run".
 * Scenes 1 and 7 only describe. Scenes 5 and 6 never suggest that loss or latency cause crashes reliably
 * (measured over seeds 1 to 25 they do not). Results page: not built yet (T4), so no link is offered.
 */
const TEXT: Omit<TourScene, 'scenario'>[] = [
  { title: 'Meet the intersection', watch: 'both', speed: 1, watchText: 'the two panes: same cars, same seed',
    caption: 'Two identical roads, one without V2V and one with. Cars with an antenna and a cyan halo are connected.' },
  { title: 'The blind corner', watch: 'both', speed: 1, watchText: 'the two cars meeting at the corner',
    caption: 'In this run, two cars meet at a hidden corner: the left pane has at least one collision, the right pane has none and at least one car yields.' },
  { title: 'Turn on V2V', watch: 'both', speed: 4, watchText: 'the collision counters',
    caption: 'In this run, over 60 seconds, the left pane has at least one collision and the right pane has none. If the run pauses at a crash, press Play to continue.' },
  { title: 'A mixed fleet', watch: 'with', speed: 4, watchText: 'the right pane counters',
    caption: 'In this run, with half the cars connected, the right pane has fewer collisions than the left over 120 seconds. If the run pauses at a crash, press Play to continue.' },
  { title: 'Bad radio: packet loss', watch: 'with', speed: 4, watchText: 'the red dots for lost messages',
    caption: 'In this run, with 90% of messages lost, the right pane has at least one collision, so press Play if the run pauses at a crash. Other seeds with the same loss may show none, so this is one example, not a rule.' },
  { title: 'Bad radio: latency', watch: 'with', speed: 4, watchText: 'the right pane; click a car to read the age of its last message in the inspector',
    caption: 'In this run, with 800 ms of latency, the right pane has at least one collision. Other seeds with the same delay may show none, so this is one example, not a rule.' },
  { title: 'Your turn', watch: 'sliders', speed: 1, watchText: 'the sliders',
    caption: 'This is free play: half the cars are connected and message loss and delay are off. Finish the tour to change the sliders, then press R to run again.' },
];
export const TOUR_SCENES: readonly TourScene[] = TEXT.map((t, i) => ({ ...t, scenario: TOUR[i]! }));

/** The config a scene runs with: the scenario's own, with the top-level schedule applied as the scenario runner does. */
export function sceneConfig(s: Scenario): SimConfig {
  const schedule = s.spawnSchedule ?? s.config.spawnSchedule;
  return schedule ? { ...s.config, spawnSchedule: schedule } : { ...s.config };
}
export const sentenceCount = (text: string): number => (text.match(/[.!?](\s|$)/g) ?? []).length;

export interface TourState { active: boolean; index: number }
export const TOUR_IDLE: TourState = { active: false, index: 0 };
export const startTour = (): TourState => ({ active: true, index: 0 });
export const tourBack = (t: TourState): TourState => (t.active ? { ...t, index: Math.max(0, t.index - 1) } : t);
/** Next on the last scene finishes the tour. */
export const tourNext = (t: TourState): TourState =>
  !t.active ? t : t.index >= TOUR_SCENES.length - 1 ? TOUR_IDLE : { ...t, index: t.index + 1 };
export const tourSkip = (): TourState => TOUR_IDLE;
/** Focus trap: index of the next focusable inside a dialog of `count` focusables, wrapping at both ends. */
export const trapFocus = (count: number, current: number, shift: boolean): number =>
  count <= 0 ? -1 : current < 0 ? 0 : (current + (shift ? -1 : 1) + count) % count;

/** What a reset (R or the button) loads: the current scene while the tour is open, else the sliders and default seed. */
export function resetPlan(tour: TourState, sliders: () => SimConfig, defaultSeed: number):
  { config: SimConfig; seed: number; writeSliders: boolean } {
  if (!tour.active) return { config: sliders(), seed: defaultSeed, writeSliders: false };
  const scenario = TOUR_SCENES[tour.index]!.scenario;
  // The scene's settings go back on the sliders so they show what the panes run.
  return { config: sceneConfig(scenario), seed: scenario.seed!, writeSliders: true };
}
