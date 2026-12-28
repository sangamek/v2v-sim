import { describe, expect, it } from 'vitest';
import type { CarView } from '../../src/core/index.js';
import { fitViewport, pickCar, toScreen, toWorld } from '../../src/ui/viewport.js';

const at = (id: number, x: number, y: number): CarView => ({
  id, position: { x, y }, heading: 0, speed: 0, route: 'N-straight', connected: false, braking: false,
  yieldingTo: null, msgAgeBySender: {},
});

describe('viewport', () => {
  it('maps world (y-up) to screen (y-down) and back, with north at the top', () => {
    const v = fitViewport(600, 600);
    const top = toScreen(v, 0, 50);
    expect(top.y).toBeLessThan(v.cy);
    const p = toWorld(v, ...(Object.values(toScreen(v, 12.5, -7)) as [number, number]));
    expect(p.x).toBeCloseTo(12.5); expect(p.y).toBeCloseTo(-7);
  });
  it('fits the 120 m world inside the smaller canvas dimension', () => {
    const v = fitViewport(900, 400, 8);
    expect(toScreen(v, 0, 60).y).toBeGreaterThanOrEqual(8 - 1e-9);
  });
  it('picks the nearest car within the radius, else nothing', () => {
    const views = [at(1, 0, 0), at(2, 2, 0), at(3, 30, 30)];
    expect(pickCar(views, 1.6, 0.2)).toBe(2);
    expect(pickCar(views, 20, 0)).toBeNull();
  });
});
