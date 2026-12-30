import { describe, expect, it } from 'vitest';
import { createWorld, snapshot, step } from '../../src/core/index.js';
import { paneConfigs } from '../../src/ui/config.js';
import { Replay, annotate } from '../../src/ui/replay.js';
import { Session } from '../../src/ui/session.js';
import { TOUR_SCENES, TOUR_IDLE, sceneConfig, sentenceCount, startTour, tourBack, tourNext, tourSkip, trapFocus }
  from '../../src/ui/tourScenes.js';
import { TOUR } from '../../src/scenarios/index.js';

const scene2 = TOUR_SCENES[1]!.scenario;
const crashSession = (): Session => {
  const s = new Session(sceneConfig(scene2), scene2.seed!);
  for (let i = 0; i < 400 && !s.collision; i++) s.advance(1);
  return s;
};
const dump = (s: Session): string => JSON.stringify([s.panes.without.world, s.panes.with.world]);

describe('collision auto-pause and replay', () => {
  it('session stops on the first new collision (scene 2, left pane) and not before', () => {
    const s = new Session(sceneConfig(scene2), scene2.seed!);
    s.advance(10);
    expect(s.collision).toBeNull();
    s.advance(400);
    expect(s.collision?.pane).toBe('without');
    expect(s.collision?.panes).toEqual(['without']);
    expect(s.counters('without').collisions.total).toBe(1);
    expect(s.panes.with.world.tick).toBe(s.panes.without.world.tick); // lockstep: both panes on the same tick
    const tick = s.tick;
    s.advance(1);
    expect(s.collision).toBeNull(); // a later advance clears it; no new collision, no new stop
    expect(s.tick).toBe(tick + 1);
  });
  it('replay ends in exactly the original paused state, and does not disturb history or sparklines', () => {
    const s = crashSession();
    expect(s.collision).not.toBeNull();
    const before = dump(s), ring = s.panes.without.history.ticks(), series = s.panes.without.series.series.throughput.values().length;
    const r = new Replay(s);
    expect(r.start()).toBe(true);
    expect(s.panes.without.world.tick).toBeLessThan(s.collision!.tick); // began earlier than the collision
    let guard = 0;
    while (r.active && guard++ < 20000) r.advance(1 / 60);
    expect(r.active).toBe(false);
    expect(dump(s)).toBe(before);
    expect(s.panes.without.history.ticks()).toEqual(ring);
    expect(s.panes.without.series.series.throughput.values().length).toBe(series);
    expect(r.trace.some(l => l.text.startsWith('COLLISION'))).toBe(true);
  });
  it('the replay itself re-creates the collision (it reaches the same collision tick)', () => {
    const s = crashSession();
    const r = new Replay(s); r.start();
    const w = s.panes.without.world;
    const start = w.tick; // restored 3 s (60 ticks) back, rounded down to a whole second
    expect(s.collision!.tick + 1 - start).toBeGreaterThanOrEqual(60);
    expect(s.collision!.tick + 1 - start).toBeLessThanOrEqual(100);
    const twin = createWorld(paneConfigs(sceneConfig(scene2), scene2.seed!).without, scene2.seed!);
    for (let i = 0; i < start; i++) step(twin);
    expect(JSON.stringify(snapshot(w))).toBe(JSON.stringify(snapshot(twin)));
  });
  it('annotates only readable events', () => {
    expect(annotate({ type: 'yield', tick: 1, carId: 3, otherCarId: 4 })).toBe('#3 yields to #4');
    expect(annotate({ type: 'exit', tick: 1, carId: 3 })).toBeNull();
  });
  it('both panes stay on one seed with scripted cars cleared on the left', () => {
    const s = new Session(sceneConfig(scene2), scene2.seed!);
    expect(s.panes.without.world.seed).toBe(s.panes.with.world.seed);
    expect(s.panes.without.world.config.spawnSchedule!.every(e => !e.connected)).toBe(true);
    expect(s.panes.with.world.config.spawnSchedule!.every(e => e.connected)).toBe(true);
  });
});

describe('guided tour', () => {
  it('uses the 7 scenes of tour.ts unchanged', () => {
    expect(TOUR_SCENES.map(t => t.scenario)).toEqual(TOUR);
    expect(TOUR_SCENES).toHaveLength(7);
    expect(TOUR_SCENES[4]!.scenario.seed).toBe(7);
    expect(TOUR_SCENES[4]!.scenario.config.lossPct).toBe(90);
    expect(TOUR_SCENES[5]!.scenario.config.latencyMs).toBe(800);
  });
  it('navigates: Back on scene 1 stays, Next on scene 7 finishes, Skip ends', () => {
    let t = startTour();
    expect(tourBack(t).index).toBe(0);
    t = tourNext(tourNext(t));
    expect(t.index).toBe(2);
    expect(tourBack(t).index).toBe(1);
    for (let i = 0; i < 4; i++) t = tourNext(t);
    expect(t).toEqual({ active: true, index: 6 });
    expect(tourNext(t)).toEqual(TOUR_IDLE);
    expect(tourSkip()).toEqual(TOUR_IDLE);
    expect(tourNext(TOUR_IDLE)).toEqual(TOUR_IDLE);
  });
  it('every caption is at most 2 sentences, and scenes 2 to 6 say "In this run"', () => {
    for (const [i, s] of TOUR_SCENES.entries()) {
      expect(sentenceCount(s.caption), s.title).toBeLessThanOrEqual(2);
      if (i >= 1 && i <= 5) expect(s.caption, s.title).toContain('In this run');
    }
  });
  it('captions never promise that loss or latency cause crashes, and name no brands', () => {
    for (const i of [4, 5]) expect(TOUR_SCENES[i]!.caption).toMatch(/not a rule/);
    for (const s of TOUR_SCENES) expect(s.caption).not.toMatch(/\balways\b|\bcauses?\b|\bresults?\b/i);
  });
  it('focus trap wraps in both directions', () => {
    expect(trapFocus(4, 3, false)).toBe(0);
    expect(trapFocus(4, 0, true)).toBe(3);
    expect(trapFocus(4, -1, false)).toBe(0);
    expect(trapFocus(0, 0, false)).toBe(-1);
  });
});
