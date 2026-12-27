import { describe, expect, it } from 'vitest';
import { counters } from '../../src/core/index.js';
import { ages, config, connectedById, ofType, run, type Entry } from './helpers.js';

// A6 loss, A7 range and A8 staleness (design section 7).
const lossKey = (e: { sender: number; messageSeq: number; receiver: number }) =>
  `${e.sender}:${e.messageSeq}:${e.receiver}`;

/** Four connected cars in one lane, one after another: no crossing paths, so loss cannot change the traffic. */
const convoy: Entry[] = [0, 130, 260, 390].map(tick =>
  ({ tick, approach: 'N', route: 'straight', connected: true, speed: 11 }));
const convoyRun = (lossPct: number) =>
  run(config({ densityPerMin: 2, lossPct, spawnSchedule: convoy }), 9, 700, false);

describe('A6 loss', () => {
  it('at 0% loss no message is lost for any reason and messages are delivered', () => {
    const result = run(config({ densityPerMin: 12, lossPct: 0 }), 6, 800, false);
    expect(ofType(result.events, 'msgDelivered').length).toBeGreaterThan(50);
    expect(ofType(result.events, 'msgLost')).toEqual([]);
  });
  it('at 100% loss every message is lost with reason loss and none is delivered', () => {
    const result = run(config({ densityPerMin: 12, lossPct: 100 }), 6, 800, false);
    const lost = ofType(result.events, 'msgLost');
    expect(lost.length).toBeGreaterThan(50);
    expect(lost.every(e => e.reason === 'loss')).toBe(true);
    expect(ofType(result.events, 'msgDelivered')).toEqual([]);
    expect(counters(result.world).messagesLost).toBe(lost.length);
    expect(counters(result.world).messagesDelivered).toBe(0);
  });
  it('couples losses monotonically: every (sender, receiver, seq) lost at 20% is also lost at 40%', () => {
    const low = convoyRun(20), high = convoyRun(40);
    const sentKeys = (r: typeof low) => ofType(r.events, 'msgSent').map(e => `${e.sender}:${e.messageSeq}`);
    expect(sentKeys(low).length, 'convoy sends').toBeGreaterThan(100);
    expect(sentKeys(high), 'loss must not change the traffic in a conflict-free setup').toEqual(sentKeys(low));
    const lostLow = new Set(ofType(low.events, 'msgLost').filter(e => e.reason === 'loss').map(lossKey));
    const lostHigh = new Set(ofType(high.events, 'msgLost').filter(e => e.reason === 'loss').map(lossKey));
    expect(lostLow.size, 'losses at 20%').toBeGreaterThan(0);
    expect(lostHigh.size, 'losses at 40%').toBeGreaterThan(lostLow.size);
    expect([...lostLow].filter(key => !lostHigh.has(key))).toEqual([]);
  });
  it('loses about lossPct of the deliveries (20% and 40%)', () => {
    for (const [lossPct, low, high] of [[20, 0.12, 0.28], [40, 0.3, 0.5]] as const) {
      const r = convoyRun(lossPct);
      const lost = ofType(r.events, 'msgLost').length, delivered = ofType(r.events, 'msgDelivered').length;
      expect(lost + delivered, `outcomes at ${lossPct}%`).toBeGreaterThan(200);
      expect(lost / (lost + delivered), `loss fraction at ${lossPct}%`).toBeGreaterThanOrEqual(low);
      expect(lost / (lost + delivered), `loss fraction at ${lossPct}%`).toBeLessThanOrEqual(high);
    }
  });
});

describe('A7 range', () => {
  // radioRange is fixed at 150 m. The world is 120 m across and cars drive on the two crossing roads, so the
  // largest possible separation is two cars at opposite ends of one road: about 120 m. Hence the range branch
  // can never fire in v1 and a msgLost event with reason range is always a bug.
  const dense = run(config({ densityPerMin: 20, lossPct: 30, latencyMs: 100 }), 8, 1200);
  it('never separates two cars by more than 150 m', () => {
    let widest = 0;
    for (const frame of dense.frames) for (const a of frame) for (const b of frame) {
      widest = Math.max(widest, Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y));
    }
    expect(widest, 'cars were on the road at the same time').toBeGreaterThan(50);
    expect(widest).toBeLessThan(150);
  });
  it('never loses a message for reason range at the default radioRange', () => {
    expect(ofType(dense.events, 'msgSent').length, 'messages were sent').toBeGreaterThan(100);
    expect(ofType(dense.events, 'msgLost').length, 'some losses, so the reasons are exercised').toBeGreaterThan(10);
    expect(ofType(dense.events, 'msgLost').filter(e => e.reason === 'range')).toEqual([]);
  });
});

describe('A8 staleness', () => {
  const traffic = (extra: Parameters<typeof config>[0]) => run(config({ densityPerMin: 12, ...extra }), 12, 1200);
  it('at 0% loss and 0 ms latency no age exceeds 0.1 s', () => {
    const a = ages(traffic({}).frames);
    expect(a.length, 'age samples').toBeGreaterThan(500);
    expect(Math.max(...a)).toBeLessThanOrEqual(0.1 + 1e-9);
  });
  it('at 0% loss and 100 ms latency ages stay at or below 0.2 s and reach at least 0.1 s', () => {
    const a = ages(traffic({ latencyMs: 100 }).frames);
    expect(a.length, 'age samples').toBeGreaterThan(500);
    expect(Math.max(...a)).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(Math.max(...a)).toBeGreaterThanOrEqual(0.1 - 1e-9);
  });
  it('at 60% loss some age goes above 0.5 s and none above 1.0 s', () => {
    const a = ages(traffic({ lossPct: 60 }).frames);
    expect(a.length, 'age samples').toBeGreaterThan(200);
    expect(Math.max(...a)).toBeGreaterThan(0.5);
    expect(Math.max(...a)).toBeLessThanOrEqual(1.0 + 1e-9);
  });
  it('at 90% loss messages survive up to 1.0 s (age above 0.9 s) and are never kept longer', () => {
    const a = ages(traffic({ lossPct: 90 }).frames);
    expect(a.length, 'age samples').toBeGreaterThan(50);
    expect(Math.max(...a)).toBeGreaterThan(0.9);
    expect(Math.max(...a)).toBeLessThanOrEqual(1.0 + 1e-9);
  });
  it('at 100% loss no car knows any sender', () => {
    const result = traffic({ lossPct: 100 });
    expect(ofType(result.events, 'msgLost').length, 'messages were sent and lost').toBeGreaterThan(50);
    expect(ages(result.frames)).toEqual([]);
  });
  it('only reports ages for other connected cars', () => {
    const mixed = run(config({ connectedPct: 50, densityPerMin: 12 }), 12, 800);
    const connected = connectedById(mixed.frames);
    let samples = 0;
    for (const frame of mixed.frames) for (const car of frame) for (const sender of Object.keys(car.msgAgeBySender)) {
      samples++;
      expect(connected.get(Number(sender)), `sender ${sender} is connected`).toBe(true);
      expect(car.connected, `receiver ${car.id} is connected`).toBe(true);
      expect(Number(sender)).not.toBe(car.id);
    }
    expect(samples).toBeGreaterThan(100);
  });
});
