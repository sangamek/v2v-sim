import type { CarView } from '../core/index.js';

export const WORLD_EXTENT = 60;
export interface Viewport { scale: number; cx: number; cy: number }
/** World is y-up, metres, centred on the intersection; the canvas is y-down pixels. */
export function fitViewport(width: number, height: number, margin = 8): Viewport {
  const scale = Math.max(1, (Math.min(width, height) - 2 * margin) / (2 * WORLD_EXTENT));
  return { scale, cx: width / 2, cy: height / 2 };
}
export const toScreen = (v: Viewport, x: number, y: number): { x: number; y: number } =>
  ({ x: v.cx + x * v.scale, y: v.cy - y * v.scale });
export const toWorld = (v: Viewport, px: number, py: number): { x: number; y: number } =>
  ({ x: (px - v.cx) / v.scale, y: (v.cy - py) / v.scale });

/** Nearest car within `radiusM` metres of the world point, else null. */
export function pickCar(views: readonly CarView[], x: number, y: number, radiusM = 3): number | null {
  let best: number | null = null, bestD = radiusM;
  for (const c of views) {
    const d = Math.hypot(c.position.x - x, c.position.y - y);
    if (d <= bestD) { best = c.id; bestD = d; }
  }
  return best;
}
