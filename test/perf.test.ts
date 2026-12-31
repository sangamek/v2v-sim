import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { counters, createWorld, events, cars, step, tick } from '../src/core/index.js';
import { BUILDINGS } from '../src/core/geometry.js';
import { allRoutes, makeRoute, routePose } from '../src/core/routes.js';
import { sees, type Pose } from '../src/core/sensing.js';
import { APPROACHES, ROUTE_KINDS } from '../src/core/types.js';

// V2V-34: the core was sped up with memos and tables. These tests pin the optimised code to the pre-optimisation
// behaviour (golden values generated from commit 049260a) so that no result can drift.

const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** Golden: sha256 of [route without `index`, poses every 0.37 m from -1 to length + 1, and at the segment joins]. */
const ROUTE_GOLDEN: Record<string, string> = {
  'N-straight': '90427d5ca5ea09e0', 'N-left': '12871d410e1760f9', 'N-right': '1b079edf3a3ef06e',
  'E-straight': '45948fc5499c4d1f', 'E-left': 'b56f23ff2ff61cfd', 'E-right': '47cdc251dc56e4cb',
  'S-straight': 'eeaa9b0ced73a268', 'S-left': '502e4eff2880cde9', 'S-right': '975b0d61f9e704f1',
  'W-straight': '86cb679c3bcd42f6', 'W-left': '3add74d133acb202', 'W-right': '626a2e43174ae314',
};
function routeDigest(route: ReturnType<typeof makeRoute>): string {
  const { index: _index, ...rest } = route;
  const poses = [];
  for (let s = -1; s <= route.length + 1; s += 0.37) poses.push(routePose(route, s));
  for (const s of [0, route.entryEndS, route.outboundStartS, route.length]) poses.push(routePose(route, s));
  return sha([rest, poses]);
}
const isDeepFrozen = (value: unknown): boolean => value === null || typeof value !== 'object'
  || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));

describe('V2V-34 route table', () => {
  // Kills: wrong cache key (two routes share a slot), stale entry, wrong index arithmetic.
  it('returns, for every approach and kind, a route equal to the pre-optimisation one', () => {
    expect(allRoutes()).toHaveLength(12);
    for (const route of allRoutes()) expect(routeDigest(route), route.id).toBe(ROUTE_GOLDEN[route.id]);
  });
  // Kills: a cache that builds a fresh object per call, or hands out a different object for the same key.
  it('is a stable table: the same object each call, a distinct object per route, indices 0..11 unique', () => {
    const seen = new Set<unknown>();
    for (const approach of APPROACHES) for (const kind of ROUTE_KINDS) {
      const route = makeRoute(approach, kind);
      expect(makeRoute(approach, kind)).toBe(route);
      expect(route.id).toBe(`${approach}-${kind}`);
      expect(route.index).toBe(APPROACHES.indexOf(approach) * 3 + ROUTE_KINDS.indexOf(kind));
      seen.add(route);
    }
    expect(seen.size).toBe(12);
  });
  // Kills: removing the freeze (a caller mutating a shared route would corrupt every later run).
  it('shares only deeply frozen routes', () => {
    for (const route of allRoutes()) expect(isDeepFrozen(route), route.id).toBe(true);
    expect(() => { (makeRoute('N', 'left').tiles as number[]).push(99); }).toThrow(TypeError);
  });
  // Kills: the segment memo returning the wrong length or heading (for example one keyed on the wrong point).
  it('matches a direct computation of position and heading on every straight segment', () => {
    for (const route of allRoutes()) {
      const [a, b] = route.points as [{ x: number; y: number }, { x: number; y: number }];
      const length = Math.hypot(a.x - b.x, a.y - b.y);
      if (route.radius !== null) continue;
      for (const s of [0, 0.5, 30, length - 0.01, length, length + 5]) {
        const f = Math.max(0, Math.min(1, Math.max(0, Math.min(route.length, s)) / length));
        const pose = routePose(route, s);
        expect(pose.position).toEqual({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
        expect(pose.heading).toBe(Math.atan2(b.y - a.y, b.x - a.x));
      }
    }
  });
});

/** The pre-optimisation sensing test, verbatim (commit 049260a), as the reference for the optimised `sees`. */
function referenceSees(observer: Pose, target: Pose, rangeM: number): boolean {
  const HL = 2.25, HW = 0.9;
  const ux = Math.cos(observer.heading), uy = Math.sin(observer.heading);
  const from = { x: observer.x + ux * HL, y: observer.y + uy * HL };
  if (Math.hypot(target.x - from.x, target.y - from.y) > rangeM + 3) return false;
  const tx = Math.cos(target.heading), ty = Math.sin(target.heading), vx = -ty, vy = tx;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({
    x: target.x + tx * a! * HL + vx * b! * HW, y: target.y + ty * a! * HL + vy * b! * HW,
  }));
  const crosses = (p: { x: number; y: number }): boolean => BUILDINGS.some(box => {
    let t0 = 0, t1 = 1;
    const axes = [[from.x, p.x - from.x, box.minX, box.maxX], [from.y, p.y - from.y, box.minY, box.maxY]] as const;
    for (const [q, d, lo, hi] of axes) {
      if (d === 0) { if (q <= lo || q >= hi) return false; continue; }
      const u = (lo - q) / d, v = (hi - q) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      if (t0 >= t1) return false;
    }
    return true;
  });
  return corners.some(p => {
    const dx = p.x - from.x, dy = p.y - from.y, dist = Math.hypot(dx, dy);
    if (dist > rangeM) return false;
    return (dist === 0 || (dx * ux + dy * uy) / dist >= 0.5) && !crosses(p);
  });
}

describe('V2V-34 sensing', () => {
  // Kills: a cheap pre-rejection that is too tight (off by one at range + 3), an allocation-free building test
  // that differs from the original, and corners built in a different order.
  it('sees() equals the original over a grid of poses, ranges and the range + 3 boundary', () => {
    let state = 12345, visible = 0, total = 0;
    const next = (): number => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    const ranges = [10, 25, 60];
    // Cars drive on the two roads (one coordinate within the lane band), where sightings, FOV and building cuts all occur.
    const onRoad = (): Pose => {
      const along = next() * 120 - 60, across = next() * 7 - 3.5, flip = next() < 0.5;
      return { x: flip ? along : across, y: flip ? across : along, heading: (next() - 0.5) * 2 * Math.PI };
    };
    for (let i = 0; i < 6000; i++) {
      const observer = onRoad(), target = onRoad();
      const range = ranges[i % 3]!;
      const expected = referenceSees(observer, target, range);
      expect(sees(observer, target, range)).toBe(expected);
      total++; if (expected) visible++;
    }
    expect(visible).toBeGreaterThan(100); // the grid exercises both outcomes
    expect(visible).toBeLessThan(total);
    for (const range of ranges) for (const edge of [-1e-3, -1e-9, 0, 1e-9, 1e-3, 1]) {
      const observer: Pose = { x: -30, y: 1.75, heading: 0 };
      const target: Pose = { x: -30 + 2.25 + range + 3 + edge, y: 1.75, heading: 0 };
      expect(sees(observer, target, range)).toBe(referenceSees(observer, target, range));
      const above: Pose = { x: -30, y: 1.75, heading: 0 }, up: Pose = { x: -30 + 2.25, y: 1.75 - range - 3 - edge, heading: 1 };
      expect(sees(above, up, range)).toBe(referenceSees(above, up, range));
    }
  });
});

/** Golden whole-run digests from commit 049260a: events and car views every 8 ticks, plus the final counters. */
const RUN_GOLDEN: [number[], number, string, number, number][] = [
  [[100, 0, 100, 12, 25], 1001, 'b42b163baacf9989', 0, 9],
  [[100, 60, 100, 30, 25], 1002, '3743b5c290071cb4', 0, 4],
  [[50, 20, 300, 30, 25], 1003, 'ada2cfc3170a1a32', 0, 20],
  [[0, 0, 100, 30, 10], 1004, '66d75fdb1cf4c755', 2, 17],
  [[100, 90, 100, 30, 25], 1005, '5698adaf74b8259b', 0, 4],
  [[25, 10, 0, 20, 60], 1006, '7b6476b0934c97e9', 0, 23],
];
describe('V2V-34 whole-run equivalence', () => {
  // Kills: a shared route-pair slot collision (sharedTiles), a stale or mis-keyed estimate or occupancy memo, a changed
  // collision or near-miss evaluation (lazy `close`, per-car rectangles), and any change to sensing or messaging output.
  it.each(RUN_GOLDEN)('config %j seed %i reproduces the pre-optimisation run exactly', (c, seed, hash, collisions, near) => {
    const world = createWorld({ connectedPct: c[0]!, lossPct: c[1]!, latencyMs: c[2]!, densityPerMin: c[3]!, sensorRangeM: c[4]! }, seed);
    const h = createHash('sha256');
    for (let t = 0; t < 2400; t++) {
      step(world);
      if (t % 8 === 7) h.update(JSON.stringify(events(world, tick(world) - 8))).update(JSON.stringify(cars(world)));
    }
    h.update(JSON.stringify(counters(world)));
    expect(h.digest('hex').slice(0, 16)).toBe(hash);
    expect(counters(world).collisions.total).toBe(collisions);
    expect(counters(world).nearMisses).toBe(near);
  }, 60000);
});
