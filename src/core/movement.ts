import { random } from './rng.js';
import { makeRoute } from './routes.js';
import { APPROACHES, DT, type Approach, type Car, type RouteKind, type World } from './types.js';
import { addEvent } from './events.js';

export function movementStep(world: World): void {
  enqueueArrivals(world);
  spawnReady(world);
  const cars = [...world.cars].sort((a, b) => a.id - b.id);
  for (const car of cars) moveCar(world, car, cars);
}
export function arrivalDelayTicks(seed: number, approachIndex: number, sequence: number, densityPerMin: number): number {
  const u = Math.max(Number.EPSILON, 1 - random(seed, 'spawn', approachIndex, sequence));
  return Math.max(1, Math.ceil(-Math.log(u) * 60 / densityPerMin / DT));
}
function enqueueArrivals(world: World): void {
  if (world.config.spawnSchedule) {
    const due = world.config.spawnSchedule.filter((e, i) => !world.backlog.some(b => b === e) && !world.spawnedSchedule.includes(i) && e.tick <= world.tick);
    for (const entry of due) { const index = world.config.spawnSchedule.indexOf(entry); world.spawnedSchedule.push(index); world.backlog.push(entry); }
    return;
  }
  for (let i = 0; i < APPROACHES.length; i++) {
    if (world.tick < world.nextArrival[i]!) continue;
    const seq = world.spawnIndex[i]!++;
    world.backlog.push({ tick: world.tick, approach: APPROACHES[i]!, route: pickRoute(random(world.seed, 'route', i, seq)), connected: random(world.seed, 'connect', i, seq) < world.config.connectedPct / 100, speed: 0 });
    world.nextArrival[i] = world.tick + arrivalDelayTicks(world.seed, i, seq + 1, world.config.densityPerMin);
  }
}
function pickRoute(u: number): RouteKind { return u < 0.6 ? 'straight' : u < 0.8 ? 'left' : 'right'; }
function spawnReady(world: World): void {
  for (let i = 0; i < world.backlog.length;) {
    const entry = world.backlog[i]!;
    if (entry.tick > world.tick || world.cars.some(c => c.approach === entry.approach && c.s < 17.5)) { i++; continue; }
    world.backlog.splice(i, 1);
    const route = makeRoute(entry.approach, entry.route);
    const freeFlowTime = freeFlow(route, entry.speed);
    const car: Car = { id: world.nextId++, approach: entry.approach, route: entry.route, connected: entry.connected, s: 0, speed: entry.speed, braking: false, spawnedTick: world.tick, startS: 0, freeFlowTime, wreckUntil: null };
    world.cars.push(car); addEvent(world, { type: 'spawn', tick: world.tick, carId: car.id, approach: car.approach, route: car.route });
  }
}
function moveCar(world: World, car: Car, all: Car[]): void {
  if (car.wreckUntil !== null) return;
  const route = makeRoute(car.approach, car.route);
  const laneAhead = all.filter(other => other !== car && sameLeg(car, other)).map(other => ({ other, gap: laneProgress(other) - laneProgress(car) })).filter(x => x.gap > 0).sort((a, b) => a.gap - b.gap);
  const ahead = laneAhead[0];
  const cap = speedLimit(route, car.s, car.speed);
  const required = ahead ? 6.5 + car.speed : Infinity;
  let target = cap;
  if (ahead && ahead.gap <= required + 8) target = followingTargetSpeed(ahead.gap, ahead.other.speed, cap);
  car.braking = Boolean(ahead && target < cap);
  car.speed = advanceSpeed(car.speed, target, ahead?.gap, ahead?.other.speed);
  car.s += car.speed * DT;
  if (car.s >= route.length) {
    world.cars = world.cars.filter(c => c.id !== car.id); world.exited++;
    world.delays.push(Math.max(0, (world.tick - car.spawnedTick + 1) * DT - car.freeFlowTime));
    addEvent(world, { type: 'exit', tick: world.tick, carId: car.id });
  }
}
export function sameLeg(a: Car, b: Car): boolean {
  const ra = makeRoute(a.approach, a.route), rb = makeRoute(b.approach, b.route);
  return a.approach === b.approach && a.s < ra.entryEndS && b.s < rb.entryEndS || outboundApproach(a) === outboundApproach(b) && a.s >= ra.outboundStartS && b.s >= rb.outboundStartS;
}
export function laneProgress(c: Car): number { const route = makeRoute(c.approach, c.route); return c.s < route.entryEndS ? c.s : c.s - route.outboundStartS; }
function outboundApproach(c: Car): Approach { return c.route === 'straight' ? ({ N: 'S', E: 'W', S: 'N', W: 'E' } as const)[c.approach] : c.route === 'right' ? ({ N: 'W', E: 'N', S: 'E', W: 'S' } as const)[c.approach] : ({ N: 'E', E: 'S', S: 'W', W: 'N' } as const)[c.approach]; }
function speedLimit(route: ReturnType<typeof makeRoute>, s: number, speed: number): number {
  if (route.kind === 'straight' || s > route.outboundStartS) return 11;
  if (s >= route.entryEndS) return route.speedCap;
  return Math.min(11, Math.sqrt(route.speedCap * route.speedCap + 8 * Math.max(0, route.entryEndS - s - speed * DT)));
}
function freeFlow(route: ReturnType<typeof makeRoute>, initialSpeed: number): number {
  let s = 0, speed = initialSpeed, elapsed = 0;
  while (s < route.length && elapsed < 1000) {
    speed = advanceSpeed(speed, speedLimit(route, s, speed));
    s += speed * DT;
    elapsed += DT;
  }
  return elapsed;
}

export function advanceSpeed(speed: number, target: number, gap = Infinity, leaderSpeed = 0): number {
  const delta = target - speed;
  if (delta >= 0) return Math.min(target, speed + Math.min(2.5, delta / DT) * DT);
  const closingSpeed = Math.max(0, speed - leaderSpeed);
  const requiredDeceleration = Number.isFinite(gap) ? closingSpeed * closingSpeed / (2 * Math.max(0.01, gap - 6.5 - leaderSpeed)) : 0;
  const deceleration = requiredDeceleration > 4 ? Math.min(7, requiredDeceleration) : 4;
  return Math.max(target, speed - Math.min(deceleration, -delta / DT) * DT);
}
export function followingTargetSpeed(gap: number, leaderSpeed: number, cruise: number): number {
  if (gap <= 6.5) return 0;
  const roomAfterHeadway = gap - 6.5 - leaderSpeed;
  const adjustment = Math.sign(roomAfterHeadway) * Math.sqrt(8 * Math.abs(roomAfterHeadway));
  return Math.max(0, Math.min(cruise, leaderSpeed + adjustment));
}
