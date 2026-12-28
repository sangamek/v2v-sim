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
function cornersOf(p: Pose): Pt[] {
  const ux = Math.cos(p.heading), uy = Math.sin(p.heading), vx = -uy, vy = ux;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({
    x: p.x + ux * a! * HALF_LENGTH + vx * b! * HALF_WIDTH, y: p.y + uy * a! * HALF_LENGTH + vy * b! * HALF_WIDTH,
  }));
}
function crossesBuilding(a: Pt, b: Pt): boolean {
  return BUILDINGS.some(box => {
    let t0 = 0, t1 = 1;
    const axes = [[a.x, b.x - a.x, box.minX, box.maxX], [a.y, b.y - a.y, box.minY, box.maxY]] as const;
    for (const [p, d, lo, hi] of axes) {
      if (d === 0) { if (p <= lo || p >= hi) return false; continue; }
      const u = (lo - p) / d, v = (hi - p) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      if (t0 >= t1) return false;
    }
    return true;
  });
}
/** Seen when any corner of the target is in range, in the field of view and has a line clear of buildings. */
export function sees(observer: Pose, target: Pose, rangeM: number): boolean {
  const ux = Math.cos(observer.heading), uy = Math.sin(observer.heading);
  const from = { x: observer.x + ux * HALF_LENGTH, y: observer.y + uy * HALF_LENGTH };
  if (Math.hypot(target.x - from.x, target.y - from.y) > rangeM + 3) return false;
  return cornersOf(target).some(p => {
    const dx = p.x - from.x, dy = p.y - from.y, dist = Math.hypot(dx, dy);
    if (dist > rangeM) return false;
    return (dist === 0 || (dx * ux + dy * uy) / dist >= COS_HALF_FOV) && !crossesBuilding(from, p);
  });
}

/** Updates who each live car sees. Emits `detected` on the first tick of a sighting. */
export function sensingStep(world: World): void {
  const poses = new Map(world.cars.map(car => [car.id, poseOf(car)]));
  const range = world.config.sensorRangeM;
  for (const observer of world.cars) {
    if (observer.wreckUntil !== null) continue;
    const key = String(observer.id), seen = world.v2v.seenSince[key] ??= {};
    for (const other of world.cars) {
      if (other === observer) continue;
      const visible = sees(poses.get(observer.id)!, poses.get(other.id)!, range);
      const otherKey = String(other.id);
      if (!visible) delete seen[otherKey];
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
