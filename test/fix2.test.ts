import { describe, expect, it } from 'vitest';
import { counters, createWorld, step, type SimConfig, type SimEvent, type World } from '../src/core/index.js';
import { laneProgress, movementStep, sameLeg } from '../src/core/movement.js';
import { makeRoute, routePose, exitApproach } from '../src/core/routes.js';
import { outcomesStep } from '../src/core/outcomes.js';
import { arrivalDelayTicks } from '../src/core/movement.js';
import type { Car } from '../src/core/types.js';

const config = (extra: Partial<SimConfig> = {}): SimConfig => ({
  connectedPct: 60, lossPct: 0, latencyMs: 0, densityPerMin: 30, sensorRangeM: 30, ...extra,
});
const car = (id: number, s: number, approach: 'N' | 'E' | 'S' | 'W' = 'N',
  route: 'straight' | 'left' | 'right' = 'straight', speed = 0, connected = false) => ({
  id, approach, route, connected, s, speed, braking: false, spawnedTick: 0, freeFlowTicks: 0, wreckUntil: null,
});

describe('round 2 following and lifecycle', () => {
  it('F7/R1 keeps dense approach and established outbound following safe', () => {
    const approachFollower = car(2, 54, 'N', 'straight', 11);
    const approachLeader = car(1, 57, 'N', 'left', 6);
    expect(sameLeg(approachFollower, approachLeader)).toBe(true);
    const mergeFollower = car(3, 60, 'E', 'right', 4);
    const mergeLeader = car(4, 64, 'S', 'straight', 11);
    expect(exitApproach('E', 'right')).toBe('N');
    expect(sameLeg(mergeFollower, mergeLeader)).toBe(true);

    for (let seed = 1; seed <= 4; seed++) {
      const world = createWorld(config(), seed), approach = new Map<number, string>();
      const outboundTicks = new Map<string, number>();
      let maxOnApproach = 0;
      for (let tick = 0; tick < 6000; tick++) {
        const priorCars = new Map(world.cars.map(item => [item.id, { ...item }]));
        step(world);
        for (const item of world.cars) {
          const prior = priorCars.get(item.id);
          if (!prior || prior.wreckUntil !== null || item.wreckUntil !== null) continue;
          expect(prior.speed - item.speed).toBeLessThanOrEqual(7 * 0.05 + 1e-9);
          expect(item.speed - prior.speed).toBeLessThanOrEqual(2.5 * 0.05 + 1e-9);
        }
        for (const event of world.events.filter(item => item.tick === world.tick - 1)) {
          if (event.type === 'spawn') {
            approach.set(event.carId, event.approach);
          }
          if (event.type !== 'collision') continue;
          const a = priorCars.get(event.carA), b = priorCars.get(event.carB);
          if (!a || !b) continue;
          if (approach.get(a.id) === approach.get(b.id)) {
            const leader = a.s > b.s ? a : b, follower = leader === a ? b : a;
            const stillOnApproach = follower.s < makeRoute(follower.approach, follower.route).entryEndS
              && leader.s - 2.25 < makeRoute(leader.approach, leader.route).entryEndS;
            expect(stillOnApproach, `same-approach seed ${seed}`).toBe(false);
          }
          const liveA = world.cars.find(item => item.id === a.id) ?? a;
          const liveB = world.cars.find(item => item.id === b.id) ?? b;
          const sameOutbound = exitApproach(liveA.approach, liveA.route) === exitApproach(liveB.approach, liveB.route)
            && liveA.s >= makeRoute(liveA.approach, liveA.route).outboundStartS
            && liveB.s >= makeRoute(liveB.approach, liveB.route).outboundStartS;
          if (sameOutbound) {
            const key = outboundPairKey(liveA, liveB);
            expect(outboundTicks.get(key) ?? 0, `established outbound collision seed ${seed}`).toBeLessThan(20);
          }
        }
        for (const dir of ['N', 'E', 'S', 'W'] as const) {
          const count = world.cars.filter(item => item.approach === dir
            && item.s < makeRoute(item.approach, item.route).entryEndS).length;
          maxOnApproach = Math.max(maxOnApproach, count);
        }
        const nextOutbound = new Map<string, number>();
        for (let i = 0; i < world.cars.length; i++) for (let j = i + 1; j < world.cars.length; j++) {
          const a = world.cars[i]!, b = world.cars[j]!;
          if (a.wreckUntil !== null || b.wreckUntil !== null
            || exitApproach(a.approach, a.route) !== exitApproach(b.approach, b.route)
            || a.s < makeRoute(a.approach, a.route).outboundStartS
            || b.s < makeRoute(b.approach, b.route).outboundStartS) continue;
          const follower = laneProgress(a) < laneProgress(b) ? a : b;
          const leader = follower === a ? b : a;
          const key = `${follower.id}:${leader.id}`;
          nextOutbound.set(key, (outboundTicks.get(key) ?? 0) + 1);
        }
        outboundTicks.clear();
        for (const [key, count] of nextOutbound) outboundTicks.set(key, count);
      }
      const arrivals = world.spawnIndex.reduce((sum, value) => sum + value, 0);
      const detail = `seed ${seed}: spawned ${counters(world).spawned}/${arrivals}, `
        + `maxOnApproach ${maxOnApproach}`;
      expect(maxOnApproach, detail).toBeGreaterThanOrEqual(4);
      expect(counters(world).backlog, detail).toBe(arrivals - counters(world).spawned);
    }
  }, 120000);

  it('R1 spawns at least 90% of density-12 arrivals with the 17.5 m gate', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const world = createWorld(config({ densityPerMin: 12 }), seed);
      for (let tick = 0; tick < 12000; tick++) step(world);
      const arrivals = world.spawnIndex.reduce((sum, count) => sum + count, 0);
      expect(counters(world).spawned, `seed ${seed}: ${counters(world).spawned}/${arrivals}`)
        .toBeGreaterThanOrEqual(arrivals * 0.9);
    }
  }, 120000);

  it('F8 holds a one second plus two metre gap and follows an approach wreck', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(1, 15, 'N', 'right', 11), car(2, -2.5, 'N', 'right', 11)];
    for (let tick = 0; tick < 20; tick++) {
      movementStep(world);
      const leader = world.cars.find(item => item.id === 1)!;
      const follower = world.cars.find(item => item.id === 2)!;
      expect(leader.s - follower.s).toBeGreaterThanOrEqual(6.5 + follower.speed - 0.05);
    }
    const wreck = createWorld(config({ spawnSchedule: [] }), 1);
    wreck.cars = [car(1, 30, 'N', 'straight', 11), { ...car(2, 56.6, 'N', 'left'), wreckUntil: 40 }];
    for (let tick = 0; tick < 40; tick++) { movementStep(wreck); wreck.tick++; }
    expect(wreck.cars[0]!.speed).toBeLessThan(11);
  });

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

  it('F20 drops an earlier-exited car before using it as a leader', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(1, 119.6, 'N', 'straight', 11), car(2, 111.8, 'N', 'straight', 10.9)];
    movementStep(world);
    expect(world.cars.map(item => item.id)).toEqual([2]);
    expect(world.cars[0]!.speed).toBe(11);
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

  it('F18 accumulates continuous Poisson intervals without per-interval ceiling bias', () => {
    const world = createWorld(config({ densityPerMin: 30 }), 9);
    for (let i = 0; i < 72000; i++) step(world);
    expect(world.spawnIndex.every(count => Math.abs(count - 1800) <= 54), JSON.stringify(world.spawnIndex)).toBe(true);
    const average = Array.from({ length: 10000 }, (_, seq) => arrivalDelayTicks(9, 0, seq, 30))
      .reduce((sum, value) => sum + value, 0) / 10000;
    expect(average).toBeCloseTo(40, 0);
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
function outboundPairKey(a: Car, b: Car): string {
  const follower = laneProgress(a) < laneProgress(b) ? a : b;
  const leader = follower === a ? b : a;
  return `${follower.id}:${leader.id}`;
}
