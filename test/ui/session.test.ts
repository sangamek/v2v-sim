import { describe, expect, it } from 'vitest';
import { events } from '../../src/core/index.js';
import { DEFAULT_CONFIG } from '../../src/ui/config.js';
import { Session } from '../../src/ui/session.js';

const cfg = { ...DEFAULT_CONFIG, connectedPct: 100, densityPerMin: 30 };
const spawns = (s: Session, id: 'without' | 'with') => events(s.panes[id].world, 0)
  .filter(e => e.type === 'spawn');

describe('session', () => {
  it('runs both panes from one seed with identical arrivals but different connectivity', () => {
    const s = new Session(cfg, 7);
    s.advance(300);
    expect(s.panes.without.world.seed).toBe(s.panes.with.world.seed);
    expect(spawns(s, 'without').length).toBeGreaterThan(0);
    expect(spawns(s, 'without').map(e => e.type === 'spawn' && [e.tick, e.approach])).toEqual(
      spawns(s, 'with').map(e => e.type === 'spawn' && [e.tick, e.approach]));
    expect(s.cars('without').every(c => !c.connected)).toBe(true);
    expect(s.cars('with').some(c => c.connected)).toBe(true);
  });
  it('reset recreates both worlds at tick 0 and is repeatable', () => {
    const s = new Session(cfg, 7);
    s.advance(200);
    const first = JSON.stringify(s.cars('with'));
    s.reset(cfg, 7);
    expect(s.tick).toBe(0);
    expect(s.panes.with.series.series.throughput.values().length).toBe(0);
    s.advance(200);
    expect(JSON.stringify(s.cars('with'))).toBe(first);
  });
  it('feeds sparklines from the real counters every simulated second', () => {
    const s = new Session(cfg, 7);
    s.advance(60 * 20);
    expect(s.panes.with.series.series.throughput.values().length).toBe(60);
    expect(s.panes.with.series.series.throughput.sum()).toBe(s.counters('with').exited);
  });
  it('reports sensor sight as unknown (null) while the core emits no detected events', () => {
    const s = new Session(cfg, 7);
    s.advance(100);
    expect(s.sensorSeers('with')).toBeNull();
  });
});
