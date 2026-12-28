import { describe, expect, it } from 'vitest';
import { canvasKeyAction, cycleCar } from '../../src/ui/carCycle.js';
import { keyAction } from '../../src/ui/keys.js';

describe('keyboard car selection', () => {
  it('maps ] [ and Escape, and nothing else', () => {
    expect(canvasKeyAction(']')).toBe('next');
    expect(canvasKeyAction('[')).toBe('prev');
    expect(canvasKeyAction('Escape')).toBe('close');
    for (const key of [' ', '1', '5', 'ArrowRight', 'r', 'R', 'Tab', 'n']) expect(canvasKeyAction(key)).toBeNull();
  });
  it('does not clash with the global shortcuts', () => {
    for (const key of [']', '[', 'Escape']) expect(keyAction({ key }, true, { tag: 'CANVAS' })).toBeNull();
  });
  it('cycles in id order and wraps in both directions', () => {
    const ids = [9, 3, 7];
    expect(cycleCar(ids, 3, 1)).toBe(7);
    expect(cycleCar(ids, 9, 1)).toBe(3);
    expect(cycleCar(ids, 3, -1)).toBe(9);
    expect(cycleCar(ids, 7, -1)).toBe(3);
  });
  it('starts at the first car going forward and the last going back when nothing valid is selected', () => {
    const ids = [9, 3, 7];
    expect(cycleCar(ids, null, 1)).toBe(3);
    expect(cycleCar(ids, null, -1)).toBe(9);
    expect(cycleCar(ids, 99, 1)).toBe(3); // selected car has left
  });
  it('returns null when there are no cars', () => {
    expect(cycleCar([], null, 1)).toBeNull();
    expect(cycleCar([], 4, -1)).toBeNull();
  });
});
