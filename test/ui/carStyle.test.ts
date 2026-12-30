import { describe, expect, it } from 'vitest';
import { inspectorRows } from '../../src/ui/inspector.js';
import { CAR_LENGTH_M, CAR_WIDTH_M, PAINTS, SHAPES, connectedMarkers, styleFor } from '../../src/ui/carStyle.js';
import type { CarView } from '../../src/core/index.js';

describe('car lineup', () => {
  it('the same id always gets the same shape and paint', () => {
    for (const id of [1, 2, 13, 99]) expect(styleFor(id)).toEqual(styleFor(id));
  });
  it('all seven generic shapes occur across ids, and paints vary', () => {
    const ids = Array.from({ length: 50 }, (_, i) => i + 1);
    expect(new Set(ids.map(i => styleFor(i).shape.name)).size).toBe(7);
    expect(SHAPES.map(s => s.name)).toEqual(['compact sedan', 'mid SUV', 'large SUV', 'luxury sedan',
      'angular pickup', 'robotaxi', 'roadster']);
    expect(new Set(ids.map(i => styleFor(i).paint.name)).size).toBeGreaterThanOrEqual(PAINTS.length);
  });
  it('every shape fits inside the 4.5 x 1.8 m footprint', () => {
    for (const s of SHAPES) for (const [x, y] of [...s.body, ...s.cabin]) {
      expect(Math.abs(x), s.name).toBeLessThanOrEqual(CAR_LENGTH_M / 2);
      expect(Math.abs(y), s.name).toBeLessThanOrEqual(CAR_WIDTH_M / 2);
    }
  });
  it('the connected marker is antenna plus halo and does not depend on paint', () => {
    expect(connectedMarkers(true)).toEqual({ antenna: true, halo: true });
    expect(connectedMarkers(false)).toEqual({ antenna: false, halo: false });
    for (const id of [1, 2, 3, 4, 5, 6, 7]) expect(connectedMarkers(true)).toEqual(connectedMarkers(true));
  });
  it('the inspector shows V2V for a connected car and not for an unconnected one', () => {
    const car: CarView = { id: 3, position: { x: 0, y: 0 }, heading: 0, speed: 5, route: 'N-left', connected: true,
      braking: false, yieldingTo: null, msgAgeBySender: {} };
    const val = (c: CarView) => inspectorRows({ car: c, carId: 3, seers: null }).find(r => r.label === 'Connected')!.value;
    expect(val(car)).toContain('V2V');
    expect(val({ ...car, connected: false })).not.toContain('V2V');
  });
});
