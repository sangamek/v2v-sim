import { describe, expect, it } from 'vitest';
import { counters, createWorld } from '../../src/core/index.js';
import { advance, config, crossing, ofType, spawnIds, type Entry } from './helpers.js';

// A11: first-to-arrive-goes with a lower-id tie-break inside one tick (design section 7). Both cars are connected,
// the radio is perfect, and the sensor range is the minimum so only V2V can explain a decision.
const quiet = (schedule: Entry[]) => config({ densityPerMin: 2, sensorRangeM: 10, spawnSchedule: schedule });

function resolve(schedule: Entry[]) {
  const world = createWorld(quiet(schedule), 1);
  const trace = advance(world, 260);
  const yields = ofType(trace.events, 'yield');
  return { trace, world, ids: spawnIds(trace.events), yields };
}
/** Id of the car shown as yielding to `other` in `cars().yieldingTo` at some frame. */
const yieldsTo = (frames: ReturnType<typeof advance>['frames'], id: number): Set<number | null> =>
  new Set(frames.flatMap(frame => frame.filter(c => c.id === id).map(c => c.yieldingTo)));

describe('A11 yield and tie-break', () => {
  it('symmetric arrival (north and south left turns, same tick, speed and distance): the lower id goes', () => {
    const turns: Entry[] = [
      { tick: 0, approach: 'N', route: 'left', connected: true, speed: 11 },
      { tick: 0, approach: 'S', route: 'left', connected: true, speed: 11 },
    ];
    const { trace, world, ids, yields } = resolve(turns);
    expect(ids).toEqual({ N: 1, S: 2 });
    expect(yields.length, 'a yield event is emitted').toBeGreaterThan(0);
    expect(yields.every(e => e.carId === 2 && e.otherCarId === 1), 'only car 2 yields, to car 1').toBe(true);
    expect(yieldsTo(trace.frames, 2).has(1), 'cars().yieldingTo of car 2 shows car 1').toBe(true);
    expect([...yieldsTo(trace.frames, 1)], 'car 1 never yields').toEqual([null]);
    const predicted = ofType(trace.events, 'conflictPredicted').filter(e => e.carId === 1 || e.carId === 2);
    expect(predicted.length, 'the conflict is predicted').toBeGreaterThan(0);
    const tileOk = (t: number) => Number.isInteger(t) && t >= 0 && t < 16;
    expect(predicted.every(e => e.tiles.length > 0 && e.tiles.every(tileOk)), 'tiles are box tile numbers').toBe(true);
    expect(counters(world).collisions.total).toBe(0);
  });
  it('arrivals 0.36 tick apart (inside one tick) tie: the lower id goes although the other is earlier', () => {
    // East id 1 spawns at tick 0, north id 2 at tick 6: north is first to the shared tile by 0.36 tick.
    const { trace, world, ids, yields } = resolve(crossing(0, 6, true, true));
    expect(ids).toEqual({ E: 1, N: 2 });
    expect(yields.length).toBeGreaterThan(0);
    expect(yields.every(e => e.carId === ids.N && e.otherCarId === ids.E), 'north (earlier, id 2) yields').toBe(true);
    expect(yieldsTo(trace.frames, ids.N!).has(ids.E!)).toBe(true);
    expect([...yieldsTo(trace.frames, ids.E!)]).toEqual([null]);
    expect(counters(world).collisions.total).toBe(0);
  });
  it('arrivals 1.36 ticks apart (just over one tick): the earlier car goes even though its id is higher', () => {
    // East id 1 spawns at tick 0, north id 2 at tick 5: north is first by 1.36 ticks.
    const { trace, world, ids, yields } = resolve(crossing(0, 5, true, true));
    expect(ids).toEqual({ E: 1, N: 2 });
    expect(yields.length).toBeGreaterThan(0);
    expect(yields.every(e => e.carId === ids.E && e.otherCarId === ids.N), 'east (later, id 1) yields').toBe(true);
    expect(yieldsTo(trace.frames, ids.E!).has(ids.N!)).toBe(true);
    expect([...yieldsTo(trace.frames, ids.N!)]).toEqual([null]);
    expect(counters(world).collisions.total).toBe(0);
  });
  it('arrivals 7.6 ticks apart with the lower id first: the earlier car goes', () => {
    const { trace, ids, yields } = resolve(crossing(0, 14, true, true));
    expect(yields.length).toBeGreaterThan(0);
    expect(yields.every(e => e.carId === ids.N && e.otherCarId === ids.E), 'north (later, id 2) yields').toBe(true);
    expect([...yieldsTo(trace.frames, ids.E!)]).toEqual([null]);
  });
});
