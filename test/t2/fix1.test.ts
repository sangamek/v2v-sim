import { describe, expect, it } from 'vitest';
import { cars, counters, step, type World } from '../../src/core/index.js';
import { conflictStep } from '../../src/core/conflict.js';
import { outcomesStep } from '../../src/core/outcomes.js';
import { makeRoute } from '../../src/core/routes.js';
import { sees, type Pose } from '../../src/core/sensing.js';
import type { Bsm } from '../../src/core/types.js';
import { car } from '../fixtures.js';
import { advance, config, placed, run, type Entry } from './helpers.js';

// Fix round 1 (D18 to D20): yielding is decided by arrival order alone, wrecks are obstacles, and state is cleaned.
const entry = (approach: 'N' | 'E', connected: boolean): Entry =>
  ({ tick: 0, approach, route: 'straight', connected, speed: 11 });
// East (id 1) is earlier to the shared tile than north (id 2), but north would need more than 6 m/s2 to yield.
const LATE_NORTH = [{ s: 52, speed: 8 }, { s: 46.8, speed: 11 }];
const quiet = (connectedPct: number) => config({ connectedPct, densityPerMin: 2, sensorRangeM: 25 });
const yielding = (world: World): Record<string, number> => ({ ...world.v2v.yieldingTo });

/** Gives every live connected car one broadcast of its current state, heard by every other connected car. */
function broadcast(world: World): void {
  const live = world.cars.filter(c => c.connected && c.wreckUntil === null);
  const msgs = live.map((c): Bsm => ({
    sender: c.id, seq: 0, tSent: world.tick, approach: c.approach, route: c.route, s: c.s, speed: c.speed,
    accel: 0, brakeIntent: 'none',
  }));
  for (const msg of msgs) {
    world.v2v.lastSent[String(msg.sender)] = msg;
    for (const other of live.filter(c => c.id !== msg.sender)) {
      (world.v2v.inbox[String(other.id)] ??= {})[String(msg.sender)] = msg;
    }
  }
}
const firstEntryS = (approach: 'N' | 'E', other: 'N' | 'E'): number => {
  const mine = makeRoute(approach, 'straight'), theirs = makeRoute(other, 'straight');
  return Math.min(...mine.tiles.filter(t => theirs.tiles.includes(t)).map(t => mine.spans[t]![0]));
};

describe('G1 / C1 (D18): no feasibility override', () => {
  it('a live car that can stop at 7 m/s2 brakes for a wreck in the box and does not hit it', () => {
    const world = placed(quiet(100), [entry('N', true), entry('E', false)], [{ s: 44.95, speed: 11 }, { s: 60 }]);
    world.cars[1]!.wreckUntil = world.tick + 200;
    world.v2v.seenSince['1'] = { '2': world.tick - 100 };
    advance(world, 60, false);
    expect(counters(world).collisions.total).toBe(0);
    expect(world.cars[0]!.speed, 'it has all but stopped').toBeLessThan(2);
  });
  it('an unconnected car brakes at the maximum for a blind-corner car even when it needs more than 6 m/s2', () => {
    const world = placed(quiet(0), [entry('E', false), entry('N', false)], LATE_NORTH);
    world.v2v.seenSince['1'] = { '2': world.tick - 1 };
    world.v2v.seenSince['2'] = { '1': world.tick - 6 };
    step(world);
    const north = cars(world)[1]!;
    expect(north.yieldingTo, 'north yields to east').toBe(1);
    expect(north.speed, 'one tick of 7 m/s2 braking').toBeCloseTo(11 - 7 * 0.05, 6);
  });
  it('the earlier arrival goes and the later one yields and brakes, however hard that is', () => {
    const world = placed(quiet(100), [entry('E', true), entry('N', true)], LATE_NORTH);
    broadcast(world);
    const caps = conflictStep(world);
    expect(yielding(world)).toEqual({ '2': 1 });
    expect(caps.has(2) && !caps.has(1), 'only north is capped').toBe(true);
    expect(caps.get(2)!, 'north must slow below its 11 m/s').toBeLessThan(11);
  });
});

describe('C2 (D19): the tie window includes one tick', () => {
  // East id 1 and north id 2 at 10 m/s; north reaches the first shared tile `delta` seconds before east.
  const decide = (delta: number): Record<string, number> => {
    const world = placed(quiet(100), [entry('E', true), entry('N', true)], [{ s: 40, speed: 10 }, { s: 0, speed: 10 }]);
    const tEast = (firstEntryS('E', 'N') - 40) / 10;
    world.cars[1]!.s = firstEntryS('N', 'E') - 10 * (tEast - delta);
    broadcast(world);
    conflictStep(world);
    return yielding(world);
  };
  it('exactly one tick apart is a tie: the lower id goes, so the earlier higher id yields', () => {
    expect(decide(0.05)).toEqual({ '2': 1 });
  });
  it('a hair over one tick is not a tie: the earlier car goes', () => {
    expect(decide(0.05 + 2e-9)).toEqual({ '1': 2 });
  });
});

describe('G2: yielding and conflict state does not outlive the car', () => {
  const crossingWorld = (withRearEnder: boolean): World => {
    const world = placed(quiet(100), [entry('E', true), entry('N', true)], LATE_NORTH);
    if (withRearEnder) { world.cars.push(car(3, 46.8, 'N', 'straight', 11, false)); world.nextId = 4; }
    broadcast(world);
    return world;
  };
  it('a yielding car that crashes reports yieldingTo null from the collision tick on', () => {
    const control = crossingWorld(false);
    conflictStep(control);
    expect(cars(control)[1]!.yieldingTo, 'it is yielding when nothing hits it').toBe(1);
    const world = crossingWorld(true);
    conflictStep(world);
    expect(cars(world)[1]!.yieldingTo).toBe(1);
    outcomesStep(world);
    expect(counters(world).collisions.total).toBe(1);
    expect(cars(world).filter(c => c.id !== 1).map(c => c.yieldingTo)).toEqual([null, null]);
    expect(world.v2v.conflicts['2']).toBeUndefined();
  });
  it('entries for a car that has left the world are dropped on the next step', () => {
    const world = crossingWorld(false);
    world.v2v.yieldingTo['99'] = 1; world.v2v.conflicts['99'] = [1];
    step(world);
    expect(world.v2v.yieldingTo['99']).toBeUndefined();
    expect(world.v2v.conflicts['99']).toBeUndefined();
  });
  it('after 6000 dense ticks no key outlives its car (beyond those that left on the last step)', () => {
    const world = run(config({ densityPerMin: 30 }), 7, 0, false).world;
    for (let i = 0; i < 6000; i++) {
      const before = new Set(world.cars.map(c => String(c.id)));
      step(world);
      if (i % 50 !== 0) continue;
      const alive = new Set(world.cars.map(c => String(c.id)));
      const allowed = (key: string) => alive.has(key) || (before.has(key) && !alive.has(key));
      for (const table of [world.v2v.conflicts, world.v2v.yieldingTo]) {
        expect(Object.keys(table).filter(key => !allowed(key))).toEqual([]);
        expect(Object.keys(table).filter(key => !before.has(key) && !alive.has(key))).toEqual([]);
      }
    }
    const alive = new Set(world.cars.map(c => String(c.id)));
    const stale = (table: Record<string, unknown>) => Object.keys(table).filter(key => !alive.has(key));
    expect(stale(world.v2v.conflicts).length, 'dead conflict keys').toBeLessThanOrEqual(3);
    expect(stale(world.v2v.yieldingTo).length, 'dead yieldingTo keys').toBeLessThanOrEqual(3);
    expect(Object.keys(world.v2v.conflicts).length).toBeLessThanOrEqual(world.cars.length + 3);
  });
});

describe('G3 (D20 amended): a sighted wreck is stationary, whatever its last message said', () => {
  it('a connected car stops for a car that crashed after broadcasting, with a clear sightline', () => {
    const conf = config({ connectedPct: 100, densityPerMin: 2, sensorRangeM: 60 });
    const world = placed(conf, [entry('N', true), entry('E', true)], [{ s: 38, speed: 11 }, { s: 59, speed: 11 }]);
    broadcast(world);                       // car 2 sends its last message at 11 m/s, then crashes
    world.cars[1]!.speed = 0;
    world.cars[1]!.wreckUntil = world.tick + 200;
    world.v2v.seenSince['1'] = { '2': world.tick - 6 };
    advance(world, 60, false);
    expect(counters(world).collisions.total).toBe(0);
    expect(world.cars[0]!.speed, 'it has all but stopped').toBeLessThan(2);
  });
});

describe('G6: a target corner at exactly 60.0 degrees is inside the field of view', () => {
  it('sees it (observer facing +x, corner at (1, 1.7320508075688772) from the front centre)', () => {
    const observer: Pose = { x: 0, y: 0, heading: 0 };
    const target: Pose = { x: 1, y: 2.632050807568877, heading: 0 };
    const dx = target.x + 2.25 - 2.25, dy = target.y - 0.9;
    expect(dx / Math.hypot(dx, dy), 'premise: the bearing is exactly 60 degrees in floating point').toBe(0.5);
    expect(sees(observer, target, 10)).toBe(true);
  });
});
