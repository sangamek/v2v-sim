import { routePose, makeRoute } from './routes.js';
import { addEvent } from './events.js';
import type { Car, World } from './types.js';

export interface Rect { x: number; y: number; heading: number; length: number; width: number }
export function overlaps(a: Rect, b: Rect): boolean {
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
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) best = Math.min(best, segmentDistance(av[i]!, av[(i + 1) % 4]!, bv[j]!, bv[(j + 1) % 4]!));
  return best;
}
export function outcomesStep(world: World): void {
  for (const car of [...world.cars]) if (car.wreckUntil !== null && world.tick >= car.wreckUntil) world.cars = world.cars.filter(c => c.id !== car.id);
  const previousNear = new Set(world.activeNear);
  const pairs = new Set<string>();
  for (let i = 0; i < world.cars.length; i++) for (let j = i + 1; j < world.cars.length; j++) {
    const a = world.cars[i]!, b = world.cars[j]!;
    const key = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
    const ra = rectFor(a), rb = rectFor(b), collision = overlaps(ra, rb), close = footprintDistance(ra, rb) < 1;
    if (collision) {
      pairs.add(key);
      if (a.wreckUntil === null || b.wreckUntil === null) collide(world, a, b);
    } else if (close) pairs.add(key);
    else if (!close && previousNear.has(key)) { world.nearMisses++; addEvent(world, { type: 'nearMiss', tick: world.tick, carA: a.id, carB: b.id }); }
  }
  world.activeNear = [...pairs];
}
function collide(world: World, a: Car, b: Car): void {
  const kind = a.connected && b.connected ? 'connectedConnected' : a.connected || b.connected ? 'connectedUnconnected' : 'unconnectedUnconnected';
  world.collisionCounts[kind]++; world.collisionCounts.total++;
  const pairType = kind as 'connectedConnected' | 'connectedUnconnected' | 'unconnectedUnconnected';
  addEvent(world, { type: 'collision', tick: world.tick, carA: a.id, carB: b.id, kind: pairType });
  for (const car of [a, b]) if (car.wreckUntil === null) { car.speed = 0; car.wreckUntil = world.tick + 40; }
}
function rectFor(car: Car): Rect {
  const pose = routePose(makeRoute(car.approach, car.route), car.s);
  return { x: pose.position.x, y: pose.position.y, heading: pose.heading, length: 4.5, width: 1.8 };
}
type V = { x: number; y: number };
function axes(r: Rect): V[] { return [{ x: Math.cos(r.heading), y: Math.sin(r.heading) }, { x: -Math.sin(r.heading), y: Math.cos(r.heading) }]; }
function corners(r: Rect): V[] {
  const [u, v] = axes(r), l = r.length / 2, w = r.width / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: r.x + u!.x * x! * l + v!.x * y! * w, y: r.y + u!.y * x! * l + v!.y * y! * w }));
}
function project(r: Rect, axis: V): [number, number] { const vals = corners(r).map(p => p.x * axis.x + p.y * axis.y); return [Math.min(...vals), Math.max(...vals)]; }
function segmentDistance(a: V, b: V, c: V, d: V): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}
function pointSegment(p: V, a: V, b: V): number { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
function segmentsCross(a: V, b: V, c: V, d: V): boolean {
  const cross = (p: V, q: V, r: V) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = cross(a, b, c), o2 = cross(a, b, d), o3 = cross(c, d, a), o4 = cross(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  const on = (p: V, q: V, r: V) => Math.abs(cross(p, q, r)) < 1e-12 && r.x >= Math.min(p.x, q.x) && r.x <= Math.max(p.x, q.x) && r.y >= Math.min(p.y, q.y) && r.y <= Math.max(p.y, q.y);
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}
