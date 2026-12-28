import { describe, expect, it } from 'vitest';
import { SPEEDS, TimeController } from '../../src/ui/timeControl.js';

const FRAME = 1 / 60;
const run = (t: TimeController, seconds: number): number => {
  let ticks = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) ticks += t.advance(FRAME);
  return ticks;
};

describe('time controller', () => {
  it.each(SPEEDS)('runs exactly speed x 20 ticks per real second at %sx', speed => {
    const t = new TimeController(); t.setSpeed(speed);
    expect(run(t, 10)).toBe(speed * 20 * 10);
  });
  it('runs no ticks while paused and resumes without a burst', () => {
    const t = new TimeController(); t.setPaused(true);
    expect(run(t, 2)).toBe(0);
    t.setPaused(false);
    expect(t.advance(FRAME)).toBeLessThanOrEqual(1);
  });
  it('frame step runs exactly one tick while paused and none while playing', () => {
    const t = new TimeController();
    expect(t.stepOnce()).toBe(0);
    t.setPaused(true);
    expect(t.stepOnce()).toBe(1);
  });
  it('caps steps per frame and discards the backlog instead of spiralling', () => {
    const t = new TimeController(10); t.setSpeed(4);
    expect(t.advance(0.25)).toBe(10); // wanted 20
    expect(t.advance(FRAME)).toBeLessThanOrEqual(2); // backlog was dropped, not paid back
  });
  it('clamps a very long frame (hidden tab) to a quarter second', () => {
    const t = new TimeController(1000);
    expect(t.advance(60)).toBe(5);
  });
});
