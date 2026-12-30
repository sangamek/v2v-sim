import { describe, expect, it } from 'vitest';
import { counters, createWorld, step } from '../../src/core/index.js';
import { TOUR } from '../../src/scenarios/index.js';
import { advance, ofType, type Trace } from './helpers.js';

// F10 (V2V-16): a message in flight to a car that then crashes is not delivered to the wreck, and a wreck's inbox is
// emptied. Tour scene 6 (800 ms latency, seed 8) crashes connected cars with many messages in flight.
const scene6 = TOUR[5]!;
const WRECK_TICKS = 40;

function crashes(trace: Trace): { id: number; tick: number }[] {
  return ofType(trace.events, 'collision').flatMap(e => [{ id: e.carA, tick: e.tick }, { id: e.carB, tick: e.tick }]);
}

describe('F10 no delivery to wrecked cars', () => {
  const world = createWorld(scene6.config, scene6.seed!);
  const trace = advance(world, 2400, false);
  const hits = crashes(trace);

  it('crashes a connected car in the scene 6 run', () => {
    expect(hits.length).toBeGreaterThan(0);
  });
  it('delivers nothing to a car while it is wrecked, and the delivered counter matches the delivered events', () => {
    const delivered = ofType(trace.events, 'msgDelivered');
    const toWreck = delivered.filter(e => hits.some(h => h.id === e.receiver && e.tick > h.tick && e.tick < h.tick + WRECK_TICKS));
    expect(toWreck).toEqual([]);
    expect(counters(world).messagesDelivered).toBe(delivered.length);
  });
  it('empties the inbox of a wreck from the tick after the crash', () => {
    const w = createWorld(scene6.config, scene6.seed!);
    let first: number | null = null;
    for (let i = 0; i < 2400 && first === null; i++) {
      step(w);
      const hit = w.cars.find(car => car.wreckUntil !== null);
      if (hit) first = hit.id;
    }
    expect(first, 'a crash happens').not.toBeNull();
    step(w);
    for (const car of w.cars.filter(c => c.wreckUntil !== null)) {
      expect(w.v2v.inbox[String(car.id)] ?? {}, `inbox of wreck ${car.id}`).toEqual({});
    }
  });
});
