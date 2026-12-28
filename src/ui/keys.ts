import { SPEEDS, type Speed } from './timeControl.js';

export type KeyAction =
  | { type: 'togglePause' } | { type: 'setSpeed'; speed: Speed } | { type: 'step' } | { type: 'reset' };
export interface FocusInfo { tag: string; inputType?: string; editable?: boolean }
export interface KeyInfo { key: string; ctrl?: boolean; meta?: boolean; alt?: boolean }

const TYPING_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);
export const isTypingTarget = (f: FocusInfo): boolean => TYPING_TAGS.has(f.tag.toUpperCase()) || !!f.editable;

/** Maps a key press to a view action, or null when the key must be left alone. */
export function keyAction(k: KeyInfo, paused: boolean, focus: FocusInfo): KeyAction | null {
  if (k.ctrl || k.meta || k.alt) return null;
  if (isTypingTarget(focus)) return null;
  // A focused button already handles Space/Enter natively; do not double-trigger.
  if (k.key === ' ') return focus.tag.toUpperCase() === 'BUTTON' ? null : { type: 'togglePause' };
  if (k.key === 'ArrowRight') return paused ? { type: 'step' } : null;
  if (k.key === 'r' || k.key === 'R') return { type: 'reset' };
  const index = '12345'.indexOf(k.key);
  if (k.key.length === 1 && index >= 0) return { type: 'setSpeed', speed: SPEEDS[index]! };
  return null;
}
