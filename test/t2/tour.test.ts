import { describe, expect, it } from 'vitest';
import { runScenario, TOUR, type PaneExpect, type PaneResult } from '../../src/scenarios/index.js';

// A13: the 7 guided-tour scenes (design section 10). Seeds are pinned by the T2 coder; while any seed is null
// the scene tests fail on the seed assertion, before running anything.
const IDS = [
  'tour-1-meet', 'tour-2-blind-corner', 'tour-3-turn-on-v2v', 'tour-4-mixed-fleet', 'tour-5-packet-loss',
  'tour-6-latency', 'tour-7-your-turn',
];
const scene = (n: number) => TOUR[n - 1]!;

function meets(label: string, pane: PaneResult, expected: PaneExpect | undefined): void {
  if (!expected) return;
  if (expected.collisionsMin !== undefined) {
    expect(pane.collisions, `${label} collisions`).toBeGreaterThanOrEqual(expected.collisionsMin);
  }
  if (expected.collisionsMax !== undefined) {
    expect(pane.collisions, `${label} collisions`).toBeLessThanOrEqual(expected.collisionsMax);
  }
  if (expected.yieldEventsMin !== undefined) {
    expect(pane.yieldEvents, `${label} yield events`).toBeGreaterThanOrEqual(expected.yieldEventsMin);
  }
}

describe('A13 tour data', () => {
  it('has the 7 scenes with the section 10 ids, in order, at version 1', () => {
    expect(TOUR.map(s => s.id)).toEqual(IDS);
    expect(TOUR.every(s => s.version === 1)).toBe(true);
  });
  it('pins every seed (unsigned 32-bit integer, not null)', () => {
    expect(TOUR.filter(s => s.seed === null || !Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff)
      .map(s => s.id), 'scenes with an unpinned seed').toEqual([]);
  });
  it('gives scenes 1 and 7 no assertions', () => {
    expect(scene(1).expected).toEqual({});
    expect(scene(7).expected).toEqual({});
  });
  it('uses only the expectations section 10 states for scenes 2 to 6', () => {
    expect(scene(2).expected).toEqual({
      left: { collisionsMin: 1 }, right: { collisionsMax: 0, yieldEventsMin: 1 } });
    expect(scene(3).expected).toEqual({ left: { collisionsMin: 1 }, right: { collisionsMax: 0 } });
    expect(scene(4).expected).toEqual({ rightFewerCollisionsThanLeft: true });
    expect(scene(5).expected).toEqual({ right: { collisionsMin: 1 } });
    expect(scene(6).expected).toEqual({ right: { collisionsMin: 1 } });
  });
  it('sets up each scene as the table states', () => {
    const c = (n: number) => scene(n).config;
    expect(scene(2).spawnSchedule?.length, 'scene 2 is scripted').toBe(2);
    expect(c(3)).toMatchObject({ connectedPct: 100, lossPct: 0, latencyMs: 0 });
    expect(scene(3).durationS).toBe(60);
    expect(c(4).connectedPct).toBe(50);
    expect(scene(4).durationS).toBe(120);
    expect(c(5)).toMatchObject({ connectedPct: 100, lossPct: 90 });
    expect(c(6)).toMatchObject({ connectedPct: 100, latencyMs: 800 });
  });
  it('keeps every config inside the SimConfig bounds', () => {
    for (const s of TOUR) {
      const c = s.config;
      expect(c.connectedPct >= 0 && c.connectedPct <= 100, s.id).toBe(true);
      expect(c.lossPct >= 0 && c.lossPct <= 100, s.id).toBe(true);
      expect(c.latencyMs >= 0 && c.latencyMs <= 1000, s.id).toBe(true);
      expect(c.densityPerMin >= 2 && c.densityPerMin <= 30, s.id).toBe(true);
      expect(c.sensorRangeM >= 10 && c.sensorRangeM <= 60, s.id).toBe(true);
      expect(s.durationS, s.id).toBeGreaterThan(0);
    }
  });
});

describe('A13 tour outcomes (one fixed seed per scene)', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    it(`scene ${n} (${IDS[n - 1]}) meets its expected outcome`, () => {
      const s = scene(n);
      expect(s.seed, `${s.id} seed is pinned`).not.toBeNull();
      const result = runScenario(s);
      meets('left pane', result.left, s.expected.left);
      meets('right pane', result.right, s.expected.right);
      if (s.expected.rightFewerCollisionsThanLeft) {
        expect(result.right.collisions, 'right collisions below left').toBeLessThan(result.left.collisions);
      }
    });
  }
});
