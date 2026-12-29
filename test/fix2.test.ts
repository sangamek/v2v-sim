import { describe, expect, it } from 'vitest';
import { counters, createWorld, step, type SimConfig, type SimEvent } from '../src/core/index.js';
import { movementStep } from '../src/core/movement.js';
import { allRoutes, makeRoute, routePose, exitApproach } from '../src/core/routes.js';
import { outcomesStep } from '../src/core/outcomes.js';
import { arrivalDelayTicks } from '../src/core/movement.js';
import { car, config } from './fixtures.js';

describe('round 2 following and lifecycle', () => {
  it('R1 spawns at least 82% of density-12 arrivals with the 17.5 m gate', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const world = createWorld(config({ densityPerMin: 12 }), seed);
      for (let tick = 0; tick < 12000; tick++) step(world);
      const arrivals = world.spawnIndex.reduce((sum, count) => sum + count, 0);
      expect(counters(world).spawned, `seed ${seed}: ${counters(world).spawned}/${arrivals}`)
        .toBeGreaterThanOrEqual(arrivals * 0.82);
    }
  }, 120000);

  it('R2 counts a real unsafe merge collision', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 2);
    const straight = makeRoute('N', 'straight'), turn = makeRoute('W', 'right');
    world.cars = [car(1, straight.outboundStartS + 10, 'N', 'straight'),
      car(2, turn.outboundStartS + 10, 'W', 'right')];
    outcomesStep(world);
    expect(world.collisionCounts.total).toBe(1);
    expect(world.events.some(event => event.type === 'collision')).toBe(true);
  });

  it('F9 marks deceleration as braking and ignores a lower target while accelerating', () => {
    const followerWorld = createWorld(config({ spawnSchedule: [] }), 1);
    followerWorld.cars = [car(1, 38, 'N', 'straight', 8), car(2, 20, 'N', 'straight', 3)];
    movementStep(followerWorld);
    expect(followerWorld.cars[1]!.speed).toBeGreaterThan(3);
    expect(followerWorld.cars[1]!.braking).toBe(false);
    const turningWorld = createWorld(config({ spawnSchedule: [] }), 1);
    turningWorld.cars = [car(1, 50, 'N', 'right', 11)];
    movementStep(turningWorld);
    expect(turningWorld.cars[0]!.braking).toBe(true);
  });

  it('F10 measures integer free-flow ticks and returns null before any exit', () => {
    const fast = createWorld(config({ spawnSchedule: [
      { tick: 0, approach: 'N', route: 'straight', connected: false, speed: 11 },
    ] }), 1);
    for (let i = 0; i < 300 && fast.exited === 0; i++) step(fast);
    expect(fast.delays).toEqual([0]);
    expect(counters(createWorld(config({ spawnSchedule: [] }), 1)).meanDelay).toBeNull();
  });

  it('F11 counts near misses when a close car exits or a close wreck expires', () => {
    const exit = createWorld(config({ spawnSchedule: [] }), 1);
    exit.cars = [car(1, 119.6, 'N', 'straight', 11), car(2, 114.6, 'N', 'straight', 11)];
    exit.activeNear = ['1:2'];
    step(exit);
    expect(exit.nearMisses).toBe(1);
    expect(exit.events.filter(event => event.type === 'nearMiss')).toHaveLength(1);
    const expiry = createWorld(config({ spawnSchedule: [] }), 1);
    expiry.tick = 40;
    expiry.cars = [{ ...car(1, 50), wreckUntil: 40 }, car(2, 55, 'N', 'straight', 0)];
    expiry.activeNear = ['1:2'];
    step(expiry);
    expect(expiry.nearMisses).toBe(1);
    expect(expiry.events.filter(event => event.type === 'nearMiss')).toHaveLength(1);
    const collision = createWorld(config({ spawnSchedule: [] }), 1);
    collision.cars = [car(1, 50), car(2, 54)];
    collision.activeNear = ['1:2'];
    outcomesStep(collision);
    expect(collision.nearMisses).toBe(0);
    expect(collision.activeNear).toEqual([]);
  });

  it('F12 schedules duplicate references by array index exactly once each', () => {
    const entry = { tick: 0, approach: 'N' as const, route: 'straight' as const, connected: false, speed: 0 };
    const world = createWorld(config({ spawnSchedule: [entry, entry] }), 1);
    for (let i = 0; i < 600; i++) step(world);
    expect(world.spawnedSchedule).toEqual([0, 1]);
    expect(world.nextId - 1).toBe(2);
  });

  it('F15 counts a live car hitting a live car and a wreck in the same tick', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(1, 58, 'N', 'straight'), { ...car(2, 50), wreckUntil: 20 }, car(3, 54)];
    outcomesStep(world);
    expect(world.collisionCounts.total).toBe(2);
    expect(world.collisionCounts.unconnectedUnconnected).toBe(2);
  });

  it('F16 expires wrecks before movement, collision checks, and same-tick spawning', () => {
    const collision = createWorld(config({ spawnSchedule: [] }), 1);
    collision.tick = 40;
    collision.cars = [{ ...car(1, 60, 'N', 'straight'), wreckUntil: 40 }, car(2, 59.45, 'N', 'straight', 11)];
    step(collision);
    expect(collision.collisionCounts.total).toBe(0);
    expect(collision.cars.some(item => item.id === 1)).toBe(false);
    const spawn = createWorld(config({ spawnSchedule: [
      { tick: 0, approach: 'N', route: 'straight', connected: false, speed: 0 },
    ] }), 1);
    spawn.cars = [{ ...car(99, 5), wreckUntil: 0 }];
    step(spawn);
    expect(spawn.cars.some(item => item.id === 1)).toBe(true);
    expect(spawn.cars.some(item => item.id === 99)).toBe(false);
  });

  it('F20 drops an exited car before it can be used as a leader', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(1, 119.6, 'N', 'straight', 11), car(2, 111.8, 'N', 'straight', 10.9)];
    // Cars decide from the same pre-tick state, so the leader still counts during its exit tick.
    movementStep(world);
    expect(world.cars.map(item => item.id)).toEqual([2]);
    expect(world.exited).toBe(1);
    // D15: the 0.1 m/s advantage cannot clear the 9.6 m shortfall in 1 s, so tick 1 braked at 4 m/s².
    const afterExit = world.cars[0]!.speed;
    expect(afterExit).toBeCloseTo(10.9 - 4 * 0.05, 10);
    movementStep(world);
    expect(world.cars[0]!.speed).toBeCloseTo(afterExit + 2.5 * 0.05, 10);
    expect(world.cars[0]!.braking).toBe(false);
  });
});

describe('round 2 routes, events, and validation', () => {
  it('F13 gives every shared outbound route a footprint tile and preserves rotational symmetry', () => {
    const routes = (['N', 'E', 'S', 'W'] as const).flatMap(approach =>
      (['straight', 'left', 'right'] as const).map(route => makeRoute(approach, route)));
    for (const a of routes) for (const b of routes) if (a.id < b.id
      && exitApproach(a.approach, a.kind) === exitApproach(b.approach, b.kind)) {
      expect(a.tiles.some(tile => b.tiles.includes(tile)), `${a.id}/${b.id}`).toBe(true);
    }
    const rotate = (tile: number) => {
      const row = Math.floor(tile / 4), col = tile % 4;
      return (3 - col) * 4 + row;
    };
    for (const kind of ['straight', 'left', 'right'] as const) {
      const north = makeRoute('N', kind).tiles.map(rotate).sort((a, b) => a - b);
      const east = [...makeRoute('E', kind).tiles].sort((a, b) => a - b);
      expect(north, `${kind}: rotated N ${north} versus E ${east}`).toEqual(east);
    }
    expect(makeRoute('N', 'straight').tiles).toEqual([12, 13, 8, 9, 4, 5, 0, 1]);
    expect(makeRoute('N', 'right').tiles).toEqual([12, 13, 8, 9]);
  });

  it('F14 types msgSent without a receiver and rejects one with a receiver', () => {
    const valid: SimEvent = { type: 'msgSent', tick: 1, sender: 2, messageSeq: 3 };
    expect(valid.type).toBe('msgSent');
    // @ts-expect-error msgSent is sender-only; delivery events carry receiver.
    const invalid: SimEvent = { type: 'msgSent', tick: 1, sender: 2, receiver: 4, messageSeq: 3 };
    expect(invalid).toBeDefined();
  });

  it('F17 follows exact circular arcs with continuous headings at each join', () => {
    for (const approach of ['N', 'E', 'S', 'W'] as const) for (const kind of ['left', 'right'] as const) {
      const route = makeRoute(approach, kind), r = route.radius!;
      expect(route.outboundStartS - route.entryEndS).toBeCloseTo(Math.PI * r / 2, 12);
      for (const join of [route.entryEndS, route.outboundStartS]) {
        const before = routePose(route, join - 1e-7).heading;
        const after = routePose(route, join + 1e-7).heading;
        expect(Math.abs(angleDiff(before, after))).toBeLessThan(1e-6);
      }
      for (const s of [route.entryEndS + 0.2, route.entryEndS + r * 0.7, route.outboundStartS - 0.2]) {
        const pose = routePose(route, s), expected = route.radius!;
        const radius = Math.hypot(pose.position.x - route.center!.x, pose.position.y - route.center!.y);
        expect(radius).toBeCloseTo(expected, 10);
      }
    }
  });

  it('L5 normalizes headings for every route and keeps joins continuous', () => {
    for (const route of allRoutes()) {
      for (let s = 0; s <= route.length; s += 0.05) {
        const heading = routePose(route, s).heading;
        expect(heading).toBeGreaterThan(-Math.PI);
        expect(heading).toBeLessThanOrEqual(Math.PI);
      }
      if (route.radius === null) continue;
      for (const join of [route.entryEndS, route.outboundStartS]) {
        const before = routePose(route, join - 1e-7).heading;
        const after = routePose(route, join + 1e-7).heading;
        expect(Math.abs(angleDiff(before, after))).toBeLessThanOrEqual(1e-6);
      }
    }
  });

  it('F18 accumulates continuous Poisson intervals without per-interval ceiling bias', () => {
    for (let approach = 0; approach < 4; approach++) {
      let total = 0, arrivals = 0, elapsed = 0;
      for (let sequence = 0; sequence < 100_000; sequence++) {
        const delay = arrivalDelayTicks(1, approach, sequence, 30);
        total += delay;
        if (elapsed < 72_000) {
          elapsed += delay;
          if (elapsed <= 72_000) arrivals++;
        }
      }
      const mean = total / 100_000;
      expect(Math.abs(mean - 40), `approach ${approach} mean`).toBeLessThanOrEqual(0.2);
      expect(Math.abs(arrivals - 1800), `approach ${approach} count`).toBeLessThan(150);
    }
    const world = createWorld(config({ densityPerMin: 30 }), 9);
    for (let i = 0; i < 600; i++) step(world);
    expect(world.spawnIndex.some(count => count > 0)).toBe(true);
    // nextArrival is the exact cumulative sum of the continuous intervals, with no per-interval ceiling.
    for (let approach = 0; approach < 4; approach++) {
      let sum = 0;
      for (let sequence = 0; sequence <= world.spawnIndex[approach]!; sequence++) {
        sum += arrivalDelayTicks(9, approach, sequence, 30);
      }
      expect(Math.abs(world.nextArrival[approach]! - sum), `approach ${approach}`).toBeLessThan(1e-9);
    }
  }, 120000);

  it('F19 rejects out-of-range seeds and unknown configuration keys', () => {
    expect(() => createWorld(config(), 0x1_0000_0000)).toThrow('seed');
    expect(() => createWorld(config(), -1)).toThrow('seed');
    expect(() => createWorld({ ...config(), spawnschedule: [] } as SimConfig, 1)).toThrow('spawnschedule');
  });

  it('T3 classifies all connected and unconnected collision combinations', () => {
    const counts = (a: boolean, b: boolean) => {
      const world = createWorld(config({ spawnSchedule: [] }), 1);
      world.cars = [car(1, 50, 'N', 'straight', 0, a), car(2, 50, 'N', 'straight', 0, b)];
      outcomesStep(world);
      return world.collisionCounts;
    };
    expect(counts(true, true)).toEqual({
      connectedConnected: 1, connectedUnconnected: 0, unconnectedUnconnected: 0, total: 1,
    });
    expect(counts(true, false)).toEqual({
      connectedConnected: 0, connectedUnconnected: 1, unconnectedUnconnected: 0, total: 1,
    });
    expect(counts(false, false)).toEqual({
      connectedConnected: 0, connectedUnconnected: 0, unconnectedUnconnected: 1, total: 1,
    });
  });
});

function angleDiff(a: number, b: number): number {
  let difference = a - b;
  while (difference > Math.PI) difference -= Math.PI * 2;
  while (difference < -Math.PI) difference += Math.PI * 2;
  return difference;
}
