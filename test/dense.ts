import { createWorld, step, type World } from '../src/core/index.js';
import { laneProgress, sameLeg } from '../src/core/movement.js';
import { exitApproach, makeRoute } from '../src/core/routes.js';
import type { Car } from '../src/core/types.js';
import { config } from './fixtures.js';

const DT = 0.05;
export interface DenseStats {
  world: World; ticks: number; collisions: number; approachRearEnds: string[]; excludedContacts: Set<string>;
  outboundViolations: string[]; maxOnApproach: number; maxDrop: number; maxRise: number;
  samples: number; below005: number; below1: number; d8BindingTicks: number;
  disallowed: string[]; unslowed: string[];
}
const cache = new Map<number, DenseStats>();
const gapOf = (follower: Car, leader: Car): number => onApproach(follower)
  ? leader.s - follower.s : laneProgress(leader) - laneProgress(follower);
const onApproach = (car: Car): boolean => car.s < makeRoute(car.approach, car.route).entryEndS;

/** Density 30, seed `seed`, 300 s. Memoised so each seed is simulated once per test run. */
export function runDense(seed: number, ticks = 6000): DenseStats {
  const key = seed * 1e6 + ticks, hit = cache.get(key);
  if (hit) return hit;
  const world = createWorld(config({ connectedPct: 0, sensorRangeM: 25 }), seed);
  const stats: DenseStats = { world, ticks, collisions: 0, approachRearEnds: [], excludedContacts: new Set(),
    outboundViolations: [], maxOnApproach: 0, maxDrop: 0, maxRise: 0, samples: 0, below005: 0, below1: 0,
    d8BindingTicks: 0, disallowed: [], unslowed: [] };
  let outboundTicks = new Map<string, number>();
  for (let t = 0; t < ticks; t++) {
    const prior = new Map(world.cars.map(item => [item.id, { ...item }]));
    const pairs = followerPairs(world);
    step(world);
    trackLimits(stats, prior);
    trackShortfall(stats, prior, pairs);
    trackCollisions(stats, prior, outboundTicks);
    outboundTicks = trackOutbound(world, outboundTicks);
    for (const dir of ['N', 'E', 'S', 'W'] as const) {
      const n = world.cars.filter(item => item.approach === dir && onApproach(item)).length;
      stats.maxOnApproach = Math.max(stats.maxOnApproach, n);
    }
  }
  stats.collisions = world.collisionCounts.total;
  cache.set(key, stats);
  return stats;
}
interface Pair { follower: number; leader: number; shortfall: number }
function followerPairs(world: World): Pair[] {
  const pairs: Pair[] = [];
  for (const follower of world.cars) {
    if (follower.wreckUntil !== null) continue;
    let best: { leader: Car; gap: number } | undefined;
    for (const leader of world.cars) {
      if (leader === follower || (leader.wreckUntil !== null && leader.wreckUntil <= world.tick)
        || !sameLeg(follower, leader)) continue;
      const gap = gapOf(follower, leader);
      if (gap > 0 && (!best || gap < best.gap)) best = { leader, gap };
    }
    if (best) pairs.push({ follower: follower.id, leader: best.leader.id,
      shortfall: best.gap - 6.5 - follower.speed });
  }
  return pairs;
}
function trackLimits(stats: DenseStats, prior: Map<number, Car>): void {
  for (const item of stats.world.cars) {
    const old = prior.get(item.id);
    if (!old || old.wreckUntil !== null || item.wreckUntil !== null) continue;
    stats.maxDrop = Math.max(stats.maxDrop, old.speed - item.speed);
    stats.maxRise = Math.max(stats.maxRise, item.speed - old.speed);
  }
}
/** A shortfall below -0.05 m is allowed only while the gap opens, D8 binds, or this tick restored the gap. */
function trackShortfall(stats: DenseStats, prior: Map<number, Car>, pairs: Pair[]): void {
  const { world } = stats;
  for (const pair of pairs) {
    const follower = world.cars.find(item => item.id === pair.follower);
    const leader = world.cars.find(item => item.id === pair.leader);
    const old = prior.get(pair.follower);
    if (!follower || !leader || !old) continue;
    stats.samples++;
    if (pair.shortfall < -1) stats.below1++;
    if (pair.shortfall >= -0.05) continue;
    stats.below005++;
    const binding = old.speed - follower.speed >= 7 * DT - 1e-9 || follower.speed === 0;
    if (binding) stats.d8BindingTicks++;
    const opening = leader.speed > follower.speed;
    const restored = sameLeg(follower, leader) && gapOf(follower, leader) - 6.5 - follower.speed >= -0.05;
    const detail = JSON.stringify({ tick: world.tick, shortfall: pair.shortfall, old, follower, leader });
    if (!opening && follower.speed >= old.speed) stats.unslowed.push(detail);
    if (!opening && !binding && !restored) stats.disallowed.push(detail);
  }
}
function trackCollisions(stats: DenseStats, prior: Map<number, Car>, outboundTicks: Map<string, number>): void {
  const { world } = stats;
  for (const event of world.events) {
    if (event.tick !== world.tick - 1 || event.type !== 'collision') continue;
    const a = prior.get(event.carA) ?? world.cars.find(item => item.id === event.carA);
    const b = prior.get(event.carB) ?? world.cars.find(item => item.id === event.carB);
    if (!a || !b) continue;
    if (a.approach === b.approach) {
      const leader = a.s >= b.s ? a : b, follower = leader === a ? b : a;
      if (onApproach(follower)) {
        const pair = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
        // Past outboundStartS the leader is a crossing obstacle: a counted collision, not a rear-end (D11a).
        if (leader.s < makeRoute(leader.approach, leader.route).outboundStartS) {
          stats.approachRearEnds.push(JSON.stringify({ tick: world.tick, a, b }));
        } else stats.excludedContacts.add(pair);
      }
    }
    const liveA = world.cars.find(item => item.id === a.id) ?? a;
    const liveB = world.cars.find(item => item.id === b.id) ?? b;
    const sameOutbound = exitApproach(liveA.approach, liveA.route) === exitApproach(liveB.approach, liveB.route)
      && liveA.s >= makeRoute(liveA.approach, liveA.route).outboundStartS
      && liveB.s >= makeRoute(liveB.approach, liveB.route).outboundStartS;
    if (sameOutbound) {
      const follower = laneProgress(liveA) < laneProgress(liveB) ? liveA : liveB;
      const leader = follower === liveA ? liveB : liveA;
      if ((outboundTicks.get(`${follower.id}:${leader.id}`) ?? 0) >= 20) {
        stats.outboundViolations.push(JSON.stringify({ tick: world.tick, a, b }));
      }
    }
  }
}
/** Pairs that have shared an exit leg and keep following each other, with how many ticks. */
function trackOutbound(world: World, previous: Map<string, number>): Map<string, number> {
  const next = new Map<string, number>();
  for (let i = 0; i < world.cars.length; i++) for (let j = i + 1; j < world.cars.length; j++) {
    const a = world.cars[i]!, b = world.cars[j]!;
    if (a.wreckUntil !== null || b.wreckUntil !== null
      || exitApproach(a.approach, a.route) !== exitApproach(b.approach, b.route)
      || a.s < makeRoute(a.approach, a.route).outboundStartS
      || b.s < makeRoute(b.approach, b.route).outboundStartS) continue;
    const follower = laneProgress(a) < laneProgress(b) ? a : b, leader = follower === a ? b : a;
    const key = `${follower.id}:${leader.id}`;
    next.set(key, (previous.get(key) ?? 0) + 1);
  }
  return next;
}
