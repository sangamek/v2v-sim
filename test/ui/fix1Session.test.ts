import { describe, expect, it } from 'vitest';
import { events } from '../../src/core/index.js';
import { DEFAULT_CONFIG } from '../../src/ui/config.js';
import { REPLAY_SPEED, Replay } from '../../src/ui/replay.js';
import { Session } from '../../src/ui/session.js';
import { TOUR_SCENES, sceneConfig } from '../../src/ui/tourScenes.js';

/** These cases were found with 50% connected, the default before V2V-33 item 7; they keep that share. */
const HALF = { ...DEFAULT_CONFIG, connectedPct: 50 };

/** Half the cars connected (HALF), seed 5: both panes crash on tick 137. Seed 2: only the right pane crashes (tick 553). */
const runToStop = (s: Session, max = 2400): Session => {
  for (let i = 0; i < max && !s.collision; i++) s.advance(1);
  return s;
};
const dump = (s: Session): string => JSON.stringify([s.panes.without.world, s.panes.with.world]);
const finish = (r: Replay): void => { for (let i = 0; i < 40000 && r.active; i++) r.advance(1 / 60); };

describe('F3 both panes crash on the same tick', () => {
  it('records both panes, not only the first', () => {
    const s = runToStop(new Session(HALF, 5));
    expect(s.collision?.panes).toEqual(['without', 'with']);
    expect(s.collision?.tick).toBe(137);
    expect(s.counters('without').collisions.total).toBe(1);
    expect(s.counters('with').collisions.total).toBe(1);
  });
});

describe('C1 wiring', () => {
  it('stops on the right pane when only it crashes, at exactly the collision tick', () => {
    const s = runToStop(new Session(HALF, 2));
    expect(s.collision).toMatchObject({ panes: ['with'], pane: 'with', tick: 553 });
    expect(s.tick).toBe(554); // the world stands one tick after the collision tick
    const hit = events(s.panes.with.world, 553).filter(e => e.type === 'collision' && e.tick === 553);
    expect(hit).toHaveLength(1);
    const before = new Session(HALF, 2); before.advance(553);
    expect(before.counters('with').collisions.total).toBe(0); // one tick earlier there was no collision
  });
  it('replays at 0.25x: one real second is 5 ticks', () => {
    expect(REPLAY_SPEED).toBe(0.25);
    const s = runToStop(new Session(HALF, 2)), r = new Replay(s);
    r.start();
    const t0 = s.panes.with.world.tick;
    for (let i = 0; i < 4; i++) r.advance(0.25); // frames are clamped to 0.25 s
    expect(s.panes.with.world.tick - t0).toBe(5);
  });
  it('restores both panes to the same earlier tick when a replay starts, and back to both on finish', () => {
    const s = runToStop(new Session(HALF, 2)), before = dump(s), r = new Replay(s);
    r.start();
    expect(s.panes.without.world.tick).toBe(s.panes.with.world.tick);
    expect(s.panes.without.world.tick).toBeLessThan(s.collision!.tick - 50);
    finish(r);
    expect(dump(s)).toBe(before);
  });
  it('a collision before 3 s replays from tick 0 and returns to the paused state', () => {
    const s = new Session(HALF, 2);
    s.advance(30);
    s.collision = { panes: ['with'], pane: 'with', tick: 29, hits: {} }; // a collision inside the first 3 s
    const before = dump(s), r = new Replay(s);
    expect(r.start()).toBe(true);
    expect(s.panes.with.world.tick).toBe(0);
    finish(r);
    expect(dump(s)).toBe(before);
  });
  it('finish() straight after start() puts back the exact paused state', () => {
    const s = runToStop(new Session(HALF, 2)), before = dump(s), r = new Replay(s);
    r.start(); r.advance(0.5); r.finish();
    expect(r.active).toBe(false);
    expect(dump(s)).toBe(before);
  });
});

describe('C4 trace, C7 cancel, C9 radio', () => {
  const crash = (): Session => {
    const sc = TOUR_SCENES[5]!.scenario; // scene 6: dense traffic, right-pane crash
    return runToStop(new Session(sceneConfig(sc), sc.seed!));
  };
  it('the trace lists only events about the colliding cars, and ends with the collision', () => {
    const s = crash(), r = new Replay(s);
    expect(s.collision?.panes).toContain('with');
    const hit = events(s.panes.with.world, s.collision!.tick).find(e => e.type === 'collision')!;
    const ids = hit.type === 'collision' ? [hit.carA, hit.carB] : [];
    r.start(); finish(r);
    expect(r.trace.length).toBeGreaterThan(0);
    expect(r.trace.some(l => l.text.startsWith('COLLISION'))).toBe(true);
    for (const l of r.trace) expect(ids.some(id => l.text.includes(`#${id}`)), l.text).toBe(true);
  });
  it('cancel() empties the trace', () => {
    const s = crash(), r = new Replay(s);
    r.start(); r.advance(2);
    r.cancel();
    expect(r.trace).toEqual([]);
  });
  it('the radio log is the same after a replay as before it', () => {
    const s = runToStop(new Session(HALF, 5)), r = new Replay(s);
    const before = JSON.stringify(s.radio.recent());
    expect(before.length).toBeGreaterThan(2);
    r.start(); finish(r);
    expect(JSON.stringify(s.radio.recent())).toBe(before);
  });
});
