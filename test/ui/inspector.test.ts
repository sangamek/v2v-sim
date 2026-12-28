import { describe, expect, it } from 'vitest';
import type { CarView } from '../../src/core/index.js';
import { inspectorPanel, inspectorRows } from '../../src/ui/inspector.js';

const car: CarView = {
  id: 12, position: { x: 0, y: 0 }, heading: 0, speed: 8, route: 'N-left', connected: true,
  braking: false, yieldingTo: null, msgAgeBySender: {},
};
const value = (rows: ReturnType<typeof inspectorRows>, label: string) => rows.find(r => r.label === label)?.value;

describe('inspector view-model', () => {
  it('formats id, route, speed and connected status', () => {
    const rows = inspectorRows({ car, carId: 12, seers: null });
    expect(value(rows, 'Car')).toBe('#12');
    expect(value(rows, 'Route')).toBe('North, left');
    expect(value(rows, 'Speed')).toBe('8.0 m/s (29 km/h)');
    expect(value(rows, 'Connected')).toBe('Yes (V2V radio)');
    expect(value(inspectorRows({ car: { ...car, connected: false }, carId: 12, seers: null }), 'Connected'))
      .toBe('No');
  });
  it('shows a dash for empty V2V fields and unknown sensor state', () => {
    const rows = inspectorRows({ car, carId: 12, seers: null });
    for (const label of ['Last message', 'Sensor sees a car', 'Yielding to']) expect(value(rows, label)).toBe('—');
  });
  it('shows the freshest message, yield target and sensor state when present', () => {
    const full = { ...car, yieldingTo: 3, msgAgeBySender: { 4: 0.9, 5: 0.3 } };
    const rows = inspectorRows({ car: full, carId: 12, seers: new Set([12]) });
    expect(value(rows, 'Last message')).toBe('from #5, 0.3 s ago');
    expect(value(rows, 'Yielding to')).toBe('#3');
    expect(value(rows, 'Sensor sees a car')).toBe('Yes');
    expect(value(inspectorRows({ car: full, carId: 12, seers: new Set() }), 'Sensor sees a car')).toBe('No');
  });
  it('says so when the selected car has left', () => {
    expect(inspectorRows({ car: undefined, carId: 9, seers: null })).toEqual([
      { label: 'Car', value: '#9 has left the intersection' }]);
  });
});

describe('inspector panel visibility', () => {
  it('has no rows and is hidden when nothing is selected', () => {
    expect(inspectorPanel(null)).toEqual({ visible: false, rows: [] });
    const open = inspectorPanel({ car, carId: 12, seers: null });
    expect(open.visible).toBe(true);
    expect(open.rows.length).toBeGreaterThan(0);
  });
});
