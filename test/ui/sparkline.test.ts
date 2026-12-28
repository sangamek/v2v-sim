import { describe, expect, it } from 'vitest';
import type { CountersView } from '../../src/core/index.js';
import { PaneSeries, Ring, WINDOW_SECONDS } from '../../src/ui/sparkline.js';

const counters = (total: number, near: number, exited: number): CountersView => ({
  collisions: { connectedConnected: 0, connectedUnconnected: 0, unconnectedUnconnected: total, total },
  nearMisses: near, spawned: 0, exited, backlog: 0, meanDelay: null,
  messagesSent: 0, messagesDelivered: 0, messagesLost: 0,
});

describe('sparklines', () => {
  it('ring buffer keeps only the newest 60 samples', () => {
    const r = new Ring();
    for (let i = 0; i < 75; i++) r.push(i);
    expect(r.values().length).toBe(WINDOW_SECONDS);
    expect(r.values()[0]).toBe(15);
    expect(r.values().at(-1)).toBe(74);
  });
  it('samples once per simulated second and derives throughput from exited deltas', () => {
    const s = new PaneSeries();
    let calls = 0;
    const get = (c: CountersView) => () => { calls++; return c; };
    for (let tick = 1; tick <= 19; tick++) s.sample(tick, get(counters(0, 0, 9)));
    expect(calls).toBe(0); // not a boundary yet
    s.sample(20, get(counters(0, 0, 3)));
    s.sample(40, get(counters(1, 2, 3)));
    s.sample(60, get(counters(1, 2, 7)));
    expect(s.series.throughput.values()).toEqual([3, 0, 4]);
    expect(s.series.collisions.values()).toEqual([0, 1, 0]);
    expect(s.series.nearMisses.values()).toEqual([0, 2, 0]);
  });
  it('drops samples older than 60 s per series', () => {
    const s = new PaneSeries();
    for (let sec = 1; sec <= 70; sec++) s.sample(sec * 20, () => counters(0, 0, sec));
    expect(s.series.throughput.values().length).toBe(60);
    expect(s.series.throughput.sum()).toBe(60);
  });
});
