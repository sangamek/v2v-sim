import { describe, expect, it } from 'vitest';
import { events } from '../../src/core/index.js';
import { DEFAULT_CONFIG } from '../../src/ui/config.js';
import { Session } from '../../src/ui/session.js';

const cfg = { ...DEFAULT_CONFIG, connectedPct: 100, densityPerMin: 30 };
const spawns = (s: Session, id: 'without' | 'with') => events(s.panes[id].world, 0)
  .filter(e => e.type === 'spawn');

describe('session', () => {
  it('runs both panes from one seed with the same arrival draws but different connectivity', () => {
    const s = new Session(cfg, 7);
    s.advance(300);
    expect(s.panes.without.world.seed).toBe(s.panes.with.world.seed);
    // V2V changes traffic, so spawn ticks differ (D17). The shared invariant is the draw sequence: per approach,
    // the Nth car spawned in each pane takes the same route, compared up to the shorter length.
    const routes = (id: 'without' | 'with', approach: string) => spawns(s, id)
      .flatMap(e => (e.type === 'spawn' && e.approach === approach ? [e.route] : []));
    let compared = 0;
    for (const approach of ['N', 'E', 'S', 'W']) {
      const a = routes('without', approach), b = routes('with', approach), n = Math.min(a.length, b.length);
      expect(a.slice(0, n), `approach ${approach}`).toEqual(b.slice(0, n));
      compared += n;
    }
    expect(compared).toBeGreaterThan(0);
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
  it('reports sensor sight as unknown (null) before any detected event and as a set once one exists', () => {
    const s = new Session(cfg, 7);
    expect(s.sensorSeers('with')).toBeNull();
    let observer: { pane: 'without' | 'with'; carId: number } | null = null;
    for (let i = 0; i < 1200 && observer === null; i++) {
      s.advance(1);
      for (const pane of ['without', 'with'] as const) {
        const w = s.panes[pane].world;
        const found = events(w, w.tick - 1).find(e => e.type === 'detected');
        if (found && found.type === 'detected') observer = { pane, carId: found.carId };
      }
    }
    expect(observer, 'a detected event within 60 s').not.toBeNull();
    const seers = s.sensorSeers(observer!.pane);
    expect(seers).not.toBeNull();
    expect(seers!.has(observer!.carId)).toBe(true);
    expect(s.sensorSeers(observer!.pane === 'with' ? 'without' : 'with')).not.toBeNull();
  });
});
