import { describe, expect, it } from 'vitest';
import { conflictStep } from '../../src/core/conflict.js';
import { makeRoute } from '../../src/core/routes.js';
import { broadcast, config, placed } from './helpers.js';

// D22: a pair stays in the waiting regime (id order) up to 2 m/s once either car gave way to the other on the
// previous tick. The link is read in both directions: car 1 must see that car 2 yielded to it, not only its own yield.
const firstSharedS = (a: 'N' | 'E', b: 'N' | 'E'): number => {
  const mine = makeRoute(a, 'straight'), theirs = makeRoute(b, 'straight');
  return Math.min(...mine.tiles.filter(t => theirs.tiles.includes(t)).map(t => mine.spans[t]![0]));
};

describe('waiting-regime memory reads the other car\'s previous yield', () => {
  it('car 2 yielded to car 1 last tick: at 1.5 m/s the id order holds although car 2 is first', () => {
    const north = firstSharedS('N', 'E'), east = firstSharedS('E', 'N'), v = 1.5;
    // East (id 2) is 1 s ahead of north (id 1) at the shared tile: the entry rule alone would make car 1 yield.
    // D26: both cars start outside the box (54.26) and short of it. Before D26 east sat at s = 54.76, inside the box,
    // where it now takes priority by commitment (tier 1 over tier 0) and the test no longer reached the id rule.
    const world = placed(config({ connectedPct: 100, densityPerMin: 2, sensorRangeM: 25 }), [
      { tick: 0, approach: 'N', route: 'straight', connected: true, speed: 11 },
      { tick: 0, approach: 'E', route: 'straight', connected: true, speed: 11 },
    ], [{ s: north - v * 4, speed: v }, { s: east - v * 3, speed: v }]);
    broadcast(world, 1);
    world.v2v.yieldingTo['2'] = 1;
    conflictStep(world);
    expect(world.v2v.yieldingTo['1'], 'car 1 does not give way').toBeUndefined();
    expect(world.v2v.yieldingTo['2'], 'car 2 keeps giving way to car 1').toBe(1);
  });
});
