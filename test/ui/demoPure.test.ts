import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src/core/index.js';
import { RADIO_RANGE_M } from '../../src/core/v2v.js';
import {
  FADE_TICKS, PULSE_TICKS, RadioLog, SENSOR_HALF_FOV_RAD, hoverGeometry, radioMarkers,
} from '../../src/ui/radioViz.js';
import { TINTS, explain, tintFor, yieldBadge } from '../../src/ui/explainer.js';
import { CollisionWatch, REPLAY_LEAD_TICKS, SnapshotRing } from '../../src/ui/history.js';
import { createWorld, snapshot, step, type World } from '../../src/core/index.js';
const sensingSource = Object.values(import.meta.glob('../../src/core/sensing.ts', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>)[0]!;

const pos = new Map([[1, { x: 0, y: 0 }], [2, { x: 10, y: 0 }]]);
const delivered = (tick: number): SimEvent => ({ type: 'msgDelivered', tick, sender: 1, receiver: 2, messageSeq: 1 });
const lost = (tick: number, reason: 'range' | 'loss' = 'loss'): SimEvent =>
  ({ type: 'msgLost', tick, sender: 1, receiver: 2, messageSeq: 1, reason });

describe('radio visualisation mapping', () => {
  it('a delivery is a pulse that moves from sender towards receiver over 0.5 s, then disappears', () => {
    const at = (age: number) => radioMarkers([delivered(100)], pos, 100 + age, false).pulses[0];
    expect(at(0)!.at.x).toBe(0);
    expect(at(PULSE_TICKS / 2)!.at.x).toBeCloseTo(5);
    expect(at(PULSE_TICKS)).toBeUndefined();
  });
  it('a loss is a red dot that fades linearly to nothing over 0.5 s', () => {
    const dot = (age: number) => radioMarkers([lost(100)], pos, 100 + age, false).dots[0];
    expect(dot(0)!.alpha).toBe(1);
    expect(dot(FADE_TICKS / 2)!.alpha).toBeCloseTo(0.5);
    expect(dot(FADE_TICKS)).toBeUndefined();
    expect(FADE_TICKS).toBe(10); // 0.5 s at 20 Hz
  });
  it('reduced motion makes the pulse a static marker at the receiver and the dot constant', () => {
    const p = radioMarkers([delivered(100)], pos, 103, true).pulses[0]!;
    expect(p.isStatic).toBe(true); expect(p.at).toEqual({ x: 10, y: 0 });
    const d = radioMarkers([lost(100)], pos, 105, true).dots[0]!;
    expect(d.isStatic).toBe(true); expect(d.alpha).toBe(1);
  });
  it('places a lost dot beside the sender towards the receiver, and ignores non-radio events', () => {
    const d = radioMarkers([lost(100, 'range'), { type: 'exit', tick: 100, carId: 1 }], pos, 100, false);
    expect(d.dots).toHaveLength(1); expect(d.dots[0]!.at.x).toBeCloseTo(3); expect(d.pulses).toHaveLength(0);
  });
  it('RadioLog keeps only the last 0.5 s of radio events', () => {
    const log = new RadioLog();
    log.add(100, [delivered(100)]); log.add(120, [delivered(120)]);
    expect(log.recent().map(e => e.tick)).toEqual([120]);
  });
  it('hover geometry uses the core radio range, the configured sensor range and the core field of view', () => {
    const g = hoverGeometry(1, 33);
    expect(g.radioRangeM).toBe(RADIO_RANGE_M); expect(g.sensorRangeM).toBe(33); expect(g.halfFov).toBe(SENSOR_HALF_FOV_RAD);
    expect(sensingSource).toMatch(/COS_HALF_FOV = 0\.5;/); // the core's half-FOV is acos(0.5) = 60 degrees
  });
});

describe('conflict explainer', () => {
  const crossing = (): World => {
    const w = createWorld({ connectedPct: 100, lossPct: 0, latencyMs: 0, densityPerMin: 2, sensorRangeM: 25,
      spawnSchedule: [{ tick: 0, approach: 'E', route: 'straight', connected: true, speed: 11 },
        { tick: 6, approach: 'N', route: 'straight', connected: true, speed: 11 }] }, 1);
    for (let i = 0; i < 70; i++) step(w);
    return w;
  };
  it('badge text names the car being yielded to, and is absent otherwise', () => {
    expect(yieldBadge({ yieldingTo: 12 })).toBe('Yielding to #12');
    expect(yieldBadge({ yieldingTo: null })).toBeNull();
  });
  it('tints each car in its own colour and outlines only tiles two conflicting cars both still have ahead', () => {
    const w = crossing();
    expect(Object.values(w.v2v.conflicts).some(c => c.length > 0)).toBe(true);
    const e = explain(w);
    expect(e.tints.map(t => t.color)).toEqual(e.tints.map(t => tintFor(t.carId)));
    expect(e.conflictTiles.length).toBeGreaterThan(0);
    const owners = e.conflictTiles.map(tile => e.tints.filter(t => t.tiles.includes(tile)).length);
    expect(owners.every(n => n >= 2)).toBe(true);
    w.v2v.conflicts = {};
    expect(explain(w).conflictTiles).toEqual([]);
    expect(new Set(TINTS).size).toBe(TINTS.length);
  });
  it('rendering and explaining never mutate the core', () => {
    const w = crossing();
    const before = JSON.stringify(snapshot(w));
    explain(w); explain(w);
    expect(JSON.stringify(snapshot(w))).toBe(before);
  });
});

describe('snapshot ring', () => {
  const fill = (n: number): SnapshotRing<number> => {
    const r = new SnapshotRing<number>();
    for (let t = 0; t <= n * 20; t++) r.offer(t, () => t);
    return r;
  };
  it('holds one entry per simulated second, growing below 5', () => {
    const r = fill(3); expect(r.ticks()).toEqual([0, 20, 40, 60]);
  });
  it('holds exactly 5 at the limit and drops the oldest above it', () => {
    expect(fill(4).ticks()).toEqual([0, 20, 40, 60, 80]);
    expect(fill(5).ticks()).toEqual([20, 40, 60, 80, 100]);
    expect(fill(9).size).toBe(5);
  });
  it('restores from 3 s before the collision, or the oldest kept entry if that is gone', () => {
    const r = fill(8);
    expect(REPLAY_LEAD_TICKS).toBe(60);
    expect(r.forReplay(170)!.tick).toBe(100); // 170 - 60 = 110 -> latest at or before: 100
    expect(r.forReplay(100)!.tick).toBe(80); // 100 - 60 = 40 is gone; the oldest kept is 80 (ticks 80..160)
    expect(new SnapshotRing<number>().forReplay(10)).toBeNull();
  });
});

describe('auto-pause trigger', () => {
  it('fires on a rise in collisions only, not on a repeat or the starting count', () => {
    const w = new CollisionWatch();
    expect([0, 0, 1, 1, 1, 2].map(n => w.update(n))).toEqual([false, false, true, false, false, true]);
    w.reset();
    expect(w.update(0)).toBe(false);
  });
});
