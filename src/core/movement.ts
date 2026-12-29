import { addEvent } from './events.js';
import { conflictStep } from './conflict.js';
import { sensingStep } from './sensing.js';
import { messagingStep } from './v2v.js';
import { random } from './rng.js';
import { exitApproach, makeRoute } from './routes.js';
import { APPROACHES, DT, type Car, type RouteKind, type World } from './types.js';

export function movementStep(world: World): void {
  enqueueArrivals(world);
  spawnReady(world);
  messagingStep(world);
  sensingStep(world);
  const caps = conflictStep(world);
  // Every car decides from the same pre-tick state, so id order never gives anyone extra room.
  const moves = world.cars.filter(car => car.wreckUntil === null)
    .sort((a, b) => a.id - b.id).map(car => ({ car, speed: nextSpeed(world, car, caps.get(car.id)) }));
  for (const { car, speed } of moves) moveCar(world, car, speed);
}
export function arrivalDelayTicks(
  seed: number, approachIndex: number, sequence: number, densityPerMin: number,
): number {
  const u = Math.max(Number.EPSILON, 1 - random(seed, 'spawn', approachIndex, sequence));
  return -Math.log(u) * 60 / densityPerMin / DT;
}
function enqueueArrivals(world: World): void {
  if (world.config.spawnSchedule) {
    for (const [index, entry] of world.config.spawnSchedule.entries()) {
      if (entry.tick <= world.tick && !world.spawnedSchedule.includes(index)) {
        world.spawnedSchedule.push(index);
        world.backlog.push(entry);
      }
    }
    return;
  }
  for (let i = 0; i < APPROACHES.length; i++) {
    while (world.tick >= world.nextArrival[i]!) {
      const seq = world.spawnIndex[i]!++;
      world.backlog.push({ tick: world.tick, approach: APPROACHES[i]!,
        route: pickRoute(random(world.seed, 'route', i, seq)),
        connected: random(world.seed, 'connect', i, seq) < world.config.connectedPct / 100,
        // Free-flow delay is measured from the world edge at the 11 m/s cruise speed.
        speed: 11 });
      // Accumulate continuous intervals, then spawn on the first integer tick at or after the sum.
      world.nextArrival[i] = world.nextArrival[i]!
        + arrivalDelayTicks(world.seed, i, seq + 1, world.config.densityPerMin);
    }
  }
}
function pickRoute(u: number): RouteKind { return u < 0.6 ? 'straight' : u < 0.8 ? 'left' : 'right'; }
function spawnReady(world: World): void {
  for (let i = 0; i < world.backlog.length;) {
    const entry = world.backlog[i]!;
    const blocked = world.cars.some(c => c.approach === entry.approach && c.s - 2.25 < 17.5);
    if (entry.tick > world.tick || blocked) { i++; continue; }
    world.backlog.splice(i, 1);
    const route = makeRoute(entry.approach, entry.route);
    const car: Car = { id: world.nextId++, approach: entry.approach, route: entry.route,
      connected: entry.connected, s: 0, speed: entry.speed, braking: false,
      spawnedTick: world.tick, freeFlowTicks: freeFlow(route, entry.speed), wreckUntil: null };
    world.cars.push(car);
    addEvent(world, { type: 'spawn', tick: world.tick, carId: car.id, approach: car.approach, route: car.route });
  }
}
/** `cap`: speed a yielding car must not exceed (design section 7); braking toward it stays within 7 m/s² (D8). */
function nextSpeed(world: World, car: Car, cap = Infinity): number {
  const route = makeRoute(car.approach, car.route);
  const ownLimit = speedLimit(route, car.s, car.speed);
  const free = Math.min(advanceSpeed(car.speed, ownLimit), Math.max(cap, car.speed - 7 * DT));
  const ahead = nearestLeader(world, car);
  if (!ahead || ahead.gap > 6.5 + car.speed + 8) return free;
  const target = followingTargetSpeed(ahead.gap, car.speed, ahead.speed, ownLimit);
  // Following brakes at up to 7 m/s² (D8), but only 4 m/s² toward headway behind a faster leader (D15).
  // Anything beyond the limit is a real collision.
  return Math.min(free, Math.max(target, car.speed - followBrakeLimit(ahead.gap, car.speed, ahead.speed) * DT));
}
function nearestLeader(world: World, car: Car): { gap: number; speed: number } | undefined {
  let best: { gap: number; speed: number } | undefined;
  for (const other of world.cars) {
    if (other === car || !sameLeg(car, other)) continue;
    const gap = laneGap(car, other);
    if (gap > 0 && (!best || gap < best.gap)) best = { gap, speed: other.speed };
  }
  return best;
}
function moveCar(world: World, car: Car, speed: number): void {
  const route = makeRoute(car.approach, car.route);
  car.braking = speed < car.speed;
  car.speed = speed;
  car.s += car.speed * DT;
  if (car.s >= route.length) {
    world.cars = world.cars.filter(c => c.id !== car.id);
    world.exited++;
    world.delays.push((world.tick - car.spawnedTick + 1 - car.freeFlowTicks) * DT);
    addEvent(world, { type: 'exit', tick: world.tick, carId: car.id });
  }
}
export function sameLeg(follower: Car, leader: Car): boolean {
  const a = makeRoute(follower.approach, follower.route);
  const b = makeRoute(leader.approach, leader.route);
  // D11/D14: a same-route leader stays in front on the approach all the way out of the box.
  const followsApproach = follower.approach === leader.approach && follower.s < a.entryEndS
    && (leader.s < b.outboundStartS || leader.route === follower.route);
  const followsOutbound = follower.s >= a.entryEndS
    && exitApproach(follower.approach, follower.route) === exitApproach(leader.approach, leader.route)
    && leader.s >= b.outboundStartS;
  return followsApproach || followsOutbound;
}
export function laneProgress(car: Car): number {
  const route = makeRoute(car.approach, car.route);
  return car.s < route.entryEndS ? car.s : car.s - route.outboundStartS;
}
function laneGap(follower: Car, leader: Car): number {
  const route = makeRoute(follower.approach, follower.route);
  return follower.s < route.entryEndS ? leader.s - follower.s : laneProgress(leader) - laneProgress(follower);
}
function speedLimit(route: ReturnType<typeof makeRoute>, s: number, speed: number): number {
  if (route.kind === 'straight' || s > route.outboundStartS) return 11;
  if (s >= route.entryEndS) return route.speedCap;
  return Math.min(11, Math.sqrt(route.speedCap ** 2 + 8 * Math.max(0, route.entryEndS - s - speed * DT)));
}
function freeFlow(route: ReturnType<typeof makeRoute>, initialSpeed: number): number {
  let s = 0, speed = initialSpeed;
  for (let ticks = 1; ticks <= 10000; ticks++) {
    speed = advanceSpeed(speed, speedLimit(route, s, speed));
    s += speed * DT;
    if (s >= route.length) return ticks;
  }
  throw new Error(`freeFlow did not complete ${route.id} within 10000 ticks`);
}
export function advanceSpeed(speed: number, target: number): number {
  const delta = target - speed;
  if (delta >= 0) return Math.min(target, speed + Math.min(2.5, delta / DT) * DT);
  return Math.max(target, speed - Math.min(4, -delta / DT) * DT);
}
/** D15: a faster leader excuses a shortfall only if its speed advantage clears the shortfall within 1 s. */
function gapOpensInTime(gap: number, followerSpeed: number, leaderSpeed: number): boolean {
  return leaderSpeed > followerSpeed && leaderSpeed - followerSpeed >= -(gap - 6.5 - followerSpeed);
}
/** Braking limit while following: 7 m/s² (D8), or the comfortable 4 m/s² toward headway behind a faster leader. */
function followBrakeLimit(gap: number, followerSpeed: number, leaderSpeed: number): number {
  return leaderSpeed > followerSpeed && !gapOpensInTime(gap, followerSpeed, leaderSpeed) ? 4 : 7;
}
export function followingTargetSpeed(
  gap: number, followerSpeed: number, leaderSpeed: number, cruise: number,
): number {
  const clearance = Math.max(0, gap - 6.5);
  const stopAtStandstill = Math.sqrt(leaderSpeed ** 2 + 14 * clearance);
  const headway = (gap - 6.5 + leaderSpeed * DT) / (1 + DT);
  // An opening gap that clears the shortfall in time is not a reason to brake.
  const restoreHeadway = gapOpensInTime(gap, followerSpeed, leaderSpeed)
    ? Math.max(headway, followerSpeed) : headway;
  return Math.max(0, Math.min(cruise, stopAtStandstill, restoreHeadway,
    followerSpeed + 2.5 * DT));
}
