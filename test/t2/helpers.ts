import type { Bsm } from '../../src/core/types.js';
import {
  cars, createWorld, events, step, tick,
  type CarView, type SimConfig, type SimEvent, type World,
} from '../../src/core/index.js';

export type Entry = NonNullable<SimConfig['spawnSchedule']>[number];
export type EventOf<T extends SimEvent['type']> = Extract<SimEvent, { type: T }>;
export const DT = 0.05;

export const config = (extra: Partial<SimConfig> = {}): SimConfig => ({
  connectedPct: 100, lossPct: 0, latencyMs: 0, densityPerMin: 12, sensorRangeM: 25, ...extra,
});
export const ofType = <T extends SimEvent['type']>(list: SimEvent[], type: T): EventOf<T>[] =>
  list.filter((event): event is EventOf<T> => event.type === type);

export interface Trace { events: SimEvent[]; frames: CarView[][] }
/** Steps `ticks` times. Events are collected after every step (the core ring buffer keeps only 10 s). */
export function advance(
  world: World, ticks: number, withFrames = true, trace: Trace = { events: [], frames: [] },
): Trace {
  for (let i = 0; i < ticks; i++) {
    step(world);
    trace.events.push(...events(world, tick(world) - 1));
    if (withFrames) trace.frames.push(cars(world));
  }
  return trace;
}
export function run(conf: SimConfig, seed: number, ticks: number, withFrames = true): Trace & { world: World } {
  const world = createWorld(conf, seed);
  return { world, ...advance(world, ticks, withFrames) };
}

/** Every message age (seconds) any car reports for any sender in any frame. */
export function ages(frames: CarView[][]): number[] {
  return frames.flatMap(frame => frame.flatMap(car => Object.values(car.msgAgeBySender)));
}
/** Largest value of a long list (`Math.max(...list)` overflows the call stack on very large lists). */
export const maxOf = (list: number[]): number => list.reduce((m, v) => Math.max(m, v), -Infinity);
export const connectedById = (frames: CarView[][]): Map<number, boolean> => {
  const map = new Map<number, boolean>();
  for (const frame of frames) for (const car of frame) map.set(car.id, car.connected);
  return map;
};
export const spawnIds = (list: SimEvent[]): Record<string, number> =>
  Object.fromEntries(ofType(list, 'spawn').map(event => [event.approach, event.carId]));

/**
 * Two straight cars from the east and north approaches that meet at the box. The east car spawns at `eTick`, the
 * north car at `nTick`. At 11 m/s one tick is 0.55 m and the east crossing is 3.5 m further away than the north
 * one, so north arrives earlier than east by 6.36 - (nTick - eTick) ticks: nTick = 6 gives 0.36 tick (a tie
 * inside one tick), nTick = 5 gives 1.36 ticks (north clearly first). Corner buildings hide each car from the other.
 */
export function crossing(eTick: number, nTick: number, eConnected: boolean, nConnected: boolean): Entry[] {
  return [
    { tick: eTick, approach: 'E', route: 'straight', connected: eConnected, speed: 11 },
    { tick: nTick, approach: 'N', route: 'straight', connected: nConnected, speed: 11 },
  ];
}

/**
 * Builds a world whose first `placement.length` cars are spawned (tick 0, scheduled order) and then moved.
 * Direct setup: the snapshot contract makes World plain data, so the already-spawned cars get a new route
 * position `s` and `speed` (T1 fields only; spawn leaves every other field to the implementation). The world
 * is left at tick 1; ignore events before then.
 */
export function placed(conf: SimConfig, entries: Entry[], placement: { s: number; speed?: number }[]): World {
  const world = createWorld({ ...conf, spawnSchedule: entries }, 1);
  step(world);
  placement.forEach((p, i) => { world.cars[i]!.s = p.s; world.cars[i]!.speed = p.speed ?? 0; });
  return world;
}

// ---- Reference geometry (design sections 3 and 6), independent of the implementation under test. ----
interface Pt { x: number; y: number }
type Box = { minX: number; maxX: number; minY: number; maxY: number };
const HALF_LENGTH = 2.25, HALF_WIDTH = 0.9, FOV_HALF_DEG = 60;
const BUILDINGS: Box[] = [
  { minX: 5.5, maxX: 60, minY: 5.5, maxY: 60 }, { minX: -60, maxX: -5.5, minY: 5.5, maxY: 60 },
  { minX: 5.5, maxX: 60, minY: -60, maxY: -5.5 }, { minX: -60, maxX: -5.5, minY: -60, maxY: -5.5 },
];
export const frontCentre = (c: CarView): Pt => ({
  x: c.position.x + Math.cos(c.heading) * HALF_LENGTH, y: c.position.y + Math.sin(c.heading) * HALF_LENGTH,
});
export const cornersOf = (c: CarView): Pt[] => {
  const u = { x: Math.cos(c.heading), y: Math.sin(c.heading) }, v = { x: -u.y, y: u.x };
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({
    x: c.position.x + u.x * a! * HALF_LENGTH + v.x * b! * HALF_WIDTH,
    y: c.position.y + u.y * a! * HALF_LENGTH + v.y * b! * HALF_WIDTH,
  }));
};
/** Angle in degrees between the observer's heading and the direction from its front centre to `p`. */
export function bearingDeg(observer: CarView, p: Pt): number {
  const from = frontCentre(observer);
  let d = Math.atan2(p.y - from.y, p.x - from.x) - observer.heading;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) * 180 / Math.PI;
}
export const minBearingDeg = (observer: CarView, target: CarView): number =>
  Math.min(...cornersOf(target).map(p => bearingDeg(observer, p)));
export const nearestCornerDistance = (observer: CarView, target: CarView): number => {
  const from = frontCentre(observer);
  return Math.min(...cornersOf(target).map(p => Math.hypot(p.x - from.x, p.y - from.y)));
};
function crossesBox(a: Pt, b: Pt, box: Box): boolean {
  let t0 = 0, t1 = 1;
  const axes = [[a.x, b.x - a.x, box.minX, box.maxX], [a.y, b.y - a.y, box.minY, box.maxY]] as const;
  for (const [p, d, lo, hi] of axes) {
    if (d === 0) { if (p <= lo || p >= hi) return false; continue; }
    const u = (lo - p) / d, v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    if (t0 >= t1) return false;
  }
  return true;
}
/** Reference sensor: any corner of `target` in range, inside the 120 degree field of view, with a clear line. */
export function seesTarget(observer: CarView, target: CarView, rangeM: number, buildingsBlock = true): boolean {
  const from = frontCentre(observer);
  return cornersOf(target).some(p =>
    Math.hypot(p.x - from.x, p.y - from.y) <= rangeM && bearingDeg(observer, p) <= FOV_HALF_DEG
    && !(buildingsBlock && BUILDINGS.some(box => crossesBox(from, p, box))));
}

/** Gives every live connected car one broadcast of its current state, heard by every other connected car. */
export function broadcast(world: World, ageTicks = 0): void {
  const live = world.cars.filter(c => c.connected && c.wreckUntil === null);
  const msgs = live.map((c): Bsm => ({
    sender: c.id, seq: 0, tSent: world.tick - ageTicks, approach: c.approach, route: c.route, s: c.s, speed: c.speed,
    accel: 0, brakeIntent: 'none',
  }));
  for (const msg of msgs) {
    world.v2v.lastSent[String(msg.sender)] = msg;
    for (const other of live.filter(c => c.id !== msg.sender)) {
      (world.v2v.inbox[String(other.id)] ??= {})[String(msg.sender)] = msg;
    }
  }
}
