import { describe, expect, it } from 'vitest';
import { counters, createWorld } from '../../src/core/index.js';
import { advance, config } from './helpers.js';

// A1 (H1, reduced) and A2 (baseline). T4 runs the full 20-seed version of A1.
const SEEDS = [1001, 1002, 1003], DENSITIES = [6, 12, 20], TICKS = 2400; // 120 s

const memo = new Map<number, ReturnType<typeof compute>>();
const runs = (connectedPct: number) => {
  if (!memo.has(connectedPct)) memo.set(connectedPct, compute(connectedPct));
  return memo.get(connectedPct)!;
};
function compute(connectedPct: number) {
  return SEEDS.flatMap(seed => DENSITIES.map(densityPerMin => {
    const world = createWorld(config({ connectedPct, densityPerMin }), seed);
    advance(world, TICKS, false);
    const c = counters(world);
    return {
      seed, densityPerMin, collisions: c.collisions.total, sent: c.messagesSent, spawned: c.spawned, exited: c.exited,
    };
  }));
}

describe('A1 H1 reduced: full V2V on a perfect radio', () => {
  it('has zero collisions for seeds 1001-1003 at densities 6, 12 and 20 over 120 s', () => {
    const rows = runs(100);
    expect(rows.filter(r => r.collisions > 0), 'runs with collisions').toEqual([]);
    expect(rows.filter(r => r.sent === 0), 'runs where V2V never sent a message').toEqual([]);
  });
  it('still moves traffic: zero collisions are not bought by stopping the intersection', () => {
    // Sanity floor, not a design number: at least a quarter of spawned cars leave within 120 s.
    const rows = runs(100);
    expect(rows.filter(r => r.exited < 0.25 * r.spawned), 'runs that barely moved').toEqual([]);
  });
});

describe('A2 baseline: nobody connected', () => {
  it('collides at least once across the same 9 runs, so the setup can collide at all', () => {
    const rows = runs(0);
    expect(rows.reduce((sum, r) => sum + r.collisions, 0)).toBeGreaterThanOrEqual(1);
    expect(rows.every(r => r.sent === 0), 'unconnected cars send nothing').toBe(true);
  });
});
