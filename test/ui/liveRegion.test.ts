import { describe, expect, it } from 'vitest';
import { LiveThrottle } from '../../src/ui/liveRegion.js';

describe('live region throttle', () => {
  it('announces at most once per second and delivers the latest text afterwards', () => {
    const t = new LiveThrottle();
    expect(t.offer(0, 'a')).toBe('a');
    expect(t.offer(300, 'b')).toBeNull();
    expect(t.offer(999, 'c')).toBeNull();
    expect(t.offer(1000, 'c')).toBe('c');
    expect(t.offer(1500, 'd')).toBeNull();
  });
  it('does not repeat unchanged text', () => {
    const t = new LiveThrottle();
    t.offer(0, 'a');
    expect(t.offer(5000, 'a')).toBeNull();
  });
});
