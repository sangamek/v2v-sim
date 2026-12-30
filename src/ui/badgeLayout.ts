export const BADGE_H = 17;
const MARGIN = 4;
/** Top-left of a badge of size w x h kept fully inside a canvas of width x height (a badge wider than it is left-aligned). */
export function clampBadge(x: number, y: number, w: number, h: number, width: number, height: number):
  { x: number; y: number } {
  return {
    x: Math.max(MARGIN, Math.min(x, width - w - MARGIN)),
    y: Math.max(MARGIN, Math.min(y, height - h - MARGIN)),
  };
}
