import { describe, expect, it } from 'vitest';
import { createWorld, step, type SimEvent, type World } from '../../src/core/index.js';
import { CONE_FILL, drawDemoUnder, type Ctx } from '../../src/ui/demoDraw.js';
import { buildDemoFrame } from '../../src/ui/demoFrame.js';
import { Announcer, collisionMessage } from '../../src/ui/demoState.js';
import { DEFAULT_CONFIG } from '../../src/ui/config.js';
import { MAX_MARKERS, PULSE_TICKS, radioMarkers } from '../../src/ui/radioViz.js';
import { Replay } from '../../src/ui/replay.js';
import { Session } from '../../src/ui/session.js';
import { TOUR_IDLE, TOUR_SCENES, resetPlan, sceneConfig, startTour } from '../../src/ui/tourScenes.js';

/** These cases were found with 50% connected, the default before V2V-33 item 7; they keep that share. */
const HALF = { ...DEFAULT_CONFIG, connectedPct: 50 };

const raw = (g: Record<string, unknown>): string => Object.values(g)[0] as string;
const demoSrc = raw(import.meta.glob('../../src/ui/demo.ts', { eager: true, query: '?raw', import: 'default' }));
const replaySrc = raw(import.meta.glob('../../src/ui/replay.ts', { eager: true, query: '?raw', import: 'default' }));
const mainSrc = raw(import.meta.glob('../../src/ui/main.ts', { eager: true, query: '?raw', import: 'default' }));

const crossing = (): World => {
  const w = createWorld({ connectedPct: 100, lossPct: 0, latencyMs: 0, densityPerMin: 2, sensorRangeM: 25,
    spawnSchedule: [{ tick: 0, approach: 'E', route: 'straight', connected: true, speed: 11 },
      { tick: 6, approach: 'N', route: 'straight', connected: true, speed: 11 }] }, 1);
  for (let i = 0; i < 70; i++) step(w);
  return w;
};

/** Records the fill and stroke style current at each fill() and stroke() call. */
function recorder(): { ctx: Ctx; fills: unknown[]; strokes: unknown[] } {
  const fills: unknown[] = [], strokes: unknown[] = [];
  const state = { fillStyle: '' as string | object, strokeStyle: '' as string | object, lineWidth: 1, globalAlpha: 1,
    font: '', textAlign: '', textBaseline: '' };
  const noop = (): void => undefined;
  const ctx: Ctx = Object.assign(state, {
    fillRect: noop, strokeRect: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
    setLineDash: noop, fillText: noop, roundRect: noop, measureText: () => ({ width: 50 }),
    fill: () => { fills.push(state.fillStyle); }, stroke: () => { strokes.push(state.strokeStyle); },
  });
  return { ctx, fills, strokes };
}

describe('R1 sensor cone stays translucent', () => {
  it('the cone is filled with the translucent colour even when the range cue is drawn first', () => {
    const w = crossing(), car = w.cars[0]!;
    const frame = buildDemoFrame(w, { showRadio: true, radioEvents: [], reducedMotion: false, hoverId: car.id });
    expect(frame.hover?.coversView).toBe(true);
    const rec = recorder();
    drawDemoUnder(rec.ctx, { scale: 5, cx: 300, cy: 300 }, { ...frame, pulses: [], dots: [], badges: [] });
    expect(rec.fills).toEqual([CONE_FILL]);
    expect(CONE_FILL).toMatch(/^rgba\(.*0\.16\)$/);
  });
});

describe('R2 radio sample is stable from tick to tick', () => {
  const pos = new Map([[1, { x: 0, y: 0 }], [2, { x: 10, y: 0 }]]);
  /** 200 deliveries per tick, each its own message, so the 10-tick window holds 2000. */
  const log = (tick: number): SimEvent[] => Array.from({ length: 2000 }, (_, i): SimEvent => {
    const t = tick - 9 + Math.floor(i / 200);
    return { type: 'msgDelivered', tick: t, sender: 1, receiver: 2, messageSeq: t * 200 + (i % 200) };
  });
  const chosen = (tick: number): Map<string, number> =>
    new Map(radioMarkers(log(tick), pos, tick, false).pulses.map(p => [p.id, p.progress]));
  it('a chosen marker that is still alive stays chosen on the next tick, and ages still span young and old', () => {
    let kept = 0, alive = 0;
    for (let t = 100; t < 130; t++) {
      const now = chosen(t), next = chosen(t + 1);
      for (const [id, progress] of now) {
        if (progress + 1 / PULSE_TICKS < 1) { alive++; if (next.has(id)) kept++; } // alive next tick
      }
    }
    expect(alive).toBeGreaterThan(1000);
    expect(kept / alive).toBeGreaterThan(0.8);
    const ages = [...chosen(120).values()];
    expect(ages.length).toBeLessThanOrEqual(MAX_MARKERS);
    expect(Math.min(...ages)).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(Math.max(...ages)).toBeGreaterThanOrEqual(0.8 - 1e-9);
  });
});

describe('R3 every collision is announced', () => {
  it('two collisions in the same pane at the same time read differently, and a reset drops the queue', () => {
    const a = collisionMessage(['without'], 137, 1), b = collisionMessage(['without'], 137, 2);
    expect(a).not.toBe(b);
    const q = new Announcer();
    q.say(a); q.say(b);
    expect([q.next(0), q.next(1000)]).toEqual([a, b]);
    q.say('old'); q.clear();
    expect(q.next(5000)).toBeNull();
  });
  it('demo.clear empties the announcer', () => {
    expect(demoSrc).toMatch(/clear\(\): void \{[^}]*this\.announcer\.clear\(\)/);
  });
});

describe('R4 the per-frame refresh touches only the Play label', () => {
  it('afterFrame calls syncPlay and not syncTour', () => {
    const body = demoSrc.slice(demoSrc.indexOf('afterFrame('), demoSrc.indexOf('/** Reset or tour change'));
    expect(body).toContain('this.syncPlay()');
    expect(body).not.toContain('this.syncTour()');
  });
});

describe('R5 stop and frame outputs', () => {
  it('one advance(2400) stops on the collision tick, not later', () => {
    const s = new Session(HALF, 2);
    s.advance(2400);
    expect(s.collision?.tick).toBe(553);
    expect(s.tick).toBe(554);
  });
  it('the frame carries yield badges, radio only on the right pane, hover ranges and reduced-motion markers', () => {
    const w = crossing(), [a, b] = [w.cars[0]!, w.cars[1]!];
    w.v2v.yieldingTo = { [String(a.id)]: b.id };
    const ev: SimEvent[] = [{ type: 'msgDelivered', tick: w.tick, sender: a.id, receiver: b.id, messageSeq: 1 }];
    const base = { radioEvents: ev, hoverId: a.id };
    const on = buildDemoFrame(w, { ...base, showRadio: true, reducedMotion: false });
    expect(on.badges.map(x => x.text)).toEqual([`Yielding to #${b.id}`]);
    expect(on.pulses).toHaveLength(1);
    expect(on.pulses[0]!.isStatic).toBe(false);
    expect(on.hover).toMatchObject({ carId: a.id, radioRangeM: 150, sensorRangeM: 25 });
    const left = buildDemoFrame(w, { ...base, showRadio: false, reducedMotion: false });
    expect(left.pulses).toEqual([]); expect(left.hover).toBeNull();
    expect(left.badges).toHaveLength(1); // badges are not radio, so they show on both panes
    expect(buildDemoFrame(w, { ...base, showRadio: true, reducedMotion: true }).pulses[0]!.isStatic).toBe(true);
  });
});

describe('R6 to R9', () => {
  it('R7: the trace holds only the crashing pane (scene 3, left pane crash)', () => {
    const sc = TOUR_SCENES[2]!.scenario, s = new Session(sceneConfig(sc), sc.seed!);
    for (let i = 0; i < 2400 && !s.collision; i++) s.advance(1);
    expect(s.collision?.panes).toEqual(['without']);
    const r = new Replay(s); r.start();
    for (let i = 0; i < 40000 && r.active; i++) r.advance(1 / 60);
    expect(r.trace.length).toBeGreaterThan(0);
    expect(r.trace.every(l => l.pane === 'without')).toBe(true);
  });
  it('R8: reset during the tour also writes the scene settings back to the sliders', () => {
    const plan = resetPlan({ ...startTour(), index: 3 }, () => DEFAULT_CONFIG, 1);
    expect(plan.writeSliders).toBe(true);
    expect(resetPlan(TOUR_IDLE, () => DEFAULT_CONFIG, 1).writeSliders).toBe(false);
    expect(mainSrc).toContain('readConfig.write(plan.config)');
  });
  it('R9: no unused PANE_TITLES import in demo.ts; annotate keeps its doc comment', () => {
    expect(demoSrc).not.toContain('PANE_TITLES');
    expect(replaySrc).toMatch(/\/\*\* Plain-English annotation[^\n]*\*\/\nexport function annotate/);
  });
});
