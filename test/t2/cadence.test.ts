import { describe, expect, it } from 'vitest';
import { counters } from '../../src/core/index.js';
import { config, connectedById, ofType, run } from './helpers.js';

// A4 send cadence and A5 latency (design section 7). Full 100% connected traffic, perfect radio unless stated.
const TICKS = 1200;

describe('A4 send cadence', () => {
  const trace = run(config({ densityPerMin: 6 }), 4, TICKS);
  const sends = new Map<number, number[]>();
  for (const e of ofType(trace.events, 'msgSent')) sends.set(e.sender, [...(sends.get(e.sender) ?? []), e.tick]);
  const spawns = new Map(ofType(trace.events, 'spawn').map(e => [e.carId, e.tick]));
  const exits = new Map(ofType(trace.events, 'exit').map(e => [e.carId, e.tick]));

  it('every connected car sends exactly every 2 ticks while it is alive', () => {
    expect(sends.size, 'cars that sent').toBeGreaterThan(10);
    for (const [id, ticks] of sends) {
      expect(ticks.slice(1).map((t, i) => t - ticks[i]!), `car ${id} gaps`).toEqual(Array(ticks.length - 1).fill(2));
      expect(ticks[0]! - spawns.get(id)!, `car ${id} first send after spawn`).toBeLessThanOrEqual(1);
      const end = exits.get(id) ?? TICKS - 1;
      expect(end - ticks.at(-1)!, `car ${id} last send before it left`).toBeLessThanOrEqual(2);
    }
  });
  it('numbers each sender\'s messages consecutively', () => {
    const seqs = new Map<number, number[]>();
    for (const e of ofType(trace.events, 'msgSent')) seqs.set(e.sender, [...(seqs.get(e.sender) ?? []), e.messageSeq]);
    expect(seqs.size).toBeGreaterThan(10);
    for (const [id, list] of seqs) {
      expect(list.slice(1).map((s, i) => s - list[i]!), `car ${id} seq steps`).toEqual(Array(list.length - 1).fill(1));
    }
  });
  it('staggers sending by id modulo 2: each car keeps one tick parity and the two id classes differ', () => {
    const parityOf = (id: number) => new Set((sends.get(id) ?? []).map(t => t % 2));
    const classes = [0, 1].map(m =>
      new Set([...sends.keys()].filter(id => id % 2 === m).flatMap(id => [...parityOf(id)])));
    expect(classes[0]!.size, 'even-id cars share one parity').toBe(1);
    expect(classes[1]!.size, 'odd-id cars share one parity').toBe(1);
    expect([...classes[0]!][0]).not.toBe([...classes[1]!][0]);
  });
  it('unconnected cars never send and never appear as a receiver', () => {
    const mixed = run(config({ connectedPct: 50, densityPerMin: 12 }), 5, TICKS);
    const connected = connectedById(mixed.frames);
    expect([...connected.values()].some(c => !c) && [...connected.values()].some(c => c), 'mixed fleet').toBe(true);
    const sent = ofType(mixed.events, 'msgSent');
    expect(sent.length).toBeGreaterThan(50);
    expect(sent.filter(e => !connected.get(e.sender))).toEqual([]);
    const received = [...ofType(mixed.events, 'msgDelivered'), ...ofType(mixed.events, 'msgLost')];
    expect(received.length).toBeGreaterThan(50);
    expect(received.filter(e => !connected.get(e.receiver) || !connected.get(e.sender))).toEqual([]);
  });
  it('keeps counters in step with the event stream', () => {
    const final = counters(trace.world);
    expect(final.messagesSent).toBeGreaterThan(0);
    expect(final.messagesSent).toBe(ofType(trace.events, 'msgSent').length);
    expect(final.messagesDelivered).toBe(ofType(trace.events, 'msgDelivered').length);
    expect(final.messagesLost).toBe(ofType(trace.events, 'msgLost').length);
  });
});

describe('A5 latency rounds up to whole ticks', () => {
  for (const latencyMs of [0, 49, 50, 51, 100, 1000]) {
    it(`delivers ${latencyMs} ms latency exactly ${Math.ceil(latencyMs / 50)} ticks after sending`, () => {
      const result = run(config({ densityPerMin: 6, latencyMs }), 3, 400, false);
      const sentAt = new Map(ofType(result.events, 'msgSent').map(e => [`${e.sender}:${e.messageSeq}`, e.tick]));
      const delivered = ofType(result.events, 'msgDelivered');
      expect(delivered.length, 'deliveries').toBeGreaterThan(10);
      const wrong = delivered.filter(e => e.tick - (sentAt.get(`${e.sender}:${e.messageSeq}`) ?? NaN)
        !== Math.ceil(latencyMs / 50));
      expect(wrong).toEqual([]);
      const keys = delivered.map(e => `${e.sender}:${e.messageSeq}:${e.receiver}`);
      expect(new Set(keys).size, 'no duplicate deliveries').toBe(keys.length);
    });
  }
});
