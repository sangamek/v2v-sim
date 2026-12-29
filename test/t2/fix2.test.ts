import { describe, expect, it } from 'vitest';
import { cars, counters, createWorld, step, type World } from '../../src/core/index.js';
import { advance, broadcast, config, placed, type Entry } from './helpers.js';

// Fix round 2 (D21): priority is stable, and a wreck never wins it.
type Kind = 'straight' | 'left' | 'right';
const APPROACHES = ['N', 'E', 'S', 'W'] as const;
const quiet = config({ connectedPct: 100, densityPerMin: 2, sensorRangeM: 25 });
const entries = (kinds: Kind[]): Entry[] =>
  kinds.map((route, i) => ({ tick: 0, approach: APPROACHES[i]!, route, connected: true, speed: 11 }));

/** Steps until every car has left or `limit` ticks pass; returns collisions and the tick each car exited at. */
function drain(world: World, limit: number): { collisions: number; exitTicks: number[]; left: number } {
  const exitTicks: number[] = [];
  for (let i = 0; i < limit && world.cars.length > 0; i++) {
    const before = world.cars.length;
    step(world);
    for (let k = world.cars.length; k < before; k++) exitTicks.push(i + 1);
  }
  return { collisions: counters(world).collisions.total, exitTicks, left: world.cars.length };
}
/** Cars placed at the same `s` on their stop lines, all connected with a perfect radio and a fresh broadcast. */
function atStopLines(kinds: Kind[], s: number, speed: number): World {
  const world = placed(quiet, entries(kinds), kinds.map(() => ({ s, speed })));
  broadcast(world, 1);
  return world;
}
// Measured: the last of four cars leaves 373 ticks (19 s) after they all wait at the stop lines; allow 500.
const WAITING_BOUND_TICKS = 500;

describe('R2-2 (D21b): cars that meet at the box pass in one consistent order', () => {
  const cases: [string, Kind[]][] = [
    ['four straight cars', ['straight', 'straight', 'straight', 'straight']],
    ['four left turns', ['left', 'left', 'left', 'left']],
    ['a mix of straight, left and right', ['straight', 'left', 'right', 'straight']],
    ['a mix of left and straight', ['left', 'straight', 'left', 'straight']],
    ['three straight cars', ['straight', 'straight', 'straight']],
    ['three left turns', ['left', 'left', 'left']],
  ];
  for (const [name, kinds] of cases) {
    it(`${name} waiting at the stop lines: no collision and all exit within ${WAITING_BOUND_TICKS} ticks`, () => {
      const result = drain(atStopLines(kinds, 54, 0.2), WAITING_BOUND_TICKS);
      expect(result.collisions).toBe(0);
      expect(result.left, 'cars still in the world').toBe(0);
      expect(result.exitTicks).toHaveLength(kinds.length);
    });
  }
  it('four cars spawned together at tick 0 from all four approaches: no collision and all exit', () => {
    const fleets: Kind[][] = [['straight', 'straight', 'straight', 'straight'], ['left', 'left', 'left', 'left']];
    for (const kinds of fleets) {
      const world = createWorld({ ...quiet, spawnSchedule: entries(kinds) }, 1);
      step(world);
      expect(world.cars, 'all four spawned together').toHaveLength(4);
      const result = drain(world, 800);
      expect(result.collisions, kinds[0]).toBe(0);
      expect(result.left, `${kinds[0]}: cars still in the world`).toBe(0);
      expect(result.exitTicks).toHaveLength(4);
    }
  });
});

describe('R2-1 (D21a): a wreck never gives a live car priority', () => {
  it('a lower-id car that slows below 1 m/s in front of a higher-id wreck keeps yielding to it for 150 ticks', () => {
    const world = placed(quiet, entries(['straight', 'straight']), [{ s: 44.95, speed: 11 }, { s: 60 }]);
    world.cars[1] = { ...world.cars[1]!, approach: 'E', connected: false, wreckUntil: world.tick + 200 };
    world.v2v.seenSince['1'] = { '2': world.tick - 100 };
    const trace = advance(world, 150);
    expect(counters(world).collisions.total).toBe(0);
    const slow = trace.frames.findIndex(frame => frame[0]!.speed < 1);
    expect(slow, 'the car does slow below 1 m/s').toBeGreaterThan(-1);
    const stillYielding = trace.frames.slice(slow).every(frame => frame[0]!.yieldingTo === 2);
    expect(stillYielding, 'keeps yielding to the wreck').toBe(true);
    expect(cars(world)[0]!.speed, 'stopped short of the wreck').toBeLessThan(0.5);
  });
});
