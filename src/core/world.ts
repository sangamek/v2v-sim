import {
  APPROACHES, ROUTE_KINDS, type CarView, type CountersView, type SimConfig,
  type World, type WorldSnapshot,
} from './types.js';
import { makeRoute, routePose } from './routes.js';
import { arrivalDelayTicks, movementStep } from './movement.js';
import { expireWrecks, outcomesStep } from './outcomes.js';
import { EVENT_RETENTION_TICKS, eventsSince, pruneEvents } from './events.js';

export function createWorld(config: SimConfig, seed: number): World {
  validate(config);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('seed must be an unsigned 32-bit integer');
  }
  return {
    config: structuredClone(config), seed, tick: 0, nextId: 1, cars: [], events: [], backlog: [],
    nextArrival: APPROACHES.map((_, i) => arrivalDelayTicks(seed, i, 0, config.densityPerMin)),
    spawnIndex: [0, 0, 0, 0], spawnedSchedule: [], exited: 0, delays: [],
    collisionCounts: { connectedConnected: 0, connectedUnconnected: 0,
      unconnectedUnconnected: 0, total: 0 }, nearMisses: 0, activeNear: [],
  };
}
export function step(world: World): void {
  expireWrecks(world);
  movementStep(world);
  outcomesStep(world);
  world.tick++;
  pruneEvents(world);
}
export function snapshot(world: World): WorldSnapshot { return structuredClone(world); }
export function restore(state: WorldSnapshot): World { return structuredClone(state); }
export function cars(world: World): CarView[] {
  return world.cars.map(car => {
    const pose = routePose(makeRoute(car.approach, car.route), car.s);
    return {
      id: car.id, position: pose.position, heading: pose.heading, speed: car.speed,
      route: `${car.approach}-${car.route}`, connected: car.connected, braking: car.braking,
      yieldingTo: null, msgAgeBySender: {},
    };
  });
}
export function counters(world: World): CountersView {
  const meanDelay = world.delays.length
    ? world.delays.reduce((sum, delay) => sum + delay, 0) / world.delays.length : null;
  return {
    collisions: { ...world.collisionCounts }, nearMisses: world.nearMisses,
    spawned: world.nextId - 1, exited: world.exited, backlog: world.backlog.length,
    meanDelay, messagesSent: 0, messagesDelivered: 0, messagesLost: 0,
  };
}
export const tick = (world: World): number => world.tick;
export function events(world: World, sinceTick: number) {
  return eventsSince(world, Math.max(sinceTick, world.tick - EVENT_RETENTION_TICKS));
}

function validate(config: SimConfig): void {
  if (!config || typeof config !== 'object') throw new Error('config must be an object');
  const allowed = new Set(['connectedPct', 'lossPct', 'latencyMs', 'densityPerMin', 'sensorRangeM', 'spawnSchedule']);
  for (const key of Object.keys(config)) if (!allowed.has(key)) throw new Error(`unknown config key: ${key}`);
  check(config.connectedPct, 'connectedPct', 0, 100); check(config.lossPct, 'lossPct', 0, 100);
  check(config.latencyMs, 'latencyMs', 0, 1000); check(config.densityPerMin, 'densityPerMin', 2, 30);
  check(config.sensorRangeM, 'sensorRangeM', 10, 60);
  if (config.spawnSchedule !== undefined) {
    if (!Array.isArray(config.spawnSchedule)) throw new Error('spawnSchedule must be an array');
    for (const [i, entry] of config.spawnSchedule.entries()) {
      if (!entry || !Number.isInteger(entry.tick) || entry.tick < 0) {
        throw new Error(`spawnSchedule[${i}].tick must be an integer >= 0`);
      }
      if (!(APPROACHES as readonly string[]).includes(entry.approach)) {
        throw new Error(`spawnSchedule[${i}].approach is invalid`);
      }
      if (!(ROUTE_KINDS as readonly string[]).includes(entry.route)) {
        throw new Error(`spawnSchedule[${i}].route is invalid`);
      }
      if (typeof entry.connected !== 'boolean') throw new Error(`spawnSchedule[${i}].connected must be boolean`);
      check(entry.speed, `spawnSchedule[${i}].speed`, 0, 11);
    }
  }
}
function check(value: number, name: string, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a finite number from ${min} to ${max}`);
  }
}
