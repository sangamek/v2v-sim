import { describe, expect, it } from 'vitest';
import { cars, createWorld, tick, type World } from '../../src/core/index.js';
import {
  advance, config, crossing, minBearingDeg, nearestCornerDistance, ofType, placed, seesTarget,
  type Entry,
} from './helpers.js';

// A9: line-of-sight sensor geometry (design section 6). Unconnected cars only, so V2V cannot mask the sensor.
const still = (approach: Entry['approach']): Entry =>
  ({ tick: 0, approach, route: 'straight', connected: false, speed: 0 });
const quiet = (extra: Parameters<typeof config>[0] = {}) => config({ connectedPct: 0, densityPerMin: 2, ...extra });

/** North car (id 1) faces south on a clear road; the south car (id 2) faces it. Nearest corner is 2.6 m off-axis. */
function opposing(rangeM: number, offsetM: number): World {
  const dy = Math.sqrt((rangeM + offsetM) ** 2 - 2.6 ** 2), s = (115.5 - dy) / 2;
  return placed(quiet({ sensorRangeM: rangeM }), [still('N'), still('S')], [{ s }, { s }]);
}
/** North car (id 1) has its front centre at y = 4, beside the box. The target crosses the cross road at `bearing`. */
function beside(side: 'E' | 'W', bearing: number): World {
  const tan = Math.tan(bearing * Math.PI / 180);
  // E car: nearest-bearing corner is its front-left corner at y = 0.85 (3.15 m ahead of the observer).
  // W car: nearest-bearing corner is its front-right corner at y = -2.65 (6.65 m ahead).
  const s = side === 'E' ? 60 - (-1.75 + tan * 3.15 + 2.25) : 60 + (-1.75 - tan * 6.65 - 2.25);
  return placed(quiet(), [still('N'), still(side)], [{ s: 53.75 }, { s }]);
}
const detections = (world: World, ticks: number, observer: number, other: number) =>
  ofType(advance(world, ticks, false).events, 'detected')
    .filter(e => e.tick >= 1 && e.carId === observer && e.otherCarId === other);

describe('A9 test geometry (passes before the sensor exists)', () => {
  it('places the opposing pair at the requested nearest-corner distance', () => {
    for (const offset of [-0.05, -0.001, 0.05]) {
      const [a, b] = cars(opposing(25, offset));
      expect(nearestCornerDistance(a!, b!)).toBeCloseTo(25 + offset, 9);
    }
  });
  it('places the side target at the requested bearing from the observer heading', () => {
    for (const side of ['E', 'W'] as const) for (const bearing of [59.5, 60.5]) {
      const [a, b] = cars(beside(side, bearing));
      expect(minBearingDeg(a!, b!)).toBeCloseTo(bearing, 6);
    }
  });
});

describe('A9 sensor range probes sensorRangeM just below, at and just above', () => {
  for (const range of [10, 25, 60]) {
    it(`sees the nearest corner 0.05 m inside ${range} m`, () => {
      expect(detections(opposing(range, -0.05), 2, 1, 2).length).toBeGreaterThan(0);
    });
    it(`sees the nearest corner at the ${range} m limit (1 mm inside; exact equality is float noise)`, () => {
      expect(detections(opposing(range, -0.001), 2, 1, 2).length).toBeGreaterThan(0);
    });
    it(`does not see the nearest corner 0.05 m beyond ${range} m`, () => {
      expect(detections(opposing(range, 0.05), 2, 1, 2)).toEqual([]);
    });
  }
});

describe('A9 field of view is 120 degrees, so +-60 degrees', () => {
  for (const side of ['E', 'W'] as const) {
    it(`sees a car from the ${side} side whose nearest corner is 59.5 degrees off the heading`, () => {
      expect(detections(beside(side, 59.5), 2, 1, 2).length).toBeGreaterThan(0);
    });
    it(`does not see a car from the ${side} side whose nearest corner is 60.5 degrees off the heading`, () => {
      expect(detections(beside(side, 60.5), 2, 1, 2)).toEqual([]);
    });
  }
});

describe('A9 buildings hide a car until the line of sight clears', () => {
  it('detects each car only once the reference line of sight to the other is clear', () => {
    // Range 60 m so that range never hides the car: only the corner buildings can.
    const world = createWorld(quiet({ sensorRangeM: 60, spawnSchedule: crossing(0, 6, false, false) }), 1);
    const trace = advance(world, 200);
    const ids = { E: 1, N: 2 };
    for (const [observer, target] of [[ids.N, ids.E], [ids.E, ids.N]] as const) {
      const views = trace.frames.map(f => [f.find(c => c.id === observer), f.find(c => c.id === target)] as const);
      const clearAt = views.findIndex(([o, t]) => o && t && seesTarget(o, t, 60));
      const hiddenFrames = views.filter(([o, t]) => o && t && seesTarget(o, t, 60, false) && !seesTarget(o, t, 60));
      const first = ofType(trace.events, 'detected').find(e => e.carId === observer && e.otherCarId === target);
      expect(clearAt, 'the reference sensor must see the car at some frame').toBeGreaterThan(0);
      expect(hiddenFrames.length, 'frames in range and in view but behind a building').toBeGreaterThanOrEqual(20);
      expect(first, `car ${observer} detects car ${target}`).toBeDefined();
      // The sensor may use the pre-move or post-move pose of the step, hence a window of one tick.
      expect(first!.tick).toBeGreaterThanOrEqual(clearAt);
      expect(first!.tick).toBeLessThanOrEqual(clearAt + 1);
    }
    expect(tick(world)).toBe(200);
  });
});
