import { describe, expect, it } from 'vitest';
import { createWorld, step, snapshot, type SimEvent, type World } from '../../src/core/index.js';
import { clampBadge } from '../../src/ui/badgeLayout.js';
import { CAR_LENGTH_M, CAR_WIDTH_M, LIGHTS, PAINTS, SHAPES, styleFor } from '../../src/ui/carStyle.js';
import { buildDemoFrame } from '../../src/ui/demoFrame.js';
import { Announcer, CollisionTracker, collisionMessage, focusFallback, playLabel } from '../../src/ui/demoState.js';
import {
  SENSOR_HALF_FOV_RAD, hoverGeometry, radioMarkers, ringCoversView, sample, PULSE_TICKS,
} from '../../src/ui/radioViz.js';
import { TOUR_SCENES, resetPlan, sceneConfig, startTour, TOUR_IDLE } from '../../src/ui/tourScenes.js';
import { DEFAULT_CONFIG } from '../../src/ui/config.js';

const raw = (glob: Record<string, unknown>): string => Object.values(glob)[0] as string;
const paneSrc = raw(import.meta.glob('../../src/ui/paneCanvas.ts', { eager: true, query: '?raw', import: 'default' }));
const demoSrc = raw(import.meta.glob('../../src/ui/demo.ts', { eager: true, query: '?raw', import: 'default' }));
const historySrc = raw(import.meta.glob('../../src/ui/history.ts', { eager: true, query: '?raw', import: 'default' }));
const replaySrc = raw(import.meta.glob('../../src/ui/replay.ts', { eager: true, query: '?raw', import: 'default' }));
const html = raw(import.meta.glob('../../index.html', { eager: true, query: '?raw', import: 'default' }));
const css = raw(import.meta.glob('../../src/ui/style.css', { eager: true, query: '?raw', import: 'default' }));

const crossing = (): World => {
  const w = createWorld({ connectedPct: 100, lossPct: 0, latencyMs: 0, densityPerMin: 2, sensorRangeM: 25,
    spawnSchedule: [{ tick: 0, approach: 'E', route: 'straight', connected: true, speed: 11 },
      { tick: 6, approach: 'N', route: 'straight', connected: true, speed: 11 }] }, 1);
  for (let i = 0; i < 70; i++) step(w);
  return w;
};

describe('F1 tour Play label', () => {
  it('shows Play when paused and Pause when running', () => {
    expect(playLabel(true)).toBe('Play');
    expect(playLabel(false)).toBe('Pause');
  });
  it('afterFrame re-syncs the dialog every frame, and scene 5 tells the user to press Play', () => {
    expect(demoSrc).toMatch(/afterFrame[\s\S]*?if \(this\.tour\.active\) this\.syncPlay\(\)/);
    expect(TOUR_SCENES[4]!.caption).toContain('press Play');
  });
});

describe('F2 replay end', () => {
  it('reports a stop once: a replay leaves the stop in place and it is not announced again', () => {
    const t = new CollisionTracker();
    const stop = { panes: ['without' as const], pane: 'without' as const, tick: 99, hits: {} };
    expect(t.observe(stop)).toEqual(['without']);
    expect(t.observe(stop)).toEqual([]); // frames during and after a replay
    expect(t.observe(null)).toEqual([]);
    expect(t.observe({ ...stop, tick: 150 })).toEqual(['without']); // a genuinely new collision
  });
  it('announcements queue, run at most one per second and keep "Replay finished"', () => {
    const a = new Announcer();
    a.say('Collision.'); a.say('Replay finished.');
    expect(a.next(0)).toBe('Collision.');
    expect(a.next(500)).toBeNull();
    expect(a.next(1000)).toBe('Replay finished.');
    expect(a.next(5000)).toBeNull();
  });
  it('drops an immediate repeat of the same words instead of stalling the queue', () => {
    const a = new Announcer();
    a.say('X'); a.say('X'); a.say('Y');
    expect([a.next(0), a.next(1000)]).toEqual(['X', 'Y']);
  });
});

describe('F3 same-tick crashes', () => {
  it('the collision message names every pane that crashed', () => {
    expect(collisionMessage(['without'], 100, 1)).toBe('Collision 1 at 0:05 in the Without V2V pane. The simulation is paused.');
    expect(collisionMessage(['without', 'with'], 100, 1)).toContain('Without V2V and With V2V panes');
  });
  it('the tracker hands back both panes', () => {
    const stop = { panes: ['without' as const, 'with' as const], pane: 'without' as const, tick: 5, hits: {} };
    expect(new CollisionTracker().observe(stop)).toEqual(['without', 'with']);
  });
});

describe('F4 marker cap keeps the whole age range', () => {
  const burst = (): SimEvent[] => Array.from({ length: 2000 }, (_, i): SimEvent => ({
    type: 'msgDelivered', tick: 100 + Math.floor(i / 200), sender: 1, receiver: 2, messageSeq: i }));
  const pos = new Map([[1, { x: 0, y: 0 }], [2, { x: 10, y: 0 }]]);
  it('a capped input still spans young and old pulses, and is deterministic', () => {
    const run = () => radioMarkers(burst(), pos, 109, false).pulses.map(p => p.progress);
    const p = run();
    expect(p.length).toBeLessThanOrEqual(120);
    expect(Math.min(...p)).toBe(0);
    expect(Math.max(...p)).toBeGreaterThanOrEqual(0.8 - 1e-9);
    expect(run()).toEqual(p);
    expect(PULSE_TICKS).toBe(10);
  });
  it('lost dots also keep the faint and the fresh ones', () => {
    const lost = burst().map(e => ({ ...e, type: 'msgLost', reason: 'loss' }) as unknown as SimEvent);
    const a = radioMarkers(lost, pos, 109, false).dots.map(d => d.alpha);
    expect(Math.max(...a)).toBe(1); expect(Math.min(...a)).toBeLessThanOrEqual(0.2 + 1e-9);
  });
  it('sample keeps short lists whole and keeps the smallest keys of long ones', () => {
    expect(sample([1, 2, 3], 5, n => n)).toEqual([1, 2, 3]);
    expect(sample([5, 1, 7, 2, 9, 3], 3, n => n)).toEqual([1, 2, 3]); // the smallest keys, in list order
    expect(sample([5, 1, 7, 2, 9, 3], 3, n => n)).toEqual(sample([5, 1, 7, 2, 9, 3], 3, n => n));
  });
});

describe('F5 radio range stays visible', () => {
  it('flags a ring that contains the whole 120 m view, and not a small one', () => {
    expect(ringCoversView({ x: 0, y: 0 }, 150)).toBe(true);
    expect(ringCoversView({ x: 0, y: 0 }, 50)).toBe(false);
    expect(ringCoversView({ x: 58, y: 58 }, 150)).toBe(false); // the far corner is 164 m away
  });
  it('the frame carries the cue for a hovered car', () => {
    const w = crossing(), car = w.cars[0]!;
    const f = buildDemoFrame(w, { showRadio: true, radioEvents: [], reducedMotion: false, hoverId: car.id });
    expect(f.hover?.coversView).toBe(true);
  });
});

describe('F6 badges stay inside the canvas', () => {
  it('clamps a badge on every edge', () => {
    expect(clampBadge(-30, 50, 80, 17, 400, 400)).toEqual({ x: 4, y: 50 });
    expect(clampBadge(390, 50, 80, 17, 400, 400).x).toBe(400 - 80 - 4);
    expect(clampBadge(100, -10, 80, 17, 400, 400).y).toBe(4);
    expect(clampBadge(100, 500, 80, 17, 400, 400).y).toBe(400 - 17 - 4);
    expect(clampBadge(100, 100, 80, 17, 400, 400)).toEqual({ x: 100, y: 100 });
  });
});

describe('C1 pinned constants and frame purity', () => {
  it('footprint is 4.5 x 1.8 m and the sensor half field of view is 60 degrees', () => {
    expect(CAR_LENGTH_M).toBe(4.5); expect(CAR_WIDTH_M).toBe(1.8);
    expect(SENSOR_HALF_FOV_RAD).toBeCloseTo(Math.PI / 3, 12);
  });
  it('building the demo frame (tints, badges, radio, hover) never changes the world', () => {
    const w = crossing(), before = JSON.stringify(snapshot(w));
    const ev: SimEvent[] = [{ type: 'msgDelivered', tick: w.tick, sender: 1, receiver: 2, messageSeq: 1 }];
    for (let i = 0; i < 3; i++) {
      buildDemoFrame(w, { showRadio: true, radioEvents: ev, reducedMotion: i === 1, hoverId: 1, selectedId: 2 });
    }
    expect(JSON.stringify(snapshot(w))).toBe(before);
  });
});

describe('C2 focus fallback', () => {
  const items = [{ id: 'tour-back', hidden: false, disabled: true }, { id: 'tour-next', hidden: false, disabled: false },
    { id: 'tour-play', hidden: false, disabled: false }, { id: 'tour-replay', hidden: true, disabled: false },
    { id: 'tour-skip', hidden: false, disabled: false }];
  it('moves focus off a disabled or hidden button, or when focus fell to the body', () => {
    expect(focusFallback('tour-back', items)).toBe('tour-next');
    expect(focusFallback('tour-replay', items)).toBe('tour-next');
    expect(focusFallback(null, items)).toBe('tour-next');
  });
  it('leaves usable focus and focus outside the dialog alone, and falls to Play if Next is unusable', () => {
    expect(focusFallback('tour-play', items)).toBeNull();
    expect(focusFallback('', items)).toBeNull();
    expect(focusFallback('tour-back', items.map(i => (i.id === 'tour-next' ? { ...i, disabled: true } : i)))).toBe('tour-play');
  });
});

describe('C3 lights, C5 paint', () => {
  it('every light disc, braking or not, is inside the footprint', () => {
    for (const r of [LIGHTS.headR, LIGHTS.tailR, LIGHTS.tailBrakeR]) {
      const x = r === LIGHTS.headR ? LIGHTS.headX : LIGHTS.tailX;
      expect(Math.abs(x) + r).toBeLessThanOrEqual(CAR_LENGTH_M / 2);
      expect(LIGHTS.y + r).toBeLessThanOrEqual(CAR_WIDTH_M / 2);
    }
  });
  it('paint varies independently of shape: every shape meets several paints and every paint appears', () => {
    const pairs = new Set<string>(), ids = Array.from({ length: 200 }, (_, i) => i + 1);
    for (const id of ids) pairs.add(`${styleFor(id).shape.name}|${styleFor(id).paint.name}`);
    expect(pairs.size).toBeGreaterThan(SHAPES.length * 3);
    const names = new Set(ids.map(id => styleFor(id).paint.name));
    for (const p of PAINTS) expect(names.has(p.name), p.name).toBe(true);
  });
});

describe('C6 captions, C8 reset, C11 cone, C14 hover', () => {
  it('scene 7 describes its true settings and says to finish the tour first; scene 6 points at the inspector', () => {
    expect(TOUR_SCENES[6]!.caption).toContain('Finish the tour');
    expect(TOUR_SCENES[6]!.caption).not.toMatch(/default/i);
    expect(TOUR_SCENES[5]!.watchText).toContain('inspector');
  });
  it('reset during the tour reloads the current scene (config and seed); otherwise sliders and default seed', () => {
    const t = { ...startTour(), index: 1 };
    const plan = resetPlan(t, () => DEFAULT_CONFIG, 20260101);
    expect(plan.seed).toBe(TOUR_SCENES[1]!.scenario.seed);
    expect(plan.config).toEqual(sceneConfig(TOUR_SCENES[1]!.scenario));
    expect(resetPlan(TOUR_IDLE, () => DEFAULT_CONFIG, 20260101)).toEqual({ config: DEFAULT_CONFIG, seed: 20260101, writeSliders: false });
  });
  it('the sensor cone starts at the front bumper, 2.25 m ahead of the car centre', () => {
    const g = hoverGeometry({ x: 1, y: 2 }, Math.PI / 2, 30);
    expect(g.coneOrigin.x).toBeCloseTo(1); expect(g.coneOrigin.y).toBeCloseTo(4.25);
  });
  it('a stale hover id falls back to the selected car', () => {
    const w = crossing(), id = w.cars[0]!.id;
    const f = buildDemoFrame(w, { showRadio: true, radioEvents: [], reducedMotion: false, hoverId: 9999, selectedId: id });
    expect(f.hover?.carId).toBe(id);
    expect(buildDemoFrame(w, { showRadio: true, radioEvents: [], reducedMotion: false, hoverId: 9999 }).hover).toBeNull();
  });
});

describe('C10, C13, C15, C16 markup and source checks', () => {
  it('badges are drawn after the cars', () => {
    expect(paneSrc.indexOf('drawDemoBadges(ctx')).toBeGreaterThan(paneSrc.indexOf('drawCar(ctx'));
  });
  it('dead members are gone', () => {
    expect(demoSrc).not.toMatch(/seed: number/); expect(demoSrc).not.toMatch(/get tourActive/);
    expect(historySrc).not.toMatch(/clear\(\)/); expect(historySrc).not.toMatch(/reset\(\)/);
    expect(replaySrc).not.toMatch(/\/ 20\)/);
  });
  it('the trace card opens near the top, scrolls into view on replay start, and has room for two-digit numbers', () => {
    expect(html.indexOf('id="trace-card"')).toBeLessThan(html.indexOf('id="sliders"'));
    expect(demoSrc).toMatch(/trace-card'\)\.scrollIntoView/);
    expect(css).toMatch(/#trace \{[^}]*padding-left:\s*(?:3\d|[4-9]\d)px/);
  });
  it('declares an inline favicon so the browser does not request /favicon.ico', () => {
    expect(html).toMatch(/<link rel="icon" href="data:/);
  });
});
