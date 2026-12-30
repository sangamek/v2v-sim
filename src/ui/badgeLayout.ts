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

export interface Box { x: number; y: number; w: number; h: number }
export const boxesIntersect = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const GAP = 2;
/** The "Radio range ... covers the whole view" label: inside the inset frame, 6 px in from its top-left corner. */
export function rangeLabelBox(cx: number, cy: number, scale: number, textWidth: number, half = 60): Box {
  return { x: cx - half * scale + 12, y: cy - half * scale + 12, w: textWidth + 10, h: 20 };
}
/**
 * Where to draw a badge wanted at (x, y): inside the canvas and, when `avoid` is given, clear of that box
 * (tries the wanted spot, then just below, just above, then beside the box).
 */
export function placeBadge(x: number, y: number, w: number, h: number, width: number, height: number, avoid?: Box): Box {
  const at = (px: number, py: number): Box => ({ ...clampBadge(px, py, w, h, width, height), w, h });
  const first = at(x, y);
  if (!avoid || !boxesIntersect(first, avoid)) return first;
  const options = [
    at(x, avoid.y + avoid.h + GAP), at(x, avoid.y - h - GAP),
    at(avoid.x + avoid.w + GAP, y), at(avoid.x - w - GAP, y),
  ];
  return options.find(o => !boxesIntersect(o, avoid)) ?? options[0]!;
}
