import { describe, expect, it } from 'vitest';
import { counters, createWorld, events, step, tick, type SimConfig } from '../../src/core/index.js';
import { runScenario, type Scenario } from '../../src/scenarios/index.js';

// The scenario runner itself (it passes before the V2V layer exists; it guards runScenario).
const right: SimConfig = { connectedPct: 60, lossPct: 0, latencyMs: 0, densityPerMin: 12, sensorRangeM: 25 };
const scenario = (extra: Partial<Scenario> = {}): Scenario =>
  ({ id: 'run-test', version: 1, seed: 21, config: right, durationS: 30, expected: {}, ...extra });

function reference(config: SimConfig, seed: number, ticks: number) {
  const world = createWorld(config, seed), all: unknown[] = [];
  for (let i = 0; i < ticks; i++) { step(world); all.push(...events(world, tick(world) - 1)); }
  return { all, counters: counters(world) };
}

describe('runScenario', () => {
  it('throws for a scenario whose seed is not pinned', () => {
    expect(() => runScenario(scenario({ seed: null }))).toThrow(/seed/);
  });
  it('runs the right pane as configured and the left pane at 0% connected on the same seed', () => {
    const result = runScenario(scenario());
    const r = reference(right, 21, 600), l = reference({ ...right, connectedPct: 0 }, 21, 600);
    expect(JSON.stringify(result.right.events)).toBe(JSON.stringify(r.all));
    expect(JSON.stringify(result.left.events)).toBe(JSON.stringify(l.all));
    expect(result.right.collisions).toBe(r.counters.collisions.total);
    expect(result.left.collisions).toBe(l.counters.collisions.total);
  });
  it('keeps the full event history, not just the last 10 s of the ring buffer', () => {
    const { right: pane } = runScenario(scenario({ durationS: 30 }));
    // The ring buffer keeps the last 200 ticks of a 600 tick run, so early events prove full collection.
    expect(pane.events.some(e => e.tick < 100), 'first 5 s kept').toBe(true);
    expect(pane.events.some(e => e.tick >= 400), 'last 10 s kept').toBe(true);
  });
  it('counts yield events from the history', () => {
    const { right: pane } = runScenario(scenario());
    expect(pane.yieldEvents).toBe(pane.events.filter(e => e.type === 'yield').length);
  });
  it('clears the connected flag of scripted cars in the left pane only', () => {
    const crash = scenario({
      seed: 3, durationS: 15, config: { ...right, connectedPct: 100, densityPerMin: 2 },
      spawnSchedule: [
        { tick: 0, approach: 'N', route: 'left', connected: true, speed: 11 },
        { tick: 0, approach: 'S', route: 'left', connected: true, speed: 11 },
      ],
    });
    const { left } = runScenario(crash);
    expect(left.counters.collisions.total, 'the two left turners collide without V2V').toBeGreaterThanOrEqual(1);
    expect(left.counters.collisions.connectedConnected).toBe(0);
    expect(left.counters.collisions.connectedUnconnected).toBe(0);
  });
  it('uses the scenario spawnSchedule when the config has none', () => {
    const scripted = scenario({
      config: { ...right, densityPerMin: 2 }, durationS: 5,
      spawnSchedule: [{ tick: 3, approach: 'W', route: 'right', connected: false, speed: 5 }],
    });
    const spawns = runScenario(scripted).left.events.filter(e => e.type === 'spawn');
    expect(spawns.map(e => [e.tick, e.type === 'spawn' && e.approach])).toEqual([[3, 'W']]);
  });
});
