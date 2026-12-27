import { addEvent } from './events.js';
import { random } from './rng.js';
import { exitApproach, makeRoute } from './routes.js';
import { APPROACHES, DT, type Car, type RouteKind, type World } from './types.js';

export function movementStep(world: World): void {
  enqueueArrivals(world);
  spawnReady(world);
  const order = [...world.cars].sort((a, b) => a.id - b.id);
  for (const car of order) if (world.cars.includes(car)) moveCar(world, car);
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
        speed: 0 });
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
    const blocked = world.cars.some(c => c.approach === entry.approach
      && c.s - 2.25 < makeRoute(c.approach, c.route).entryEndS);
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
function moveCar(world: World, car: Car): void {
  if (car.wreckUntil !== null) return;
  const route = makeRoute(car.approach, car.route);
  const ahead = world.cars.filter(other => other !== car && sameLeg(car, other))
    .map(other => ({ other, gap: laneGap(car, other) }))
    .filter(item => item.gap > 0).sort((a, b) => a.gap - b.gap)[0];
  const ownLimit = speedLimit(route, car.s, car.speed);
  const target = ahead && ahead.gap <= 6.5 + car.speed + 8
    ? followingTargetSpeed(ahead.gap, car.speed, ownLimit) : ownLimit;
  const oldSpeed = car.speed;
  let newSpeed = advanceSpeed(car.speed, target, ahead?.gap, ahead?.other.speed);
  if (ahead) {
    const safeSpeed = (ahead.gap - 6.5) / (1 + DT);
    newSpeed = Math.min(newSpeed, Math.max(0, safeSpeed));
  }
  car.speed = newSpeed;
  car.braking = car.speed < oldSpeed;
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
  const followsApproach = follower.approach === leader.approach && follower.s < a.entryEndS
    && leader.s - 2.25 < b.entryEndS;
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
export function advanceSpeed(speed: number, target: number, gap = Infinity, leaderSpeed = 0): number {
  const delta = target - speed;
  if (delta >= 0) return Math.min(target, speed + Math.min(2.5, delta / DT) * DT);
  const closingSpeed = Math.max(0, speed - leaderSpeed);
  const requiredDeceleration = Number.isFinite(gap)
    ? closingSpeed ** 2 / (2 * Math.max(0.01, gap - 6.5 - leaderSpeed)) : 0;
  const deceleration = requiredDeceleration > 4 ? Math.min(7, requiredDeceleration) : 4;
  return Math.max(target, speed - Math.min(deceleration, -delta / DT) * DT);
}
export function followingTargetSpeed(gap: number, followerSpeed: number, cruise: number): number {
  const room = gap - 6.5 - followerSpeed;
  const safeSpeed = followerSpeed + room / (1 + DT);
  return Math.max(0, Math.min(cruise, safeSpeed, followerSpeed + 2.5 * DT));
}
