import { addEvent } from './events.js';
import { actionableSightings } from './sensing.js';
import { makeRoute, type Route } from './routes.js';
import { STALE_AGE_TICKS } from './v2v.js';
import { DT, type Bsm, type Car, type World } from './types.js';
import { sameLeg } from './movement.js';

/** A car predicted to hold its speed is never assumed slower than this (m/s), so a stopped car's times stay finite. */
const FLOOR_SPEED = 0.5;
const MAX_ACCEL = 2.5;
const QUIET_TICKS = 20;
/** Two cars conflict if they need a tile within this many seconds of each other. */
const MARGIN_S = 0.5;
/** A message older than 0.5 s widens the sender's occupancy interval by this much on each side. */
const STALE_WIDEN_S = 0.3;
/** A yielding car stops this far before the first tile it must not enter. */
const STOP_BUFFER_M = 0.2;
/**
 * Cars slower than this count as waiting. Waiting cars rank by id, which is acyclic; ranking each pair by its own
 * arrival times can make four cars waiting at four stop lines each yield to the next one forever.
 */
const WAITING_SPEED = 1;
/** A yield that needs more braking than this (m/s²) is not feasible; the other car must yield instead. */
const FEASIBLE_DECEL = 6;

/** What one car believes about another (or itself): position along its route and speed at "now". */
interface Est {
  id: number; route: Route; s: number; speed: number; accel: number; wreck: boolean; stale: boolean;
  /** Per-tick memo of `occupancy` by tile; an estimate is rebuilt every tick. */
  memo?: Map<number, Interval | null>;
}
type Interval = [number, number];

const fromCar = (car: Car): Est => ({
  id: car.id, route: makeRoute(car.approach, car.route), s: car.s, speed: car.speed, accel: 0,
  wreck: car.wreckUntil !== null, stale: false,
});
/** Extrapolates a message at constant speed along its route tiles to the current tick. */
function fromBsm(world: World, msg: Bsm): Est {
  const route = makeRoute(msg.approach, msg.route), ticks = world.tick - msg.tSent;
  return {
    id: msg.sender, route, s: Math.min(route.length, msg.s + msg.speed * ticks * DT), speed: msg.speed,
    accel: Math.max(0, Math.min(MAX_ACCEL, msg.accel)), wreck: false, stale: ticks > STALE_AGE_TICKS,
  };
}
/** Time and final speed to cover `dist` from speed `v`: constant speed, or accelerating if the last message said so. */
function travel(v: number, accel: number, vmax: number, dist: number): { t: number; v: number } {
  if (dist <= 0) return { t: 0, v };
  if (accel <= 0 || v >= vmax) return { t: dist / Math.max(v, FLOOR_SPEED), v };
  const rampDist = (vmax ** 2 - v ** 2) / (2 * accel);
  if (dist <= rampDist) {
    const end = Math.sqrt(v ** 2 + 2 * accel * dist);
    return { t: (end - v) / accel, v: end };
  }
  return { t: (vmax - v) / accel + (dist - rampDist) / vmax, v: vmax };
}
/** Predicted seconds to reach route position `p` (constant speed, or constant acceleration while speeding up). */
function timeTo(e: Est, p: number): number {
  const r = e.route, boxEntry = Math.min(p, r.entryEndS);
  const inBox = Math.min(e.speed, r.speedCap);
  const first = r.kind === 'straight'
    ? travel(e.speed, e.accel, 11, boxEntry - e.s)
    : { t: Math.max(0, boxEntry - e.s) / Math.max(FLOOR_SPEED, (e.speed + inBox) / 2), v: inBox };
  const start = Math.max(e.s, r.entryEndS);
  if (p <= start) return first.t;
  return first.t + travel(Math.min(first.v, r.speedCap), e.accel, r.speedCap, p - start).t;
}
/** Seconds from now that the car occupies `tile`: null if it never will (or already has). */
function occupancy(e: Est, tile: number): Interval | null {
  const memo = e.memo ??= new Map();
  if (!memo.has(tile)) memo.set(tile, computeOccupancy(e, tile));
  return memo.get(tile)!;
}
function computeOccupancy(e: Est, tile: number): Interval | null {
  const span = e.route.spans[tile];
  if (!span || e.s > span[1]) return null;
  if (e.wreck) return e.s >= span[0] ? [0, Infinity] : null;
  const entry = e.s >= span[0] ? 0 : timeTo(e, span[0]);
  const exit = timeTo(e, span[1]);
  return e.stale ? [entry - STALE_WIDEN_S, exit + STALE_WIDEN_S] : [entry, exit];
}
const sharedCache = new Map<string, number[]>();
function sharedTiles(a: Route, b: Route): number[] {
  const key = `${a.id}|${b.id}`;
  let shared = sharedCache.get(key);
  if (!shared) { shared = a.tiles.filter(tile => b.tiles.includes(tile)); sharedCache.set(key, shared); }
  return shared;
}
/** Fastest speed from which `x` still arrives after `other` has left every conflicting tile, plus the margin. */
function arrivalCap(x: Est, other: Est, tiles: number[]): { cap: number; dist: number } {
  let best = { cap: Infinity, dist: 0 };
  for (const tile of tiles) {
    const mine = x.route.spans[tile], theirs = occupancy(other, tile), ours = occupancy(x, tile);
    if (!mine || !theirs || !ours || x.s >= mine[0]) continue;
    if (!(ours[0] < theirs[1] + MARGIN_S && theirs[0] < ours[1] + MARGIN_S)) continue;
    const dist = Math.max(0, mine[0] - x.s - STOP_BUFFER_M), cap = dist / (theirs[1] + MARGIN_S);
    if (cap < best.cap) best = { cap, dist };
  }
  return best;
}
const brakingNeeded = (x: Est, plan: { cap: number; dist: number }): number =>
  plan.cap >= x.speed ? 0 : (x.speed ** 2 - plan.cap ** 2) / (2 * Math.max(plan.dist, 0.1));

/** Everything `car` currently knows about other cars: messages first, then the sensor for the rest. */
function knowledge(world: World, car: Car, byId: Map<number, Car>): Est[] {
  const known: Est[] = [], heard = new Set<number>();
  for (const msg of Object.values(world.v2v.inbox[String(car.id)] ?? {})) {
    if (!byId.has(msg.sender)) continue;
    known.push(fromBsm(world, msg));
    heard.add(msg.sender);
  }
  for (const id of actionableSightings(world, car.id)) {
    const other = byId.get(id);
    if (other && !heard.has(id)) known.push(fromCar(other));
  }
  return known.filter(est => {
    const other = byId.get(est.id)!;
    return !sameLeg(car, other) && !sameLeg(other, car);
  });
}
const entryOf = (e: Est, shared: number[]): number =>
  Math.min(...shared.map(t => occupancy(e, t)?.[0] ?? Infinity)) + (e.stale ? STALE_WIDEN_S : 0);
const bothWaiting = (a: Est, b: Est): boolean => a.speed < WAITING_SPEED && b.speed < WAITING_SPEED;
/** True if `self` must give way to `other` under first-to-arrive-goes, the one tick tie-break and feasibility. */
function mustYield(self: Est, other: Est, shared: number[]): boolean {
  const diff = entryOf(self, shared) - entryOf(other, shared);
  const primary = bothWaiting(self, other) || Math.abs(diff) < DT - 1e-9 || Number.isNaN(diff)
    ? self.id > other.id : diff > 0;
  const mine = brakingNeeded(self, arrivalCap(self, other, shared));
  const theirs = brakingNeeded(other, arrivalCap(other, self, shared));
  if (primary && mine > FEASIBLE_DECEL && theirs <= FEASIBLE_DECEL) return false;
  if (!primary && theirs > FEASIBLE_DECEL && mine <= FEASIBLE_DECEL) return true;
  return primary;
}
/** One `yield` event per episode: not again for the same car pair within a second of it last giving way. */
function announceYield(world: World, carId: number, target: number): void {
  const last = world.v2v.lastYield[String(carId)];
  if (!last || last.target !== target || world.tick - last.tick > QUIET_TICKS) {
    addEvent(world, { type: 'yield', tick: world.tick, carId, otherCarId: target });
  }
  world.v2v.lastYield[String(carId)] = { target, tick: world.tick };
}
/** Decides for every live car whether to give way. Returns the speed cap of each car that must. */
export function conflictStep(world: World): Map<number, number> {
  const caps = new Map<number, number>(), byId = new Map(world.cars.map(car => [car.id, car]));
  for (const car of world.cars) {
    if (car.wreckUntil !== null) continue;
    const key = String(car.id), previous = new Set(world.v2v.conflicts[key] ?? []);
    const own = fromCar(car), broadcast = world.v2v.lastSent[key];
    const self = car.connected && broadcast ? fromBsm(world, broadcast) : own;
    const conflicting: number[] = [];
    let cap = Infinity, target: number | null = null;
    for (const other of knowledge(world, car, byId)) {
      const shared = sharedTiles(self.route, other.route).filter(tile => {
        const a = occupancy(self, tile), b = occupancy(other, tile);
        return a && b && a[0] < b[1] + MARGIN_S && b[0] < a[1] + MARGIN_S;
      });
      if (!shared.length) continue;
      conflicting.push(other.id);
      if (!previous.has(other.id)) {
        addEvent(world, {
          type: 'conflictPredicted', tick: world.tick, carId: car.id, otherCarId: other.id,
          tiles: [...shared].sort((x, y) => x - y),
        });
      }
      if (!mustYield(self, other, shared)) continue;
      const plan = arrivalCap(own, other, shared);
      if (plan.cap < cap) { cap = plan.cap; target = other.id; }
    }
    world.v2v.conflicts[key] = conflicting;
    if (target === null) {
      delete world.v2v.yieldingTo[key];
    } else {
      caps.set(car.id, cap);
      announceYield(world, car.id, target);
      world.v2v.yieldingTo[key] = target;
    }
  }
  return caps;
}
