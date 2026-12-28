import { describe, expect, it } from 'vitest';
import { counters, createWorld, step } from '../src/core/index.js';
import { followingTargetSpeed, movementStep, sameLeg } from '../src/core/movement.js';
import { exitApproach, makeRoute } from '../src/core/routes.js';
import { outcomesStep } from '../src/core/outcomes.js';
import { runDense, watchPair } from './dense.js';
import { car, config } from './fixtures.js';

describe('car following (D8, D11, D12)', () => {
  it('F7 sameLeg follows approach leaders and box followers merging onto one exit leg', () => {
    expect(sameLeg(car(2, 54, 'N', 'straight', 11), car(1, 57, 'N', 'left', 6))).toBe(true);
    expect(exitApproach('E', 'right')).toBe('N');
    // E-right outboundStartS is 59.249, so s = 58 is still inside the box.
    expect(makeRoute('E', 'right').outboundStartS).toBeCloseTo(59.249, 3);
    expect(sameLeg(car(3, 58, 'E', 'right', 4), car(4, 70, 'S', 'straight', 11))).toBe(true);
  });

  it('H1/F7/T5/C1 density 30, seeds 1-8: no rear-end, no hidden same-route leader, D8/D12/D15 hold', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const stats = runDense(seed), arrivals = stats.world.spawnIndex.reduce((sum, value) => sum + value, 0);
      const detail = `seed ${seed}: spawned ${counters(stats.world).spawned}/${arrivals}`;
      expect(stats.approachRearEnds, detail).toEqual([]);
      expect(stats.outboundViolations, detail).toEqual([]);
      expect(stats.invisibleSameRoute, detail).toBe(0);
      expect(stats.disallowed, detail).toEqual([]);
      expect(stats.maxDrop, detail).toBeLessThanOrEqual(7 * 0.05 + 1e-9);
      expect(stats.maxRise, detail).toBeLessThanOrEqual(2.5 * 0.05 + 1e-9);
      expect(stats.maxOnApproach, detail).toBeGreaterThanOrEqual(4);
      expect(counters(stats.world).backlog, detail).toBe(arrivals - counters(stats.world).spawned);
    }
  }, 120000);

  it('M2 density 30, seed 1: the 1 s + 2 m gap is only short while D8 binds, the gap opens or it is restored', () => {
    const stats = runDense(1);
    expect(stats.samples).toBeGreaterThan(50000);
    expect(stats.d8BindingTicks).toBeGreaterThan(0);
    expect(stats.disallowed).toEqual([]);
    expect(stats.unslowed).toEqual([]);
  }, 120000);

  it('D12 target speed is the lower of the standstill-stopping and the headway-restoring speed', () => {
    // Stopping binds: only 14 * clearance + leader² can be shed at 7 m/s² (cruise raised to expose it).
    expect(followingTargetSpeed(26.5, 20, 0, 100)).toBeCloseTo(Math.sqrt(14 * 20), 10);
    // Headway restoring binds: (gap - 6.5 + vLeader * DT) / (1 + DT).
    expect(followingTargetSpeed(9.5, 5, 0, 11)).toBeCloseTo(3 / 1.05, 10);
    // An opening gap never asks the follower to brake, and it may still accelerate.
    expect(followingTargetSpeed(7, 2, 5, 11)).toBe(2);
    expect(followingTargetSpeed(30, 2, 5, 11)).toBeCloseTo(2.125, 10);
  });

  it('H1 follows a same-approach wreck inside the box until it leaves, with no collision', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [{ ...car(1, 58.85, 'N', 'straight'), wreckUntil: 200 }, car(2, 43, 'N', 'straight', 11)];
    for (let tick = 0; tick < 150; tick++) step(world);
    expect(world.collisionCounts.total).toBe(0);
    const follower = world.cars.find(item => item.id === 2)!;
    expect(follower.speed).toBeLessThan(0.01);
    expect(58.85 - follower.s).toBeGreaterThanOrEqual(6.5);
  });

  it('F8/M2/C4 two N-right cars keep 6.5 m and the D12/D15 headway predicate through the leader turn', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(1, 15, 'N', 'right', 11), car(2, -2.5, 'N', 'right', 11)];
    const watch = watchPair(world, 2, 1, 150);
    expect(world.collisionCounts.total).toBe(0);
    expect(watch.minGap).toBeGreaterThanOrEqual(6.5);
    expect(watch.disallowed).toEqual([]);
    expect(watch.unslowed).toEqual([]);
  });

  it('C4 an 11 m/s N-straight car approaching a wreck at s = 40 obeys the D12/D15 predicate and stops', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(2, 0, 'N', 'straight', 11), { ...car(1, 40, 'N', 'straight'), wreckUntil: 500 }];
    const watch = watchPair(world, 2, 1, 150);
    expect(world.collisionCounts.total).toBe(0);
    expect(watch.minGap).toBeGreaterThanOrEqual(6.5);
    expect(watch.disallowed).toEqual([]);
    expect(watch.unslowed).toEqual([]);
  });

  it('C1 a follower sees a same-route wreck just past the box exit and keeps a 6.5 m gap', () => {
    const exitStart = makeRoute('N', 'straight').outboundStartS;
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [{ ...car(1, exitStart + 0.1, 'N', 'straight'), wreckUntil: 500 },
      car(2, exitStart + 0.1 - 17.5, 'N', 'straight', 11)];
    const watch = watchPair(world, 2, 1, 120);
    expect(world.collisionCounts.total).toBe(0);
    expect(watch.minGap).toBeGreaterThanOrEqual(6.5);
    expect(watch.disallowed).toEqual([]);
  });

  it('C2 a 10.9 m/s follower 7.8 m behind a slightly faster leader restores its gap within 60 ticks', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 1);
    world.cars = [car(1, 20, 'N', 'straight', 11), car(2, 12.2, 'N', 'straight', 10.9)];
    const watch = watchPair(world, 2, 1, 60);
    const leader = world.cars.find(item => item.id === 1)!, follower = world.cars.find(item => item.id === 2)!;
    expect(leader.s - follower.s - 6.5 - follower.speed).toBeGreaterThanOrEqual(-1);
    expect(watch.maxDrop).toBeLessThanOrEqual(4 * 0.05 + 1e-9);
    expect(watch.disallowed).toEqual([]);
  });

  it('M3 brakes an S-straight car inside the box behind an E-right car that has merged ahead of it', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 3);
    world.cars = [car(1, 61.5, 'E', 'right', 4), car(2, 57.5, 'S', 'straight', 11)];
    world.nextId = 3;
    const exitStart = makeRoute('S', 'straight').outboundStartS;
    step(world);
    expect(world.cars.find(item => item.id === 2)!.braking).toBe(true);
    for (let tick = 0; tick < 11; tick++) step(world);
    expect(world.cars.find(item => item.id === 2)!.s).toBeLessThan(exitStart);
  });

  it('L6 counts an unavoidable merge collision and never brakes harder than 7 m/s²', () => {
    const world = createWorld(config({ spawnSchedule: [] }), 4);
    world.cars = [car(1, 60, 'E', 'right', 4), car(2, 60.6, 'S', 'straight', 11)];
    world.nextId = 3;
    for (let tick = 0; tick < 60 && world.collisionCounts.total === 0; tick++) {
      const prior = new Map(world.cars.map(item => [item.id, { ...item }]));
      movementStep(world);
      for (const item of world.cars) {
        const old = prior.get(item.id);
        if (old && old.wreckUntil === null) expect(old.speed - item.speed).toBeLessThanOrEqual(7 * 0.05 + 1e-9);
      }
      outcomesStep(world);
      world.tick++;
    }
    expect(world.collisionCounts.total).toBeGreaterThan(0);
  });
});
