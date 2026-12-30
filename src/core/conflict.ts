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
/**
 * Enter and exit speeds of the waiting regime (m/s). A pair enters it when both cars are below WAITING_SPEED (1.0:
 * walking pace, where the entry-time estimate is dominated by its 0.5 m/s floor and says little). A pair that was
 * yielding on the previous tick leaves it only when either car reaches 2.0: by then a car moving off from a stop
 * has an entry estimate good enough to agree with the id order. With a single threshold a car creeping across 1 m/s
 * flipped the rank against the car it had just beaten, and both went. Tuning: 1.2 to 1.4 still collided in the
 * four-car case; 2.5 and above raised collisions at 90% loss; 2.0 passed everything.
 */
const WAITING_EXIT_SPEED = 2;

/** What one car believes about another (or itself): position along its route and speed at "now". */
interface Est {
  id: number; route: Route; s: number; speed: number; accel: number; wreck: boolean; stale: boolean;
  /** Per-tick memo of `occupancy` by tile (0..15, undefined = not yet computed); an estimate is rebuilt every tick. */
  memo?: (Interval | null | undefined)[];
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
/**
 * Per-tick memo of estimates: a message is one object shared by every inbox it was delivered to, and an estimate is a
 * pure function of it and the tick, so all observers can share one estimate (and its `occupancy` memo).
 */
class EstCache {
  private readonly bsms = new Map<Bsm, Est>();
  private readonly cars = new Map<Car, Est>();
  constructor(private readonly world: World) {}
  bsm(msg: Bsm): Est {
    let est = this.bsms.get(msg);
    if (!est) { est = fromBsm(this.world, msg); this.bsms.set(msg, est); }
    return est;
  }
  car(car: Car): Est {
    let est = this.cars.get(car);
    if (!est) { est = fromCar(car); this.cars.set(car, est); }
    return est;
  }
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
  const memo = e.memo ??= new Array(16);
  const known = memo[tile];
  return known !== undefined ? known : (memo[tile] = computeOccupancy(e, tile));
}
function computeOccupancy(e: Est, tile: number): Interval | null {
  const span = e.route.spans[tile];
  if (!span || e.s > span[1]) return null;
  if (e.wreck) return e.s >= span[0] ? [0, Infinity] : null;
  const entry = e.s >= span[0] ? 0 : timeTo(e, span[0]);
  const exit = timeTo(e, span[1]);
  return e.stale ? [entry - STALE_WIDEN_S, exit + STALE_WIDEN_S] : [entry, exit];
}
const sharedCache: (number[] | undefined)[] = new Array(144);
function sharedTiles(a: Route, b: Route): number[] {
  const slot = a.index * 12 + b.index;
  return sharedCache[slot] ??= a.tiles.filter(tile => b.tiles.includes(tile));
}
/** Fastest speed from which `x` still arrives after `other` has left every conflicting tile, plus the margin. */
function arrivalCap(x: Est, other: Est, tiles: number[]): number {
  let best = Infinity;
  const outside = !insideBox(x);
  for (const tile of tiles) {
    const mine = x.route.spans[tile], theirs = occupancy(other, tile), ours = occupancy(x, tile);
    if (!mine || !theirs || !ours || x.s >= mine[0]) continue;
    if (!(ours[0] < theirs[1] + MARGIN_S && theirs[0] < ours[1] + MARGIN_S)) continue;
    const stopAt = outside ? boxStart(x) : mine[0]; // D26 hold: from outside the box, stop before the box
    best = Math.min(best, Math.max(0, stopAt - x.s - STOP_BUFFER_M) / (theirs[1] + MARGIN_S));
  }
  return best;
}

/**
 * Everything `car` currently knows about other cars: messages first (stale ones extrapolated), then the sensor for
 * the rest. The one exception is a wreck the car has actionably sighted: it is used where it stands, not as the
 * moving car its last message described.
 */
function knowledge(world: World, car: Car, byId: Map<number, Car>, cache: EstCache): Est[] {
  const known: Est[] = [], heard = new Set<number>(), sighted = new Set(actionableSightings(world, car.id));
  for (const msg of Object.values(world.v2v.inbox[String(car.id)] ?? {})) {
    const sender = byId.get(msg.sender);
    if (!sender) continue;
    if (sender.wreckUntil !== null && sighted.has(msg.sender)) continue;
    known.push(cache.bsm(msg));
    heard.add(msg.sender);
  }
  for (const id of sighted) {
    const other = byId.get(id);
    if (other && !heard.has(id)) known.push(cache.car(other));
  }
  return known.filter(est => {
    const other = byId.get(est.id)!;
    return !sameLeg(car, other) && !sameLeg(other, car);
  });
}
/** Route position where the car's footprint first touches the box. */
const boxStart = (e: Est): number => e.route.spans[e.route.tiles[0]!]![0];
const insideBox = (e: Est): boolean => e.s >= boxStart(e);
/** Braking limit (D8), m/s². */
const MAX_BRAKE = 7;
/**
 * D26 commitment tier for a pair: 3 inside a shared tile, 2 unable to stop before the first one at the braking limit,
 * 1 inside the box, 0 outside it. A car can give way usefully only while it can still stop short of the conflict.
 * `shared` is every tile both routes cover (geometry), not the tiles currently overlapping in time, so a car's tier
 * does not change because a tile enters or leaves the time filter.
 */
function tier(e: Est, shared: number[]): number {
  let first = Infinity;
  for (const t of shared) first = Math.min(first, e.route.spans[t]![0]);
  if (e.s >= first) return 3;
  if (e.speed ** 2 / (2 * MAX_BRAKE) > first - e.s) return 2;
  return insideBox(e) ? 1 : 0;
}
function entryOf(e: Est, shared: number[]): number {
  let first = Infinity;
  for (const t of shared) first = Math.min(first, occupancy(e, t)?.[0] ?? Infinity);
  return first + (e.stale ? STALE_WIDEN_S : 0);
}
/** Both cars are waiting: below the enter speed, or below the wider exit speed while the pair was yielding. */
const bothWaiting = (a: Est, b: Est, yielding: boolean): boolean => {
  const limit = yielding ? WAITING_EXIT_SPEED : WAITING_SPEED;
  return a.speed < limit && b.speed < limit;
};
/**
 * True if `self` must give way to `other` (D18 to D22, D26). In order:
 * 1. A wreck always wins: nothing gives a live car priority over one (D21a).
 * 2. Commitment tier for this pair (D26, see `tier`): the more committed car goes.
 * 3. Same tier, at least 1 (committed, or in the box), with a prior link (`prior`: which of the pair gave way to the
 *    other on the previous tick; null if neither did or both did): that order holds, so the pair does not swap
 *    priority tick to tick while its tiers stay equal. This does not stop a tier itself changing as the cars move
 *    (e.g. 1 to 2 as a car speeds up); tiers use the geometric shared tiles, so they do not change with the time filter.
 * 4. Otherwise waiting cars rank by id (both below the waiting speed; the pair stays in that regime up to the wider
 *    exit speed while it was yielding), and the rest by entry time to the first shared tile: the earlier goes, and
 *    arrivals within one tick (inclusive) are a tie that the lower id wins.
 * Below the can-stop line (tier 2), how hard the yielder must brake never decides who yields (D18).
 * Known limit (V2V-19): tiers are pairwise, so three or four cars inside the box can form a cycle (each outranks one
 * neighbour and is outranked by the next) and all stop; no collision, but the box stays blocked.
 */
function mustYield(self: Est, other: Est, shared: number[], prior: 'self' | 'other' | null): boolean {
  const geometric = sharedTiles(self.route, other.route);
  const yielding = prior !== null;
  if (other.wreck) return true;
  const mine = tier(self, geometric), theirs = tier(other, geometric);
  if (mine !== theirs) return mine < theirs; // D26: the more committed car goes
  if (mine > 0 && prior !== null) return prior === 'self'; // D26: last tick's order holds (tiers 1 to 3)
  if (bothWaiting(self, other, yielding)) return self.id > other.id;
  const diff = entryOf(self, shared) - entryOf(other, shared);
  return Math.abs(diff) <= DT + 1e-9 || Number.isNaN(diff) ? self.id > other.id : diff > 0;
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
  const cache = new EstCache(world);
  const priorYield = { ...world.v2v.yieldingTo }; // last tick's decisions, whatever order the cars are visited in
  for (const car of world.cars) {
    if (car.wreckUntil !== null) continue;
    const key = String(car.id), previous = new Set(world.v2v.conflicts[key] ?? []);
    const own = cache.car(car), broadcast = world.v2v.lastSent[key];
    const self = car.connected && broadcast ? cache.bsm(broadcast) : own;
    const conflicting: number[] = [];
    let cap = Infinity, target: number | null = null;
    for (const other of knowledge(world, car, byId, cache)) {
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
      // Both gave way to each other last tick: no usable order, so the pair is decided afresh (rule 4).
      const mine = priorYield[key] === other.id, theirs = priorYield[String(other.id)] === car.id;
      const prior = mine === theirs ? null : mine ? 'self' : 'other';
      if (!mustYield(self, other, shared, prior)) continue;
      const limit = arrivalCap(own, other, shared);
      if (limit < cap) { cap = limit; target = other.id; }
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
