import { routePose, makeRoute } from './routes.js';
import { addEvent } from './events.js';
import type { Car, World } from './types.js';

export interface Rect { x: number; y: number; heading: number; length: number; width: number }
export function overlaps(a: Rect, b: Rect): boolean {
  // SAT treats touching edges as non-overlap; only a positive interval intersection collides.
  for (const axis of [...axes(a), ...axes(b)]) {
    const [amin, amax] = project(a, axis), [bmin, bmax] = project(b, axis);
    if (amax <= bmin || bmax <= amin) return false;
  }
  return true;
}
export function footprintDistance(a: Rect, b: Rect): number {
  if (overlaps(a, b)) return 0;
  const av = corners(a), bv = corners(b);
  let best = Infinity;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    best = Math.min(best, segmentDistance(
      av[i]!, av[(i + 1) % 4]!, bv[j]!, bv[(j + 1) % 4]!,
    ));
  }
  return best;
}
// Footprints fit in a circle of radius hypot(2.25, 0.9) = 2.43 m, so centres more than 2 * 2.43 + 1 m apart
// can neither overlap nor be within the 1 m near-miss distance.
const BROAD_PHASE_M = 6;
export function expireWrecks(world: World): void {
  const expired = world.cars.filter(car => car.wreckUntil !== null && world.tick >= car.wreckUntil);
  for (const car of expired) {
    for (const key of world.activeNear) {
      const [left = -1, right = -1] = key.split(':').map(Number);
      const otherId = left === car.id ? right : right === car.id ? left : null;
      if (otherId !== null && world.cars.some(item => item.id === otherId)) {
        world.nearMisses++;
        addEvent(world, {
          type: 'nearMiss', tick: world.tick,
          carA: Math.min(car.id, otherId), carB: Math.max(car.id, otherId),
        });
      }
    }
    world.activeNear = world.activeNear.filter(key => !key.split(':').map(Number).includes(car.id));
    world.cars = world.cars.filter(item => item.id !== car.id);
  }
}
export function outcomesStep(world: World): void {
  const previousNear = new Set(world.activeNear);
  const pairs = new Set<string>(), collided = new Set<string>();
  const liveAtStart = new Set(world.cars.filter(car => car.wreckUntil === null).map(car => car.id));
  const rects = world.cars.map(rectFor);
  const keyOf = (a: Car, b: Car): string => `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
  for (let i = 0; i < world.cars.length; i++) for (let j = i + 1; j < world.cars.length; j++) {
    const a = world.cars[i]!, b = world.cars[j]!;
    const ra = rects[i]!, rb = rects[j]!, apart = Math.hypot(ra.x - rb.x, ra.y - rb.y) > BROAD_PHASE_M;
    const collision = !apart && overlaps(ra, rb);
    // footprintDistance is 0 for overlapping rectangles, so `close` only matters (and is only computed) without a collision.
    const close = !apart && !collision && footprintDistance(ra, rb) < 1;
    if (collision) {
      collided.add(keyOf(a, b));
      if (liveAtStart.has(a.id) || liveAtStart.has(b.id)) collide(world, a, b);
    } else if (close) pairs.add(keyOf(a, b));
    else if (previousNear.size > 0 && previousNear.has(keyOf(a, b))) recordNearMiss(world, a.id, b.id);
  }
  for (const key of previousNear) if (!pairs.has(key) && !collided.has(key)) {
    const [a = -1, b = -1] = key.split(':').map(Number);
    if (!world.cars.some(car => car.id === a) || !world.cars.some(car => car.id === b)) recordNearMiss(world, a, b);
  }
  world.activeNear = [...pairs];
}
function recordNearMiss(world: World, a: number, b: number): void {
  world.nearMisses++;
  addEvent(world, { type: 'nearMiss', tick: world.tick, carA: Math.min(a, b), carB: Math.max(a, b) });
}
type CollisionKind = 'connectedConnected' | 'connectedUnconnected' | 'unconnectedUnconnected';
function collide(world: World, a: Car, b: Car): void {
  const kind: CollisionKind = a.connected && b.connected ? 'connectedConnected'
    : a.connected || b.connected ? 'connectedUnconnected' : 'unconnectedUnconnected';
  world.collisionCounts[kind]++; world.collisionCounts.total++;
  addEvent(world, { type: 'collision', tick: world.tick, carA: a.id, carB: b.id, kind });
  // Wrecks last 40 ticks, which is 2 seconds at 20 ticks per second.
  for (const car of [a, b]) {
    if (car.wreckUntil !== null) continue;
    car.speed = 0; car.wreckUntil = world.tick + 40;
    // A wreck yields to no one: drop what it was giving way to.
    delete world.v2v.yieldingTo[String(car.id)]; delete world.v2v.conflicts[String(car.id)];
  }
}
function rectFor(car: Car): Rect {
  const pose = routePose(makeRoute(car.approach, car.route), car.s);
  return { x: pose.position.x, y: pose.position.y, heading: pose.heading, length: 4.5, width: 1.8 };
}
type V = { x: number; y: number };
function axes(r: Rect): V[] {
  return [
    { x: Math.cos(r.heading), y: Math.sin(r.heading) },
    { x: -Math.sin(r.heading), y: Math.cos(r.heading) },
  ];
}
function corners(r: Rect): V[] {
  const [u, v] = axes(r), l = r.length / 2, w = r.width / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({
    x: r.x + u!.x * x! * l + v!.x * y! * w,
    y: r.y + u!.y * x! * l + v!.y * y! * w,
  }));
}
function project(r: Rect, axis: V): [number, number] {
  const vals = corners(r).map(p => p.x * axis.x + p.y * axis.y);
  return [Math.min(...vals), Math.max(...vals)];
}
function segmentDistance(a: V, b: V, c: V, d: V): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}
function pointSegment(p: V, a: V, b: V): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1,
    ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function segmentsCross(a: V, b: V, c: V, d: V): boolean {
  const cross = (p: V, q: V, r: V) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = cross(a, b, c), o2 = cross(a, b, d), o3 = cross(c, d, a), o4 = cross(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  const on = (p: V, q: V, r: V) => Math.abs(cross(p, q, r)) < 1e-12
    && r.x >= Math.min(p.x, q.x) && r.x <= Math.max(p.x, q.x)
    && r.y >= Math.min(p.y, q.y) && r.y <= Math.max(p.y, q.y);
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}
