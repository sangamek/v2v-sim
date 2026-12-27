import { describe, expect, it } from 'vitest';
import { cars, counters, createWorld, events, restore, snapshot, step, tick, type SimConfig, type World } from '../src/core/index.js';
import { random } from '../src/core/rng.js';
import { makeRoute, routePose } from '../src/core/routes.js';
import { edgePoint, tileAt } from '../src/core/geometry.js';
import { footprintDistance, outcomesStep, overlaps, type Rect } from '../src/core/outcomes.js';
import { advanceSpeed, followingTargetSpeed, laneProgress, movementStep, sameLeg } from '../src/core/movement.js';
import { addEvent } from '../src/core/events.js';

const config = (extra: Partial<SimConfig> = {}): SimConfig => ({ connectedPct: 60, lossPct: 0, latencyMs: 0, densityPerMin: 30, sensorRangeM: 30, ...extra });
const run = (seed: number, conf = config({ densityPerMin: 2 }), count = 2400): { history: unknown[]; counters: unknown } => {
  const w = createWorld(conf, seed), history = [];
  for (let i = 0; i < count; i++) { step(w); history.push(events(w, tick(w) - 1)); }
  return { history, counters: counters(w) };
};

describe('1 determinism', () => {
  it('replays full event history and counters byte-for-byte and separates seeds', () => {
    const a = run(123), b = run(123), c = run(124);
    expect(JSON.stringify(a) === JSON.stringify(b)).toBe(true);
    expect(JSON.stringify(a.history) !== JSON.stringify(c.history)).toBe(true);
  }, 120000);
});

describe('2 counter keyed randomness', () => {
  it('is independent of call order and connectedPct changes neither arrivals nor routes, while coupling flags monotonically', () => {
    const keyDraw = random(44, 'route', 2, 109); random(44, 'jitter', 1); random(44, 'spawn', 500, 8);
    expect(random(44, 'route', 2, 109)).toBe(keyDraw);
    const low = run(9, config({ connectedPct: 60, densityPerMin: 2 }), 2400), high = run(9, config({ connectedPct: 80, densityPerMin: 2 }), 2400);
    const spawns = (history: unknown[]) => history.flatMap((batch: any) => batch).filter((e: any) => e.type === 'spawn').map((e: any) => [e.tick, e.approach, e.route]);
    expect(spawns(low.history)).toEqual(spawns(high.history));
    const l = createWorld(config({ connectedPct: 60, densityPerMin: 2 }), 18), h = createWorld(config({ connectedPct: 80, densityPerMin: 2 }), 18);
    for (let i = 0; i < 1000; i++) { step(l); step(h); }
    const connectedHigh = new Set(cars(h).filter(c => c.connected).map(c => c.id));
    expect(cars(l).filter(c => c.connected).every(c => connectedHigh.has(c.id))).toBe(true);
  }, 120000);
});

describe('3 snapshots', () => {
  it('clones cleanly, replays exactly, and isolates later mutations', () => {
    const original = createWorld(config({ densityPerMin: 2 }), 72);
    for (let i = 0; i < 450; i++) step(original);
    const saved = snapshot(original), cloned = structuredClone(saved), resumed = restore(saved);
    expect(JSON.stringify(cloned)).toBe(JSON.stringify(saved));
    for (let i = 0; i < 360; i++) { step(original); step(resumed); }
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(original));
    resumed.cars.push({ id: 9999, approach: 'N', route: 'straight', connected: false, s: 0, speed: 0, braking: false, spawnedTick: 0, startS: 0, freeFlowTime: 0, wreckUntil: null });
    expect(original.cars.some(c => c.id === 9999)).toBe(false);
  }, 120000);
});

describe('4 thresholds and config bounds', () => {
  it('uses strict 1 m near-miss and SAT edge-touch convention', () => {
    const a: Rect = { x: 0, y: 0, heading: 0, length: 4.5, width: 1.8 };
    const gapRect = (gap: number): Rect => ({ ...a, x: 4.5 + gap });
    expect(footprintDistance(a, gapRect(1.001))).toBeCloseTo(1.001, 8);
    expect(footprintDistance(a, gapRect(1))).toBe(1);
    expect(footprintDistance(a, gapRect(0.999))).toBeCloseTo(0.999, 8);
    expect(overlaps(a, gapRect(0))).toBe(false); // Touching edges do not overlap.
    expect(overlaps(a, gapRect(-0.000001))).toBe(true);
    const nearWorld = (separation: number): World => {
      const w = createWorld(config({ spawnSchedule: [] }), 4);
      w.cars = [car(1, 20), car(2, 20 + 4.5 + separation)]; w.nextId = 3; return w;
    };
    const under = nearWorld(0.999); outcomesStep(under);
    expect(under.activeNear).toEqual(['1:2']); expect(under.collisionCounts.total).toBe(0);
    under.cars[1]!.s += 0.201; outcomesStep(under); expect(under.nearMisses).toBe(1);
    const at = nearWorld(1); outcomesStep(at); expect(at.nearMisses).toBe(0);
    expect(at.activeNear).toEqual([]);
    const over = nearWorld(1.001); outcomesStep(over); expect(over.nearMisses).toBe(0);
    expect(over.activeNear).toEqual([]);
  });
  it('draws nonzero Poisson first arrivals independently for each seed', () => {
    const arrivals = [11, 12, 13, 14].map(seed => createWorld(config({ densityPerMin: 2 }), seed).nextArrival);
    expect(arrivals.flat().every(value => value > 0)).toBe(true);
    expect(new Set(arrivals.map(value => value[0])).size).toBeGreaterThan(1);
  });
  it('removes wrecks after exactly 40 ticks and excludes them from throughput', () => {
    const w = createWorld(config({ spawnSchedule: [] }), 1);
    w.cars = [car(1, 0), car(2, 0)]; w.nextId = 3;
    outcomesStep(w);
    expect(w.cars.every(c => c.wreckUntil === 40)).toBe(true);
    w.tick = 39; outcomesStep(w); expect(w.cars).toHaveLength(2);
    w.tick = 40; outcomesStep(w); expect(w.cars).toHaveLength(0);
    expect(counters(w).exited).toBe(0);
  });
  it('applies a 2 m standstill gap plus 1 s headway and acceleration/deceleration limits', () => {
    expect(followingTargetSpeed(16.499, 10, 11)).toBeCloseTo(9.9105573, 7);
    expect(followingTargetSpeed(16.5, 10, 11)).toBe(10);
    expect(followingTargetSpeed(16.501, 10, 11)).toBeCloseTo(10.0894427, 7);
    expect(followingTargetSpeed(6.499, 0, 11)).toBe(0);
    expect(followingTargetSpeed(6.5, 0, 11)).toBe(0);
    expect(followingTargetSpeed(6.501, 0, 11)).toBeCloseTo(0.0894427, 7);
    expect(advanceSpeed(0, 0.124)).toBeCloseTo(0.124, 10);
    expect(advanceSpeed(0, 0.125)).toBeCloseTo(0.125, 10);
    expect(advanceSpeed(0, 0.126)).toBeCloseTo(0.125, 10);
    expect(advanceSpeed(1, 11)).toBeCloseTo(1.125, 10);
    expect(advanceSpeed(5, 0)).toBeCloseTo(4.8, 10);
    const atMaxDecel = 6.5 + 25 / 14;
    expect(advanceSpeed(5, 0, atMaxDecel - 0.001)).toBeCloseTo(4.65, 8);
    expect(advanceSpeed(5, 0, atMaxDecel)).toBeCloseTo(4.65, 8);
    expect(advanceSpeed(5, 0, atMaxDecel + 0.001)).toBeCloseTo(4.650196, 6);
    expect(advanceSpeed(5, 0, 9.624)).toBeCloseTo(4.799936, 6);
    expect(advanceSpeed(5, 0, 9.625)).toBeCloseTo(4.8, 10);
    expect(advanceSpeed(5, 0, 9.626)).toBeCloseTo(4.8, 10);
  });
  it('honors turn speed caps and the 10 s event ring boundary', () => {
    const right = createWorld(config({ spawnSchedule: [{ tick: 0, approach: 'N', route: 'right', connected: false, speed: 11 }] }), 2);
    const left = createWorld(config({ spawnSchedule: [{ tick: 0, approach: 'N', route: 'left', connected: false, speed: 11 }] }), 2);
    const maxima = [0, 0];
    for (let i = 0; i < 1200; i++) {
      step(right); step(left);
      const rc = right.cars[0], lc = left.cars[0];
      if (rc && rc.s >= makeRoute('N', 'right').entryEndS && rc.s < makeRoute('N', 'right').outboundStartS) maxima[0] = Math.max(maxima[0]!, rc.speed);
      if (lc && lc.s >= makeRoute('N', 'left').entryEndS && lc.s < makeRoute('N', 'left').outboundStartS) maxima[1] = Math.max(maxima[1]!, lc.speed);
    }
    expect(maxima[0]).toBeCloseTo(4, 6); expect(maxima[1]).toBeCloseTo(6, 6);
    const w = createWorld(config({ spawnSchedule: [] }), 0);
    for (let i = 0; i <= 201; i++) { w.tick = i; addEvent(w, { type: 'exit', tick: i, carId: i }); }
    w.tick = 201;
    expect(events(w, 0).map(e => e.tick)).toEqual(Array.from({ length: 201 }, (_, i) => i + 1));
  });
  it('accepts each numeric config endpoint and throws just outside every range', () => {
    const bounds = [['connectedPct', 0, 100], ['lossPct', 0, 100], ['latencyMs', 0, 1000], ['densityPerMin', 2, 30], ['sensorRangeM', 10, 60]] as const;
    for (const [field, min, max] of bounds) {
      createWorld(config({ [field]: min }), 0); createWorld(config({ [field]: max }), 0);
      expect(() => createWorld(config({ [field]: min - 0.001 }), 0)).toThrow(field);
      expect(() => createWorld(config({ [field]: max + 0.001 }), 0)).toThrow(field);
      expect(() => createWorld(config({ [field]: Number.NaN }), 0)).toThrow(field);
    }
    const bads = [
      { tick: -1, approach: 'N', route: 'left', connected: true, speed: 0 },
      { tick: 0.5, approach: 'N', route: 'left', connected: true, speed: 0 },
      { tick: 0, approach: 'Q', route: 'left', connected: true, speed: 0 },
      { tick: 0, approach: 'N', route: 'u', connected: true, speed: 0 },
      { tick: 0, approach: 'N', route: 'left', connected: true, speed: 11.01 },
      { tick: 0, approach: 'N', route: 'left', connected: true, speed: -0.01 },
    ];
    for (const entry of bads) expect(() => createWorld(config({ spawnSchedule: [entry as any] }), 0)).toThrow();
    createWorld(config({ spawnSchedule: [{ tick: 0, approach: 'N', route: 'straight', connected: true, speed: 0 }] }), 0);
    createWorld(config({ spawnSchedule: [{ tick: 0, approach: 'N', route: 'straight', connected: true, speed: 11 }] }), 0);
  });
});

describe('5 traffic', () => {
  it('keeps dense same-lane approach flow collision-free', () => {
    const w = createWorld(config({ densityPerMin: 30 }), 31);
    const approachById = new Map<number, string>();
    const routeById = new Map<number, string>();
    for (let i = 0; i < 12000; i++) {
      const prior = new Map(w.cars.map(c => [c.id, { s: c.s, speed: c.speed, wreck: c.wreckUntil }]));
      step(w);
      for (const event of events(w, tick(w) - 1)) if (event.type === 'spawn') { approachById.set(event.carId, event.approach); routeById.set(event.carId, event.route); }
      for (const event of events(w, tick(w) - 1)) if (event.type === 'collision' && approachById.get(event.carA) === approachById.get(event.carB)) {
        const a = w.cars.find(c => c.id === event.carA)!, b = w.cars.find(c => c.id === event.carB)!;
        expect(a.s >= makeRoute(a.approach, a.route).entryEndS || b.s >= makeRoute(b.approach, b.route).entryEndS, JSON.stringify({ tick: tick(w), a: { id: a.id, approach: a.approach, s: a.s, route: a.route, prior: prior.get(a.id) }, b: { id: b.id, approach: b.approach, s: b.s, route: b.route, prior: prior.get(b.id) } })).toBe(true);
      }
      for (const event of events(w, tick(w) - 1)) if (event.type === 'collision') {
        const a = w.cars.find(c => c.id === event.carA)!, b = w.cars.find(c => c.id === event.carB)!;
        const outA = outboundFor(a.approach, routeById.get(a.id) as 'straight' | 'left' | 'right');
        const outB = outboundFor(b.approach, routeById.get(b.id) as 'straight' | 'left' | 'right');
        if (outA === outB && a.s >= makeRoute(a.approach, a.route).outboundStartS && b.s >= makeRoute(b.approach, b.route).outboundStartS) {
          expect(false, `same outbound leg collision at tick ${tick(w)}: ${event.carA}/${event.carB}`).toBe(true);
        }
      }
    }
  }, 120000);
  it('does not blanket-cap a straight follower 40 m behind a left turner', () => {
    const w = createWorld(config({ spawnSchedule: [] }), 8);
    w.cars = [car(1, 40, 'N', 'left', 6), car(2, 0, 'N', 'straight', 11)]; w.nextId = 3;
    movementStep(w);
    expect(w.cars.find(c => c.id === 2)!.speed).toBe(11);
  });
  it('queues blocked scheduled arrivals, later spawns them, and replaces Poisson arrivals', () => {
    const schedule = [0, 0, 1].map(tickNo => ({ tick: tickNo, approach: 'N' as const, route: 'straight' as const, connected: false, speed: 11 }));
    const w = createWorld(config({ spawnSchedule: schedule }), 5);
    step(w); expect(counters(w).spawned).toBe(1); expect(counters(w).backlog).toBe(1);
    const seenSpawns = new Map<number, unknown>();
    for (let i = 0; i < 240; i++) { step(w); for (const e of events(w, tick(w) - 2)) if (e.type === 'spawn') seenSpawns.set(e.carId, e); }
    expect(counters(w).spawned).toBe(3);
    expect(seenSpawns.size).toBe(3);
    expect(counters(createWorld(config({ spawnSchedule: [] }), 5)).spawned).toBe(0);
    const exact = createWorld(config({ spawnSchedule: [
      { tick: 0, approach: 'N', route: 'straight', connected: false, speed: 0 },
      { tick: 5, approach: 'E', route: 'left', connected: true, speed: 0 },
      { tick: 9, approach: 'S', route: 'right', connected: false, speed: 0 },
    ] }), 5);
    const scheduledEvents = new Map<number, number>();
    for (let i = 0; i < 12; i++) { step(exact); for (const e of events(exact, tick(exact) - 1)) if (e.type === 'spawn') scheduledEvents.set(e.carId, e.tick); }
    expect([...scheduledEvents.values()]).toEqual([0, 5, 9]); expect(counters(exact).spawned).toBe(3);
  });
  it('keeps a wreck at the entry blocking scheduled spawning until removal', () => {
    const w = createWorld(config({ spawnSchedule: [{ tick: 0, approach: 'N', route: 'straight', connected: false, speed: 11 }] }), 8);
    w.cars = [{ ...car(99, 5), wreckUntil: 40 }];
    step(w); expect(counters(w).spawned).toBe(0); expect(counters(w).backlog).toBe(1);
    w.tick = 40; step(w); expect(counters(w).spawned).toBe(0); expect(w.cars.some(c => c.id === 99)).toBe(false);
    step(w); expect(counters(w).spawned).toBe(1);
  });
  it('calculates a scheduled 11 m/s car delay from its entry speed', () => {
    const w = createWorld(config({ spawnSchedule: [{ tick: 0, approach: 'N', route: 'straight', connected: false, speed: 11 }] }), 10);
    for (let i = 0; i < 300 && counters(w).exited === 0; i++) step(w);
    expect(counters(w).exited).toBe(1);
    expect(counters(w).meanDelay).toBeGreaterThanOrEqual(0);
    expect(counters(w).meanDelay).toBeLessThanOrEqual(0.05);
  });
});

describe('6 routes', () => {
  it('uses the specified radii, continuous headings, outbound lanes and ordered centerline tiles', () => {
    const routes = (['N', 'E', 'S', 'W'] as const).flatMap(a => (['straight', 'left', 'right'] as const).map(k => makeRoute(a, k)));
    expect(routes).toHaveLength(12);
    for (const route of routes) {
      if (route.kind === 'straight') expect(route.radius).toBeNull();
      else expect(route.radius).toBe(route.kind === 'right' ? 1.75 : 5.25);
      if (route.kind !== 'straight') {
        const centers = {
          N: { right: { x: -3.5, y: 3.5 }, left: { x: 3.5, y: 3.5 } },
          E: { right: { x: 3.5, y: 3.5 }, left: { x: 3.5, y: -3.5 } },
          S: { right: { x: 3.5, y: -3.5 }, left: { x: -3.5, y: -3.5 } },
          W: { right: { x: -3.5, y: -3.5 }, left: { x: -3.5, y: 3.5 } },
        } as const;
        expect(route.center).toEqual(centers[route.approach][route.kind]);
      }
      for (let s = 0.1; s < route.length; s += 0.1) {
        const before = routePose(route, s - 0.0001), after = routePose(route, s + 0.0001);
        expect(Math.abs(angleDiff(before.heading, after.heading)), `${route.id} at s=${s}, headings=${before.heading}/${after.heading}`).toBeLessThan(0.07);
      }
      const pose = routePose(route, route.length);
      const exit = route.kind === 'straight' ? ({ N: 'S', E: 'W', S: 'N', W: 'E' } as const)[route.approach] : route.kind === 'right' ? ({ N: 'W', E: 'N', S: 'E', W: 'S' } as const)[route.approach] : ({ N: 'E', E: 'S', S: 'W', W: 'N' } as const)[route.approach];
      const end = edgePoint(exit, 0, false);
      expect(pose.position.x).toBeCloseTo(end.x, 8); expect(pose.position.y).toBeCloseTo(end.y, 8);
      const sampled: number[] = [];
      for (let s = 0; s <= route.length; s += 0.001) { const id = tileAt(routePose(route, s).position); if (id !== null && !sampled.includes(id)) sampled.push(id); }
      expect(route.tiles).toEqual(sampled);
      if (route.approach === 'N' && route.kind === 'straight') expect(route.tiles).toEqual([13, 9, 5, 1]);
      expect(tileAt(routePose(route, route.entryEndS - 0.001).position)).toBeNull();
      expect(tileAt(routePose(route, route.entryEndS + 0.001).position)).not.toBeNull();
      expect(tileAt(routePose(route, route.outboundStartS - 0.001).position)).not.toBeNull();
      expect(tileAt(routePose(route, route.outboundStartS + 0.001).position)).toBeNull();
      if (route.radius && route.center) for (const p of route.points.slice(2, -2)) expect(Math.hypot(p.x - route.center.x, p.y - route.center.y)).toBeCloseTo(route.radius, 8);
    }
  });
  it('orders a straight car and a turner merged onto the same outbound leg', () => {
    expect(sameLeg(car(3, 57, 'N', 'straight'), car(4, 57, 'N', 'right'))).toBe(false);
    const straightRoute = makeRoute('N', 'straight'), turnRoute = makeRoute('E', 'left');
    const straight = car(1, straightRoute.outboundStartS + 20, 'N', 'straight');
    const turner = car(2, turnRoute.outboundStartS + 10, 'E', 'left');
    expect(sameLeg(straight, turner)).toBe(true);
    expect(laneProgress(straight) - laneProgress(turner)).toBe(10);
    straight.s = straightRoute.outboundStartS + 8;
    turner.s = turnRoute.outboundStartS + 12;
    expect(laneProgress(turner) - laneProgress(straight)).toBe(4);
  });
});

describe('7 source purity', () => {
  it('scans every core source file for forbidden browser, random, and wall-clock references', () => {
    const sources = import.meta.glob('../src/core/**/*.ts', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
    const forbidden = /\b(?:window|document|Date|performance|DOM[A-Za-z0-9_]*|HTML[A-Za-z0-9_]*|SVG[A-Za-z0-9_]*|(?:UI|Mouse|Keyboard|Pointer|Touch|Wheel|Focus|Input|Custom|Progress|Message|Close|Error|Submit|Change|Animation|Transition)?Event|Window|Document|Node|Element|Navigator|Location|History|Storage|CanvasRenderingContext2D|Text|ImageData|ImageBitmap|Blob|File|FileReader|XMLHttpRequest)\b|\bMath\s*\.\s*random\b/;
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    for (const [file, source] of Object.entries(sources)) expect(source, file).not.toMatch(forbidden);
  });
});
function car(id: number, s: number, approach: 'N' | 'E' | 'S' | 'W' = 'N', route: 'straight' | 'left' | 'right' = 'straight', speed = 0) { return { id, approach, route, connected: false, s, speed, braking: false, spawnedTick: 0, startS: 0, freeFlowTime: 0, wreckUntil: null }; }
function outboundFor(a: 'N' | 'E' | 'S' | 'W', route: 'straight' | 'left' | 'right'): string {
  if (route === 'straight') return ({ N: 'S', E: 'W', S: 'N', W: 'E' } as const)[a];
  if (route === 'right') return ({ N: 'W', E: 'N', S: 'E', W: 'S' } as const)[a];
  return ({ N: 'E', E: 'S', S: 'W', W: 'N' } as const)[a];
}
function angleDiff(a: number, b: number): number { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
