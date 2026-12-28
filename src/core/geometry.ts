import type { Approach } from './types.js';

export const WORLD_SIZE = 120;
export const LANE_WIDTH = 3.5;
export const BOX_HALF = 3.5;
export const TILE_SIZE = 1.75;
export const TILE_COUNT = 4;
export interface Point { x: number; y: number }
export const BUILDINGS = [
  { minX: -60, maxX: -5.5, minY: 5.5, maxY: 60 }, { minX: 5.5, maxX: 60, minY: 5.5, maxY: 60 },
  { minX: -60, maxX: -5.5, minY: -60, maxY: -5.5 }, { minX: 5.5, maxX: 60, minY: -60, maxY: -5.5 },
] as const;
export const laneCoordinate = (a: Approach, inbound: boolean): number => {
  const sign = inbound ? 1 : -1;
  if (a === 'N') return -sign * 1.75;
  if (a === 'S') return sign * 1.75;
  if (a === 'E') return sign * 1.75;
  return -sign * 1.75;
};
export function edgePoint(a: Approach, s: number, inbound: boolean): Point {
  const offset = laneCoordinate(a, inbound);
  if (a === 'N') return { x: offset, y: inbound ? 60 - s : 60 };
  if (a === 'S') return { x: offset, y: inbound ? -60 + s : -60 };
  if (a === 'E') return { x: inbound ? 60 - s : 60, y: offset };
  return { x: inbound ? -60 + s : -60, y: offset };
}
export function tileAt(p: Point): number | null {
  if (p.x < -BOX_HALF || p.x > BOX_HALF || p.y < -BOX_HALF || p.y > BOX_HALF) return null;
  const col = Math.min(3, Math.floor((p.x + BOX_HALF) / TILE_SIZE));
  const row = Math.min(3, Math.floor((p.y + BOX_HALF) / TILE_SIZE));
  return row * 4 + col;
}
