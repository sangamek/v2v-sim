import { describe, expect, it } from 'vitest';
import {
  cars, counters, createWorld, events, restore, snapshot, step, tick,
  type SimConfig, type World,
} from '../src/core/index.js';
import { random } from '../src/core/rng.js';
import { exitApproach, makeRoute, routePose } from '../src/core/routes.js';
import { edgePoint, tileAt } from '../src/core/geometry.js';
import { footprintDistance, outcomesStep, overlaps, type Rect } from '../src/core/outcomes.js';
import { advanceSpeed, followingTargetSpeed, laneProgress, movementStep, sameLeg } from '../src/core/movement.js';
import { addEvent, EVENT_RETENTION_TICKS } from '../src/core/events.js';

const config = (extra: Partial<SimConfig> = {}): SimConfig => ({
  connectedPct: 60, lossPct: 0, latencyMs: 0, densityPerMin: 30, sensorRangeM: 30, ...extra,
});
const run = (
  seed: number, conf = config({ densityPerMin: 2 }), count = 2400,
): { history: unknown[]; counters: unknown } => {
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
  it('is independent of call order and couples connection flags monotonically', () => {
    const keyDraw = random(44, 'route', 2, 109); random(44, 'jitter', 1); random(44, 'spawn', 500, 8);
    expect(random(44, 'route', 2, 109)).toBe(keyDraw);
    const low = run(9, config({ connectedPct: 60, densityPerMin: 2 }), 2400);
    const high = run(9, config({ connectedPct: 80, densityPerMin: 2 }), 2400);
    const spawns = (history: unknown[]) => history.flatMap((batch: any) => batch)
      .filter((event: any) => event.type === 'spawn')
      .map((event: any) => [event.tick, event.approach, event.route]);
    expect(spawns(low.history)).toEqual(spawns(high.history));
    const l = createWorld(config({ connectedPct: 60, densityPerMin: 12 }), 18);
    const h = createWorld(config({ connectedPct: 80, densityPerMin: 12 }), 18);
    // Traffic depends on connectedPct (D17), so spawn ticks and counts differ. The invariant is the RNG
    // coupling: per approach, the Nth spawned car has the same route, and connected at 60% means connected at 80%.
    const seqs = { low: new Map<string, [string, boolean]>(), high: new Map<string, [string, boolean]>() };
    const counts = { low: [0, 0, 0, 0], high: [0, 0, 0, 0] };
    const record = (world: typeof l, kind: 'low' | 'high') => {
      for (const event of events(world, tick(world) - 1).filter(item => item.tick === tick(world) - 1)) {
        if (event.type !== 'spawn') continue;
        const seq = counts[kind]['NESW'.indexOf(event.approach)]!++;
        const flag = world.cars.find(car => car.id === event.carId)!.connected;
        seqs[kind].set(`${event.approach}:${seq}`, [event.route, flag]);
      }
    };
    for (let i = 0; i < 12000; i++) { step(l); step(h); record(l, 'low'); record(h, 'high'); }
    const shared = [...seqs.low.keys()].filter(key => seqs.high.has(key));
    expect(shared.length).toBeGreaterThan(200);
    expect(shared.filter(key => seqs.low.get(key)![0] !== seqs.high.get(key)![0]), 'routes differ').toEqual([]);
    const lowOnly = shared.filter(key => seqs.low.get(key)![1] && !seqs.high.get(key)![1]);
    expect(lowOnly, 'connected at 60% but not at 80%').toEqual([]);
    expect(shared.filter(key => seqs.low.get(key)![1]).length)
      .toBeLessThan(shared.filter(key => seqs.high.get(key)![1]).length);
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
    resumed.cars.push(car(9999, 0));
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
    w.tick = 39; step(w); expect(w.cars).toHaveLength(2);
    w.tick = 40; step(w); expect(w.cars).toHaveLength(0);
    expect(counters(w).exited).toBe(0);
  });
  it('applies a 2 m standstill gap plus 1 s headway and acceleration/deceleration limits', () => {
    expect(followingTargetSpeed(16.499, 10, 10, 11)).toBeCloseTo(9.999, 3);
    expect(followingTargetSpeed(16.5, 10, 10, 11)).toBe(10);
    expect(followingTargetSpeed(16.501, 10, 10, 11)).toBeCloseTo(10.001, 3);
    expect(followingTargetSpeed(6.499, 0, 0, 11)).toBe(0);
    expect(followingTargetSpeed(6.5, 0, 0, 11)).toBe(0);
    expect(followingTargetSpeed(6.501, 0, 0, 11)).toBeCloseTo(0.001, 3);
    expect(advanceSpeed(0, 0.124)).toBeCloseTo(0.124, 10);
    expect(advanceSpeed(0, 0.125)).toBeCloseTo(0.125, 10);
    expect(advanceSpeed(0, 0.126)).toBeCloseTo(0.125, 10);
    expect(advanceSpeed(1, 11)).toBeCloseTo(1.125, 10);
    expect(advanceSpeed(5, 0)).toBeCloseTo(4.8, 10);
  });
  it('limits per-tick speed change through movementStep: +2.5, free -4, following -7 m/s²', () => {
    const speedAfter = (cars: World['cars']) => {
      const w = createWorld(config({ spawnSchedule: [] }), 1);
      w.cars = cars; w.nextId = 10;
      movementStep(w);
      return w.cars.find(c => c.id === 1)!.speed;
    };
    expect(speedAfter([car(1, 0, 'N', 'straight', 1)])).toBeCloseTo(1.125, 10);
    // Free braking toward the N-right turn cap (limit about 7.98 m/s) is the comfortable 4 m/s².
    expect(speedAfter([car(1, 50, 'N', 'right', 11)])).toBeCloseTo(11 - 4 * 0.05, 10);
    // Following a wreck 10 m ahead needs more than 7 m/s², so braking is capped at 7.
    const wreck = { ...car(2, 40, 'N', 'straight'), wreckUntil: 500 };
    expect(speedAfter([car(1, 30, 'N', 'straight', 11), wreck])).toBeCloseTo(11 - 7 * 0.05, 10);
  });
  it('honors turn speed caps and the 10 s event ring boundary', () => {
    const rightSchedule = [{ tick: 0, approach: 'N' as const, route: 'right' as const, connected: false, speed: 11 }];
    const leftSchedule = [{ tick: 0, approach: 'N' as const, route: 'left' as const, connected: false, speed: 11 }];
    const right = createWorld(config({ spawnSchedule: rightSchedule }), 2);
    const left = createWorld(config({ spawnSchedule: leftSchedule }), 2);
    const maxima = [0, 0];
    for (let i = 0; i < 1200; i++) {
      step(right); step(left);
      const rc = right.cars[0], lc = left.cars[0];
      if (rc && rc.s >= makeRoute('N', 'right').entryEndS
        && rc.s < makeRoute('N', 'right').outboundStartS) maxima[0] = Math.max(maxima[0]!, rc.speed);
      if (lc && lc.s >= makeRoute('N', 'left').entryEndS
        && lc.s < makeRoute('N', 'left').outboundStartS) maxima[1] = Math.max(maxima[1]!, lc.speed);
    }
    expect(maxima[0]).toBeCloseTo(4, 6); expect(maxima[1]).toBeCloseTo(6, 6);
    const w = createWorld(config({ spawnSchedule: [] }), 0);
    for (let i = 0; i <= 201; i++) { w.tick = i; addEvent(w, { type: 'exit', tick: i, carId: i }); }
    w.tick = 201;
    expect(EVENT_RETENTION_TICKS).toBe(200);
    expect(events(w, 0).map(e => e.tick)).toEqual(Array.from({ length: EVENT_RETENTION_TICKS + 1 }, (_, i) => i + 1));
  });
  it('accepts each numeric config endpoint and throws just outside every range', () => {
    const bounds = [
      ['connectedPct', 0, 100], ['lossPct', 0, 100], ['latencyMs', 0, 1000],
      ['densityPerMin', 2, 30], ['sensorRangeM', 10, 60],
    ] as const;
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
    const slow = [{ tick: 0, approach: 'N' as const, route: 'straight' as const, connected: true, speed: 0 }];
    const fast = [{ ...slow[0]!, speed: 11 }];
    createWorld(config({ spawnSchedule: slow }), 0);
    createWorld(config({ spawnSchedule: fast }), 0);
  });
});

describe('5 traffic', () => {
  it('keeps dense same-lane approach flow collision-free', () => {
    const w = createWorld(config({ densityPerMin: 30 }), 31);
    const approachById = new Map<number, string>();
    const outboundTicks = new Map<string, number>();
    for (let i = 0; i < 6000; i++) {
      const prior = new Map(w.cars.map(c => [c.id, { ...c }]));
      const nextOutbound = new Map<string, number>();
      for (let aIndex = 0; aIndex < w.cars.length; aIndex++) {
        for (let bIndex = aIndex + 1; bIndex < w.cars.length; bIndex++) {
          const a = w.cars[aIndex]!, b = w.cars[bIndex]!;
          if (a.wreckUntil !== null || b.wreckUntil !== null
            || exitApproach(a.approach, a.route) !== exitApproach(b.approach, b.route)
            || a.s < makeRoute(a.approach, a.route).outboundStartS
            || b.s < makeRoute(b.approach, b.route).outboundStartS) continue;
          const follower = laneProgress(a) < laneProgress(b) ? a : b;
          const leader = follower === a ? b : a;
          const key = `${follower.id}:${leader.id}`;
          nextOutbound.set(key, (outboundTicks.get(key) ?? 0) + 1);
        }
      }
      step(w);
      const recent = events(w, tick(w) - 1);
      for (const event of recent) if (event.type === 'spawn') {
        approachById.set(event.carId, event.approach);
      }
      for (const event of recent) if (event.type === 'collision'
        && approachById.get(event.carA) === approachById.get(event.carB)) {
        const a = prior.get(event.carA)!, b = prior.get(event.carB)!;
        const leader = a.s >= b.s ? a : b, follower = leader === a ? b : a;
        const followerOnApproach = follower.s < makeRoute(follower.approach, follower.route).entryEndS;
        const leaderInScope = leader.s < makeRoute(leader.approach, leader.route).outboundStartS;
        const stillBlocks = followerOnApproach && leaderInScope;
        const detail = { tick: tick(w), a: { id: a.id, s: a.s, prior: prior.get(a.id) },
          b: { id: b.id, s: b.s, prior: prior.get(b.id) } };
        expect(stillBlocks, JSON.stringify(detail)).toBe(false);
      }
      for (const event of recent) if (event.type === 'collision') {
        const a = prior.get(event.carA), b = prior.get(event.carB);
        if (!a || !b) continue;
        const carA = a, carB = b;
        if (exitApproach(carA.approach, carA.route) !== exitApproach(carB.approach, carB.route)) continue;
        const outboundA = a.s >= makeRoute(carA.approach, carA.route).outboundStartS;
        const outboundB = b.s >= makeRoute(carB.approach, carB.route).outboundStartS;
        if (!outboundA || !outboundB) continue;
        const follower = laneProgress(carA) < laneProgress(carB) ? carA : carB;
        const leader = follower === carA ? carB : carA;
        const tenure = outboundTicks.get(`${follower.id}:${leader.id}`) ?? 0;
        expect(tenure, `established outbound pair collision at tick ${tick(w)}`).toBeLessThan(20);
      }
      outboundTicks.clear();
      for (const [key, count] of nextOutbound) outboundTicks.set(key, count);
    }
  }, 120000);
  it('does not blanket-cap a straight follower 40 m behind a left turner', () => {
    const w = createWorld(config({ spawnSchedule: [] }), 8);
    w.cars = [car(1, 56, 'N', 'left', 6), car(2, 16, 'N', 'straight', 11)]; w.nextId = 3;
    movementStep(w);
    expect(w.cars.find(c => c.id === 2)!.speed).toBe(11);
  });
  it('queues blocked scheduled arrivals, later spawns them, and replaces Poisson arrivals', () => {
    const schedule = [0, 0, 1].map(tickNo => ({
      tick: tickNo, approach: 'N' as const, route: 'straight' as const,
      connected: false, speed: 11,
    }));
    const w = createWorld(config({ spawnSchedule: schedule }), 5);
    step(w); expect(counters(w).spawned).toBe(1); expect(counters(w).backlog).toBe(1);
    const seenSpawns = new Map<number, unknown>();
    for (let i = 0; i < 240; i++) {
      step(w);
      for (const event of events(w, tick(w) - 2)) {
        if (event.type === 'spawn') seenSpawns.set(event.carId, event);
      }
    }
    expect(counters(w).spawned).toBe(3);
    expect(seenSpawns.size).toBe(3);
    expect(counters(createWorld(config({ spawnSchedule: [] }), 5)).spawned).toBe(0);
    const exact = createWorld(config({ spawnSchedule: [
      { tick: 0, approach: 'N', route: 'straight', connected: false, speed: 0 },
      { tick: 5, approach: 'E', route: 'left', connected: true, speed: 0 },
      { tick: 9, approach: 'S', route: 'right', connected: false, speed: 0 },
    ] }), 5);
    const scheduledEvents = new Map<number, number>();
    for (let i = 0; i < 12; i++) {
      step(exact);
      for (const event of events(exact, tick(exact) - 1)) {
        if (event.type === 'spawn') scheduledEvents.set(event.carId, event.tick);
      }
    }
    expect([...scheduledEvents.values()]).toEqual([0, 5, 9]);
    expect(counters(exact).spawned).toBe(3);
  });
  it('keeps a wreck at the entry blocking scheduled spawning until removal', () => {
    const w = createWorld(config({ spawnSchedule: [
      { tick: 0, approach: 'N', route: 'straight', connected: false, speed: 11 },
    ] }), 8);
    w.cars = [{ ...car(99, 5), wreckUntil: 40 }];
    step(w); expect(counters(w).spawned).toBe(0); expect(counters(w).backlog).toBe(1);
    w.tick = 40; step(w); expect(counters(w).spawned).toBe(1); expect(w.cars.some(c => c.id === 99)).toBe(false);
  });
  it('calculates a scheduled 11 m/s car delay from its entry speed', () => {
    const w = createWorld(config({ spawnSchedule: [
      { tick: 0, approach: 'N', route: 'straight', connected: false, speed: 11 },
    ] }), 10);
    for (let i = 0; i < 300 && counters(w).exited === 0; i++) step(w);
    expect(counters(w).exited).toBe(1);
    expect(counters(w).meanDelay).toBe(0);
  });
});

describe('6 routes', () => {
  it('uses the specified radii, continuous headings, outbound lanes and ordered centerline tiles', () => {
    const routes = (['N', 'E', 'S', 'W'] as const).flatMap(approach =>
      (['straight', 'left', 'right'] as const).map(kind => makeRoute(approach, kind)));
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
        const detail = `${route.id} at s=${s}, headings=${before.heading}/${after.heading}`;
        expect(Math.abs(angleDiff(before.heading, after.heading)), detail).toBeLessThan(0.07);
      }
      const pose = routePose(route, route.length);
      const exit = exitApproach(route.approach, route.kind);
      const end = edgePoint(exit, 0, false);
      expect(pose.position.x).toBeCloseTo(end.x, 8);
      expect(pose.position.y).toBeCloseTo(end.y, 8);
      expect(route.tiles.length).toBeGreaterThan(0);
      expect(tileAt(routePose(route, route.entryEndS - 0.001).position)).toBeNull();
      expect(tileAt(routePose(route, route.entryEndS + 0.001).position)).not.toBeNull();
      expect(tileAt(routePose(route, route.outboundStartS - 0.001).position)).not.toBeNull();
      expect(tileAt(routePose(route, route.outboundStartS + 0.001).position)).toBeNull();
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
    const sources = import.meta.glob('../src/core/**/*.ts', {
      eager: true, query: '?raw', import: 'default',
    }) as Record<string, string>;
    const forbidden = [
      /\b(?:window|document|Date|performance|DOM[A-Za-z0-9_]*|HTML[A-Za-z0-9_]*|SVG[A-Za-z0-9_]*)\b/,
      /\b(?:UIEvent|MouseEvent|KeyboardEvent|PointerEvent|TouchEvent|WheelEvent|FocusEvent|InputEvent)\b/,
      /\b(?:CustomEvent|ProgressEvent|MessageEvent|CloseEvent|ErrorEvent|SubmitEvent|ChangeEvent|Event)\b/,
      /\b(?:AnimationEvent|TransitionEvent)\b/,
      /\b(?:Window|Document|Node|Element|Navigator|Location|History|Storage|CanvasRenderingContext2D)\b/,
      /\b(?:Text|ImageData|ImageBitmap|Blob|File|FileReader|XMLHttpRequest)\b/,
      /\bMath\s*\.\s*random\b/,
    ];
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    for (const [file, source] of Object.entries(sources)) {
      for (const pattern of forbidden) expect(source, file).not.toMatch(pattern);
    }
  });
});
function car(
  id: number, s: number, approach: 'N' | 'E' | 'S' | 'W' = 'N',
  route: 'straight' | 'left' | 'right' = 'straight', speed = 0,
) {
  return {
    id, approach, route, connected: false, s, speed, braking: false,
    spawnedTick: 0, freeFlowTicks: 0, wreckUntil: null,
  };
}
function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
