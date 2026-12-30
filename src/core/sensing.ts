import { BUILDINGS } from './geometry.js';
import { addEvent } from './events.js';
import { makeRoute, routePose } from './routes.js';
import type { Car, World } from './types.js';

const HALF_LENGTH = 2.25, HALF_WIDTH = 0.9;
const COS_HALF_FOV = 0.5; // 120 degree field of view: cos 60 degrees, exact so a corner at 60.0 degrees is seen
/** Reaction delay: 0.3 s from the first tick a car is seen to the first tick the driver can act on it. */
export const REACTION_TICKS = 6;
interface Pt { x: number; y: number }
export interface Pose { x: number; y: number; heading: number }

const poseOf = (car: Car): Pose => {
  const pose = routePose(makeRoute(car.approach, car.route), car.s);
  return { x: pose.position.x, y: pose.position.y, heading: pose.heading };
};
const CORNER_SIGNS: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
function cornersOf(p: Pose): Pt[] {
  const ux = Math.cos(p.heading), uy = Math.sin(p.heading), vx = -uy, vy = ux;
  return CORNER_SIGNS.map(([a, b]) => ({
    x: p.x + ux * a * HALF_LENGTH + vx * b * HALF_WIDTH, y: p.y + uy * a * HALF_LENGTH + vy * b * HALF_WIDTH,
  }));
}
function crossesBuilding(a: Pt, b: Pt): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const box of BUILDINGS) {
    let t0 = 0, t1 = 1, hit = true;
    for (let axis = 0; axis < 2; axis++) {
      const p = axis === 0 ? a.x : a.y, d = axis === 0 ? dx : dy;
      const lo = axis === 0 ? box.minX : box.minY, hi = axis === 0 ? box.maxX : box.maxY;
      if (d === 0) { if (p <= lo || p >= hi) { hit = false; break; } continue; }
      const u = (lo - p) / d, v = (hi - p) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      if (t0 >= t1) { hit = false; break; }
    }
    if (hit) return true;
  }
  return false;
}
/** Seen when any corner of the target is in range, in the field of view and has a line clear of buildings. */
export function sees(observer: Pose, target: Pose, rangeM: number): boolean {
  return seesCorners(observer, target, rangeM, () => cornersOf(target));
}
/** `sees` with the target's corners supplied lazily, so a sweep over observers builds them at most once per target. */
function seesCorners(observer: Pose, target: Pose, rangeM: number, corners: () => Pt[]): boolean {
  const ux = Math.cos(observer.heading), uy = Math.sin(observer.heading);
  const from = { x: observer.x + ux * HALF_LENGTH, y: observer.y + uy * HALF_LENGTH };
  const reach = rangeM + 3;
  // Cheap rejection with a margin far above rounding error; the exact hypot test below stays authoritative.
  if (Math.abs(target.x - from.x) > reach + 1e-6 || Math.abs(target.y - from.y) > reach + 1e-6) return false;
  if (Math.hypot(target.x - from.x, target.y - from.y) > reach) return false;
  return corners().some(p => {
    const dx = p.x - from.x, dy = p.y - from.y, dist = Math.hypot(dx, dy);
    if (dist > rangeM) return false;
    return (dist === 0 || (dx * ux + dy * uy) / dist >= COS_HALF_FOV) && !crossesBuilding(from, p);
  });
}

/** Updates who each live car sees. Emits `detected` on the first tick of a sighting. */
export function sensingStep(world: World): void {
  const poses = new Map(world.cars.map(car => [car.id, poseOf(car)]));
  const range = world.config.sensorRangeM;
  const cornerCache = new Map<number, Pt[]>();
  const cornersFor = (id: number): Pt[] => {
    let corners = cornerCache.get(id);
    if (!corners) { corners = cornersOf(poses.get(id)!); cornerCache.set(id, corners); }
    return corners;
  };
  for (const observer of world.cars) {
    if (observer.wreckUntil !== null) continue;
    const key = String(observer.id), seen = world.v2v.seenSince[key] ??= {};
    for (const other of world.cars) {
      if (other === observer) continue;
      const visible = seesCorners(poses.get(observer.id)!, poses.get(other.id)!, range, () => cornersFor(other.id));
      const otherKey = String(other.id);
      if (!visible) { if (seen[otherKey] !== undefined) delete seen[otherKey]; }
      else if (seen[otherKey] === undefined) {
        seen[otherKey] = world.tick;
        addEvent(world, { type: 'detected', tick: world.tick, carId: observer.id, otherCarId: other.id });
      }
    }
  }
  const alive = new Set(world.cars.map(car => String(car.id)));
  for (const key of Object.keys(world.v2v.seenSince)) {
    if (!alive.has(key)) { delete world.v2v.seenSince[key]; continue; }
    for (const other of Object.keys(world.v2v.seenSince[key]!)) {
      if (!alive.has(other)) delete world.v2v.seenSince[key]![other];
    }
  }
}
/** Cars `observer` may act on this tick: seen for at least the reaction delay. */
export function actionableSightings(world: World, observerId: number): number[] {
  const seen = world.v2v.seenSince[String(observerId)] ?? {};
  return Object.entries(seen).filter(([, since]) => world.tick - since >= REACTION_TICKS).map(([id]) => Number(id));
}
