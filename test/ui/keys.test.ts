import { describe, expect, it } from 'vitest';
import { keyAction } from '../../src/ui/keys.js';
import { SPEEDS } from '../../src/ui/timeControl.js';

const body = { tag: 'BODY' };
describe('keyboard map', () => {
  it('maps 1-5 to 0.25, 0.5, 1, 2 and 4x', () => {
    const speeds = '12345'.split('').map(key => keyAction({ key }, false, body));
    expect(speeds).toEqual(SPEEDS.map(speed => ({ type: 'setSpeed', speed })));
    expect(SPEEDS).toEqual([0.25, 0.5, 1, 2, 4]);
  });
  it('Space toggles pause and R resets (either case)', () => {
    expect(keyAction({ key: ' ' }, false, body)).toEqual({ type: 'togglePause' });
    expect(keyAction({ key: 'r' }, false, body)).toEqual({ type: 'reset' });
    expect(keyAction({ key: 'R' }, true, body)).toEqual({ type: 'reset' });
  });
  it('right arrow steps only while paused', () => {
    expect(keyAction({ key: 'ArrowRight' }, true, body)).toEqual({ type: 'step' });
    expect(keyAction({ key: 'ArrowRight' }, false, body)).toBeNull();
  });
  it('does nothing while focus is in a slider, input, select or editable field', () => {
    for (const focus of [{ tag: 'INPUT', inputType: 'range' }, { tag: 'select' }, { tag: 'TEXTAREA' },
      { tag: 'DIV', editable: true }]) {
      for (const key of [' ', '1', 'r', 'ArrowRight']) expect(keyAction({ key }, true, focus)).toBeNull();
    }
  });
  it('leaves Space to a focused button and ignores modifier combos', () => {
    expect(keyAction({ key: ' ' }, false, { tag: 'BUTTON' })).toBeNull();
    expect(keyAction({ key: 'r', ctrl: true }, false, body)).toBeNull();
    expect(keyAction({ key: '1', meta: true }, false, body)).toBeNull();
  });
  it('ignores unmapped keys', () => {
    for (const key of ['6', '0', 'x', '12', 'Enter']) expect(keyAction({ key }, false, body)).toBeNull();
  });
});
