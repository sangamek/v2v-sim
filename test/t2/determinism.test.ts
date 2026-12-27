import { describe, expect, it } from 'vitest';
import { counters, createWorld, events, restore, snapshot, step, tick } from '../../src/core/index.js';
import { advance, config, ofType, run } from './helpers.js';

// A3: determinism with the V2V layer on (design sections 7 and 8).
const lossy = config({ connectedPct: 60, lossPct: 20, latencyMs: 100, densityPerMin: 12 });
const fingerprint = (seed: number) => {
  const r = run(lossy, seed, 1200, false);
  return { text: JSON.stringify({ events: r.events, counters: counters(r.world) }), counters: counters(r.world) };
};

describe('A3 determinism with V2V', () => {
  it('replays the full event history and counters byte for byte, and different seeds differ', () => {
    const a = fingerprint(77), b = fingerprint(77), c = fingerprint(78);
    expect(a.counters.messagesSent, 'messages were sent').toBeGreaterThan(100);
    expect(a.counters.messagesDelivered, 'messages were delivered').toBeGreaterThan(50);
    expect(a.counters.messagesLost, 'messages were lost').toBeGreaterThan(10);
    expect(a.text === b.text).toBe(true);
    expect(a.text === c.text).toBe(false);
  });
  it('restores a snapshot taken with messages in flight and reproduces the rest exactly', () => {
    const original = createWorld(lossy, 77);
    const before = advance(original, 300, false);
    // Search for a tick where a message sent on the previous tick has not been delivered yet (latency is 2 ticks).
    const inFlight = () => {
      const delivered = new Set(ofType(before.events, 'msgDelivered').map(e => `${e.sender}:${e.messageSeq}`));
      return ofType(before.events, 'msgSent').filter(e => e.tick >= tick(original) - 1)
        .filter(e => !delivered.has(`${e.sender}:${e.messageSeq}`));
    };
    for (let i = 0; i < 200 && inFlight().length === 0; i++) advance(original, 1, false, before);
    const pending = inFlight();
    expect(pending.length, 'a message is in flight at the snapshot').toBeGreaterThan(0);
    const snapTick = tick(original), saved = snapshot(original);
    const resumed = restore(structuredClone(saved));
    expect(JSON.stringify(snapshot(resumed))).toBe(JSON.stringify(saved));
    const a = advance(original, 400, false), b = advance(resumed, 400, false);
    expect(JSON.stringify(b.events)).toBe(JSON.stringify(a.events));
    expect(JSON.stringify(snapshot(resumed))).toBe(JSON.stringify(snapshot(original)));
    const key = (e: { sender: number; messageSeq: number }) => `${e.sender}:${e.messageSeq}`;
    const pendingKeys = new Set(pending.map(key));
    const lateDeliveries = ofType(a.events, 'msgDelivered').filter(e => pendingKeys.has(key(e)) && e.tick >= snapTick);
    expect(lateDeliveries.length, 'in-flight messages arrive after the restore').toBeGreaterThan(0);
    expect(ofType(b.events, 'msgDelivered').length).toBeGreaterThan(50);
  });
  it('keeps the event ring readable through the public selector after a restore', () => {
    const world = createWorld(lossy, 5);
    for (let i = 0; i < 100; i++) step(world);
    const resumed = restore(snapshot(world));
    expect(JSON.stringify(events(resumed, 0))).toBe(JSON.stringify(events(world, 0)));
    expect(events(resumed, 0).some(e => e.type === 'msgSent'), 'ring holds V2V events').toBe(true);
  });
});
