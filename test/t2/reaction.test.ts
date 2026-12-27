import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/core/index.js';
import { advance, config, crossing, ofType, spawnIds } from './helpers.js';

// East car spawns at tick 0 (id 1), north car at tick 6 (id 2): both go straight at 11 m/s, the free-flow speed,
// so on a clear road neither car ever brakes. Corner buildings hide each car until the box is close.
const REACTION_TICKS = 6; // 0.3 s at 20 ticks per second

describe('A10 reaction delay', () => {
  it('brakes no earlier than 6 ticks (0.3 s) after the first detection of the other car', () => {
    const world = createWorld(config({
      connectedPct: 0, densityPerMin: 2, spawnSchedule: crossing(0, 6, false, false),
    }), 1);
    const trace = advance(world, 160);
    const detected = ofType(trace.events, 'detected');
    const braked: number[] = [];
    for (const id of [1, 2]) {
      const firstSeen = detected.find(e => e.carId === id);
      const firstBrake = trace.frames.findIndex(frame => frame.some(c => c.id === id && c.braking));
      if (firstBrake < 0) continue;
      braked.push(id);
      expect(firstSeen, `car ${id} braked at tick ${firstBrake} without ever detecting a car`).toBeDefined();
      expect(firstBrake - firstSeen!.tick, `car ${id} first braking tick minus first detection tick`)
        .toBeGreaterThanOrEqual(REACTION_TICKS);
    }
    expect(braked.length, 'at least one car must brake for the sensed conflict').toBeGreaterThan(0);
  });
});

describe('A12 mixed fleet', () => {
  it('a connected car detects an unconnected car it has no message from', () => {
    // East car is connected (id 1); the north car is not (id 2).
    const world = createWorld(config({
      connectedPct: 50, densityPerMin: 2, sensorRangeM: 25, spawnSchedule: crossing(0, 6, true, false),
    }), 1);
    const trace = advance(world, 160);
    const ids = spawnIds(trace.events);
    expect(ids).toEqual({ E: 1, N: 2 });
    const seen = ofType(trace.events, 'detected').filter(e => e.carId === ids.E && e.otherCarId === ids.N);
    expect(seen.length, 'connected car detects the unconnected car').toBeGreaterThan(0);
    const unconnectedTraffic = trace.events.filter(e =>
      (e.type === 'msgSent' && e.sender === ids.N)
      || ((e.type === 'msgDelivered' || e.type === 'msgLost') && (e.sender === ids.N || e.receiver === ids.N)));
    expect(unconnectedTraffic, 'the unconnected car sends and receives nothing').toEqual([]);
  });
});
