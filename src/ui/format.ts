import type { CountersView } from '../core/index.js';
import { TICKS_PER_SECOND } from './timeControl.js';

export const DASH = '—';
const SIDE: Record<string, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
export const formatSpeed = (mps: number): string => `${mps.toFixed(1)} m/s (${Math.round(mps * 3.6)} km/h)`;
export const formatSeconds = (s: number): string => `${s.toFixed(1)} s`;
export function formatRoute(route: string): string {
  const [from, kind] = route.split('-');
  return `${SIDE[from ?? ''] ?? from ?? DASH}, ${kind ?? DASH}`;
}
export const formatSimTime = (tick: number): string => {
  const total = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
export const formatSpeedLabel = (speed: number): string => `${speed}×`;
export function counterText(c: CountersView): string {
  const n = c.collisions.total;
  return `${n} collision${n === 1 ? '' : 's'}, ${c.nearMisses} near-miss${c.nearMisses === 1 ? '' : 'es'}`;
}
