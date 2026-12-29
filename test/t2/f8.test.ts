import { describe, expect, it } from 'vitest';
import { counters, createWorld, step, type World } from '../../src/core/index.js';
import { conflictStep } from '../../src/core/conflict.js';
import { makeRoute } from '../../src/core/routes.js';
import { broadcast, config, placed, type Entry } from './helpers.js';

// F8 (D26): commitment tiers, in-box stickiness and the hold before the box. The first block ports the R3-1 hand-built
// cases; the rest probe each rule at its threshold.
type Kind = 'straight' | 'left' | 'right';
const APPROACHES = ['N', 'E', 'S', 'W'] as const;
const quiet = config({ connectedPct: 100, densityPerMin: 2, sensorRangeM: 25 });
const entries = (kinds: Kind[]): Entry[] =>
  kinds.map((route, i) => ({ tick: 0, approach: APPROACHES[i]!, route, connected: true, speed: 11 }));
const firstSharedS = (a: 'N' | 'E', b: 'N' | 'E'): number => {
  const mine = makeRoute(a, 'straight'), theirs = makeRoute(b, 'straight');
  return Math.min(...mine.tiles.filter(t => theirs.tiles.includes(t)).map(t => mine.spans[t]![0]));
};
function drain(world: World, limit: number): { collisions: number; left: number } {
  for (let i = 0; i < limit && world.cars.length > 0; i++) step(world);
  return { collisions: counters(world).collisions.total, left: world.cars.length };
}
const worldAt = (kinds: Kind[], placement: { s: number; speed: number }[]): World => {
  const world = placed(quiet, entries(kinds), placement);
  broadcast(world, 1);
  return world;
};

describe('R3-1 (D26): a car already inside a shared tile keeps priority over a waiting car', () => {
  // North (id 1) is short of the first shared tile (54.26), east (id 2) is already inside it. At 5 m/s the 1.79 m stop
  // distance does not fit in the 0.26 m gap at s = 54, so that speed starts 2 m further back; s = 54 at 5 m/s is outside
  // the can-stop rule (reported in the receipt).
  const gap = firstSharedS('N', 'E');
  for (const [v, north] of [[0.5, 54], [1.4, 54], [2, 54], [5, 52]] as const) {
    it(`north (id 1) at s = ${north} short of the tile, east (id 2) inside it at 58, both at ${v} m/s: no collision`, () => {
      expect(north).toBeLessThan(gap);
      const world = worldAt(['straight', 'straight'], [{ s: north, speed: v }, { s: 58, speed: v }]);
      const result = drain(world, 600);
      expect(result.collisions).toBe(0);
      expect(result.left, 'cars still in the world').toBe(0);
    });
  }
  // Before D26 this collided at tick 82. Holding the yielders before the box keeps the four cars from jamming it.
  it('four straight cars at s = 54.25, speed 0: no collision and all exit', () => {
    const result = drain(worldAt(['straight', 'straight', 'straight', 'straight'], Array(4).fill({ s: 54.25, speed: 0 })), 800);
    expect(result.collisions).toBe(0);
    expect(result.left).toBe(0);
  });
  it('four straight cars at s = 54.2 and 1.5 m/s: no collision', () => {
    const result = drain(worldAt(['straight', 'straight', 'straight', 'straight'], Array(4).fill({ s: 54.2, speed: 1.5 })), 800);
    expect(result.collisions).toBe(0);
  });
  it('a car at s = 53.8 and 1.5 m/s that was yielding to a car already inside the tile at 58 does not go', () => {
    const world = worldAt(['straight', 'straight'], [{ s: 53.8, speed: 1.5 }, { s: 58, speed: 1.5 }]);
    world.v2v.yieldingTo['1'] = 2;
    const result = drain(world, 600);
    expect(result.collisions).toBe(0);
    expect(result.left).toBe(0);
  });
  it('wherever every car can still stop before its first shared tile: no collision and all exit (grid)', () => {
    const sets: Kind[][] = [
      ['straight', 'straight', 'straight', 'straight'], ['left', 'left', 'left', 'left'], ['right', 'right', 'right', 'right'],
      ['straight', 'left', 'right', 'straight'], ['left', 'straight', 'left', 'straight'], ['straight', 'straight', 'straight'],
      ['straight', 'left', 'right'], ['right', 'right', 'right'],
    ];
    const failures: string[] = [];
    for (const kinds of sets) for (const s of [47, 50, 52, 53, 54]) for (const speed of [0, 0.5, 1, 1.5]) {
      const routes = kinds.map((kind, i) => makeRoute(APPROACHES[i]!, kind));
      const canStop = routes.every((r, i) => {
        const gaps = routes.flatMap((o, j) => (j === i ? [] : r.tiles.filter(t => o.tiles.includes(t)).map(t => r.spans[t]![0] - s)));
        return gaps.length === 0 || speed ** 2 / 14 <= Math.min(...gaps);
      });
      if (!canStop) continue;
      const result = drain(worldAt(kinds, kinds.map(() => ({ s, speed }))), 800);
      if (result.collisions || result.left) failures.push(`${kinds.join(',')} s=${s} v=${speed}: ${JSON.stringify(result)}`);
    }
    expect(failures).toEqual([]);
  });
});

// ---- D26 rule tests: two cars on chosen routes, one decision (`conflictStep`), read `yieldingTo` ----
type Spec = { approach: 'N' | 'E' | 'S' | 'W'; route: Kind; s: number; speed: number };
const STOP_BUFFER = 0.2, BRAKE = 7;
const routeOf = (spec: Pick<Spec, 'approach' | 'route'>) => makeRoute(spec.approach, spec.route);
const boxStart = (r: ReturnType<typeof makeRoute>): number => r.spans[r.tiles[0]!]![0];
/** First route position of a tile shared by the two specs' routes, for the first spec. */
const firstShared = (a: Pick<Spec, 'approach' | 'route'>, b: Pick<Spec, 'approach' | 'route'>): number => {
  const mine = routeOf(a), theirs = routeOf(b);
  return Math.min(...mine.tiles.filter(t => theirs.tiles.includes(t)).map(t => mine.spans[t]![0]));
};
/** Car ids follow the order of `specs` (1, 2). Every car is connected and heard with age 0, so estimates are exact. */
function pairWorld(specs: Spec[]): World {
  const world = placed(quiet, specs.map(s => ({ tick: 0, approach: s.approach, route: s.route, connected: true, speed: 11 })), specs);
  broadcast(world, 0);
  return world;
}
const decide = (specs: Spec[], prior: Record<string, number> = {}): Record<string, number> => {
  const world = pairWorld(specs);
  world.v2v.yieldingTo = { ...prior }; // drop what the setup step decided with the cars still at the spawn point
  conflictStep(world);
  return { ...world.v2v.yieldingTo };
};

describe('D26 commitment tiers: the more committed car of a pair goes', () => {
  // Fixtures put the fallback rule (id order or entry tie) on the wrong side, so only the tier decides the outcome.
  // North and east straight: both enter the box at 54.26; north's first shared tile starts there, east's at 57.76.
  const N = { approach: 'N', route: 'straight' } as const, E = { approach: 'E', route: 'straight' } as const;
  const northTile = firstShared(N, E), eastTile = firstShared(E, N);

  it('tier 3 beats tier 2: east (id 2) inside the shared tile goes against north (id 1) that cannot stop', () => {
    // Both crawl (below 1 m/s), so without tiers the id rule would make east (id 2) yield. North is 0.03 m short of its
    // tile at 0.9 m/s, which needs 0.058 m to stop: tier 2. East is tier 3 from the tile start (and tier 1 before it).
    const north = { ...N, s: northTile - 0.03, speed: 0.9 };
    const east = (offset: number) => ({ ...E, s: eastTile + offset, speed: 0.5 });
    expect(decide([north, east(-0.05)]), 'east 0.05 m short of its tile: tier 1, north goes').toEqual({ '2': 1 });
    expect(decide([north, east(0)]), 'east at the tile start').toEqual({ '1': 2 });
    expect(decide([north, east(1e-6)]), 'east just inside').toEqual({ '1': 2 });
  });
  it('tier 2 beats tier 1: north (id 2) that cannot stop goes against east (id 1) in the box', () => {
    const east = { ...E, s: eastTile - 0.26, speed: 0.5 }; // in the box, short of its tile
    const gap = 3.5; // v^2 / 14 for 7 m/s
    const at = (distance: number) => ({ ...N, s: northTile - distance, speed: 7 });
    expect(northTile - at(gap).s, 'fixture holds the distance exactly').toBe(gap);
    expect(decide([east, at(gap - 1e-6)]), 'cannot stop: north goes').toEqual({ '1': 2 });
    expect(decide([east, at(gap)]), 'stops exactly at the tile: north is outside the box and yields').toEqual({ '2': 1 });
    expect(decide([east, at(gap + 1e-6)]), 'can stop: north yields').toEqual({ '2': 1 });
  });
  it('tier 1 beats tier 0: west (id 1) outside the box arrives first but north (id 2) already in it goes', () => {
    const box = boxStart(routeOf(N)), v = 1.2; // v^2 / 14 = 0.103 m: closer than that to the box start, north cannot stop
    const west = { approach: 'W', route: 'left', s: 50, speed: 8 } as const;
    const north = (s: number) => ({ approach: 'N', route: 'right', s, speed: v }) as const;
    expect(decide([west, north(box - 0.11)]), 'north just outside the box: west is earlier and goes').toEqual({ '2': 1 });
    expect(decide([west, north(box)]), 'north at the box start').toEqual({ '1': 2 });
    expect(decide([west, north(box + 1e-6)]), 'north just inside').toEqual({ '1': 2 });
  });
});

describe('D26 in-box stickiness: last tick\'s order holds between cars at the same tier', () => {
  // North right (id 1) and west left (id 2) are both inside the box, short of their first shared tiles, and can stop.
  const north = (s: number) => ({ approach: 'N', route: 'right', s, speed: 3 }) as const;
  const west = (s: number) => ({ approach: 'W', route: 'left', s, speed: 3 }) as const;
  it('north gave way to west last tick: it still does although north would reach the tile first', () => {
    const specs = [north(55), west(55.5)];
    expect(decide(specs), 'no prior: the earlier north goes').toEqual({ '2': 1 });
    expect(decide(specs, { '1': 2 }), 'north yielded to west: that holds').toEqual({ '1': 2 });
  });
  it('west gave way to north last tick (read from the other car\'s side): it still does although west is earlier', () => {
    const specs = [north(55), west(57.3)];
    expect(decide(specs), 'no prior: the earlier west goes').toEqual({ '1': 2 });
    expect(decide(specs, { '2': 1 }), 'west yielded to north: that holds').toEqual({ '2': 1 });
  });
});

describe('D26 rule 3: a mutual prior link carries no order', () => {
  it('both cars gave way to each other last tick: the pair is decided afresh and exactly one gives way', () => {
    // North right (id 1) and west left (id 2), both inside the box and able to stop; north is clearly earlier.
    const specs = [{ approach: 'N', route: 'right', s: 55, speed: 3 }, { approach: 'W', route: 'left', s: 55.5, speed: 3 }] as const;
    expect(decide([...specs], { '1': 2, '2': 1 })).toEqual({ '2': 1 });
  });
});

describe('D26 hold before the box', () => {
  // North (id 1) crawls at 0.5 m/s inside the shared tiles; east (id 2) must give way. Its cap is the fastest speed
  // from which it still arrives after north has cleared the binding tile (tile 9: north leaves it at its span end) plus
  // the 0.5 s margin, and it must stop STOP_BUFFER before the stop line: the box for a car outside it, the first
  // shared tile for a car already inside.
  const north = { approach: 'N', route: 'straight', s: 58, speed: 0.5 } as const;
  const east = (s: number, speed: number) => ({ approach: 'E', route: 'straight', s, speed }) as const;
  const clearS = makeRoute('N', 'straight').spans[9]![1] - 58; // metres north still has to travel in tile 9
  const clearTime = clearS / 0.5 + 0.5;
  const eastCap = (s: number, speed: number): number => {
    const world = pairWorld([north, east(s, speed)]);
    const cap = conflictStep(world).get(2);
    expect(cap, 'east gives way').toBeDefined();
    return cap!;
  };
  const box = boxStart(makeRoute('E', 'straight')), tile = firstShared(east(0, 0), north);
  it('a car outside the box that gives way is capped to stop before the box, not before the shared tile', () => {
    expect(tile).toBeGreaterThan(box + 3);
    for (const s of [44, 50]) {
      expect(eastCap(s, 6), `east at ${s}`).toBeCloseTo((box - s - STOP_BUFFER) / clearTime, 9);
    }
  });
  it('a car already in the box keeps the tile-based stop', () => {
    expect(eastCap(55, 1)).toBeCloseTo((tile - 55 - STOP_BUFFER) / clearTime, 9);
  });
});

describe('D26 end to end: slow car entering just ahead of a fast one', () => {
  const collisions = (density: number, seed: number): number => {
    const world = createWorld(config({ connectedPct: 100, densityPerMin: density }), seed);
    for (let i = 0; i < 3000; i++) step(world);
    return counters(world).collisions.total;
  };
  it('density 12, 100% connected, perfect radio, seed 6: no collision in 3000 ticks', () => {
    expect(collisions(12, 6)).toBe(0);
  });
  it('density 12, seed 1002: no collision in 3000 ticks', () => {
    expect(collisions(12, 1002)).toBe(0);
  });
});
