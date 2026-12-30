import { addEvent } from './events.js';
import { random } from './rng.js';
import { makeRoute, routePose } from './routes.js';
import { DT, type Bsm, type Car, type V2vState, type World } from './types.js';

export const RADIO_RANGE_M = 150;
export const SEND_PERIOD_TICKS = 2;
/** A message older than this is dropped (1.0 s). */
export const MAX_AGE_TICKS = 20;
/** A message older than this still drives decisions but widens the sender's occupancy interval (0.5 s). */
export const STALE_AGE_TICKS = 10;

export function emptyV2vState(): V2vState {
  return {
    inflight: [], inbox: {}, lastSent: {}, seenSince: {}, yieldingTo: {}, lastYield: {}, conflicts: {},
    sent: 0, delivered: 0, lost: 0,
  };
}
export const ageTicks = (world: World, msg: Bsm): number => world.tick - msg.tSent;

/** Sends, delivers and expires messages for this tick, from the pre-move state shared by every car. */
export function messagingStep(world: World): void {
  const live = world.cars.filter(car => car.wreckUntil === null).sort((a, b) => a.id - b.id);
  const connected = live.filter(car => car.connected);
  const positions = new Map(connected.map(car => [car.id, position(car)]));
  for (const sender of connected) {
    if (world.tick % SEND_PERIOD_TICKS === sender.id % SEND_PERIOD_TICKS) send(world, sender, connected, positions);
  }
  deliver(world);
  forget(world);
}
function send(world: World, sender: Car, connected: Car[], positions: Map<number, Pt>): void {
  const state = world.v2v, key = String(sender.id);
  const seq = state.lastSent[key] ? state.lastSent[key]!.seq + 1 : 0;
  const accel = acceleration(world, sender);
  const msg: Bsm = {
    sender: sender.id, seq, tSent: world.tick, approach: sender.approach, route: sender.route, s: sender.s,
    speed: sender.speed, accel, brakeIntent: accel < -4 ? 'hard' : accel < 0 ? 'comfortable' : 'none',
  };
  state.lastSent[key] = msg;
  state.sent++;
  addEvent(world, { type: 'msgSent', tick: world.tick, sender: sender.id, messageSeq: seq });
  const here = positions.get(sender.id)!, delay = Math.ceil(world.config.latencyMs / 50);
  for (const receiver of connected) {
    if (receiver === sender) continue;
    const there = positions.get(receiver.id)!;
    if (Math.hypot(here.x - there.x, here.y - there.y) > RADIO_RANGE_M) {
      lose(world, msg, receiver.id, 'range');
    } else if (random(world.seed, 'channel', sender.id, seq, receiver.id) < world.config.lossPct / 100) {
      lose(world, msg, receiver.id, 'loss');
    } else {
      state.inflight.push({ deliverTick: world.tick + delay, receiver: receiver.id, msg });
    }
  }
}
function lose(world: World, msg: Bsm, receiver: number, reason: 'range' | 'loss'): void {
  world.v2v.lost++;
  addEvent(world, {
    type: 'msgLost', tick: world.tick, sender: msg.sender, receiver, messageSeq: msg.seq, reason,
  });
}
/**
 * Accounting: `sent` counts broadcasts (one per sender per send tick), while `delivered` and `lost` count
 * per-receiver outcomes, so there is no per-copy identity between them. A due message whose receiver has left the
 * world or is wrecked is dropped silently (no event, not in `delivered`, not in `lost`): the wreck's radio is dead.
 * In-flight copies addressed to a wreck are skipped here at delivery time rather than removed when the crash
 * happens (outcomes.ts is outside this module); the inbox itself is cleared in `forget`. Copies already in flight
 * from a wreck to live cars are still delivered, unchanged.
 */
function deliver(world: World): void {
  const state = world.v2v, waiting: V2vState['inflight'] = [], receivers = new Map(world.cars.map(car => [car.id, car]));
  for (const item of state.inflight) {
    if (item.deliverTick > world.tick) { waiting.push(item); continue; }
    const receiver = receivers.get(item.receiver);
    if (!receiver || receiver.wreckUntil !== null) continue;
    const box = state.inbox[String(item.receiver)] ??= {};
    const known = box[String(item.msg.sender)];
    if (!known || known.seq < item.msg.seq) box[String(item.msg.sender)] = item.msg;
    state.delivered++;
    addEvent(world, {
      type: 'msgDelivered', tick: world.tick, sender: item.msg.sender, receiver: item.receiver,
      messageSeq: item.msg.seq,
    });
  }
  state.inflight = waiting;
}
/** Drops messages older than 1.0 s, everything held by or about a car that has left the world, and a wreck's inbox. */
function forget(world: World): void {
  const alive = new Set(world.cars.map(car => String(car.id)));
  const wrecked = new Set(world.cars.filter(car => car.wreckUntil !== null).map(car => String(car.id)));
  for (const [receiver, box] of Object.entries(world.v2v.inbox)) {
    if (!alive.has(receiver) || wrecked.has(receiver)) { delete world.v2v.inbox[receiver]; continue; }
    for (const [sender, msg] of Object.entries(box)) {
      if (!alive.has(sender) || ageTicks(world, msg) > MAX_AGE_TICKS) delete box[sender];
    }
  }
  for (const key of Object.keys(world.v2v.lastSent)) if (!alive.has(key)) delete world.v2v.lastSent[key];
  for (const key of Object.keys(world.v2v.lastYield)) if (!alive.has(key)) delete world.v2v.lastYield[key];
  for (const key of Object.keys(world.v2v.conflicts)) if (!alive.has(key)) delete world.v2v.conflicts[key];
  for (const key of Object.keys(world.v2v.yieldingTo)) if (!alive.has(key)) delete world.v2v.yieldingTo[key];
}
/** Mean acceleration (m/s²) since this car's previous message; 0 for its first. */
function acceleration(world: World, car: Car): number {
  const previous = world.v2v.lastSent[String(car.id)];
  return previous ? (car.speed - previous.speed) / ((world.tick - previous.tSent) * DT) : 0;
}
interface Pt { x: number; y: number }
function position(car: Car): Pt { return routePose(makeRoute(car.approach, car.route), car.s).position; }
