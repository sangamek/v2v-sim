import { BOX_HALF, TILE_SIZE } from '../core/geometry.js';
import type { DemoFrame } from './demoFrame.js';
import { THEME } from './theme.js';
import { BADGE_H, placeBadge, rangeLabelBox, type Box } from './badgeLayout.js';
import { VIEW_HALF_M } from './radioViz.js';
import { toScreen, type Viewport } from './viewport.js';

/**
 * The canvas calls this file makes, as a structural type: the real 2D context satisfies it, and a recording stub can
 * stand in for it in tests (so this file needs no DOM lib).
 */
export interface Ctx {
  fillStyle: string | object; strokeStyle: string | object; lineWidth: number; globalAlpha: number; font: string;
  textAlign: string; textBaseline: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void; closePath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  fill(): void; stroke(): void; setLineDash(d: number[]): void;
  measureText(t: string): { width: number }; fillText(t: string, x: number, y: number): void;
  roundRect(x: number, y: number, w: number, h: number, r: number): void;
}
export const CONE_FILL = 'rgba(255,209,102,0.16)';
const tileRect = (v: Viewport, tile: number): [number, number, number, number] => {
  const x = -BOX_HALF + (tile % 4) * TILE_SIZE, y = -BOX_HALF + Math.floor(tile / 4) * TILE_SIZE;
  const a = toScreen(v, x, y + TILE_SIZE);
  return [a.x, a.y, TILE_SIZE * v.scale, TILE_SIZE * v.scale];
};

/** Route tiles, conflict outlines, hover rings and radio markers: drawn before the cars. */
export function drawDemoUnder(ctx: Ctx, v: Viewport, f: DemoFrame): void {
  for (const t of f.explainer.tints) {
    ctx.fillStyle = t.color; ctx.globalAlpha = 0.28;
    for (const tile of t.tiles) ctx.fillRect(...tileRect(v, tile));
  }
  ctx.globalAlpha = 1;
  // Conflict tiles: a dashed outline plus a diagonal cross, so the cue is a shape and not a colour.
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
  for (const tile of f.explainer.conflictTiles) {
    const [x, y, w, h] = tileRect(v, tile);
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.beginPath(); ctx.moveTo(x + 2, y + 2); ctx.lineTo(x + w - 2, y + h - 2);
    ctx.moveTo(x + w - 2, y + 2); ctx.lineTo(x + 2, y + h - 2); ctx.stroke();
  }
  ctx.setLineDash([]);
  if (f.hover) drawHover(ctx, v, f.hover);
  drawRadio(ctx, v, f);
}
/** Yield badges: drawn after the cars so no car covers one, and clamped inside the canvas. */
export function drawDemoBadges(ctx: Ctx, v: Viewport, f: DemoFrame): void {
  let avoid: Box | undefined;
  if (f.hover?.coversView) { // the range label sits top-left; badges must not cover it
    ctx.font = RANGE_FONT;
    avoid = rangeLabelBox(v.cx, v.cy, v.scale, ctx.measureText(rangeCueText(f.hover.radioRangeM)).width, VIEW_HALF_M);
  }
  for (const b of f.badges) drawBadge(ctx, v, b.at, b.text, avoid);
}
const RANGE_FONT = '600 12px system-ui, sans-serif';
const rangeCueText = (rangeM: number): string => `Radio range ${rangeM} m covers the whole view`;
function drawHover(ctx: Ctx, v: Viewport, h: NonNullable<DemoFrame['hover']>): void {
  const p = toScreen(v, h.at.x, h.at.y);
  ctx.strokeStyle = THEME.accent; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.arc(p.x, p.y, h.radioRangeM * v.scale, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  if (h.coversView) drawRangeCue(ctx, v, h.radioRangeM); // before the cone sets its own styles, which it must keep
  ctx.fillStyle = CONE_FILL; ctx.strokeStyle = THEME.warn; ctx.lineWidth = 1.5;
  const o = toScreen(v, h.coneOrigin.x, h.coneOrigin.y); // the core senses from the front bumper
  ctx.beginPath(); ctx.moveTo(o.x, o.y);
  // Canvas y is down, so the world heading is negated.
  ctx.arc(o.x, o.y, h.sensorRangeM * v.scale, -h.heading - h.halfFov, -h.heading + h.halfFov);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}
/** The true-scale ring lies off-canvas, so an inset dashed frame and a label say what it means. */
function drawRangeCue(ctx: Ctx, v: Viewport, rangeM: number): void {
  const half = VIEW_HALF_M * v.scale, x = v.cx - half + 6, y = v.cy - half + 6, side = 2 * half - 12;
  ctx.strokeStyle = THEME.accent; ctx.lineWidth = 2; ctx.setLineDash([8, 5]); ctx.strokeRect(x, y, side, side);
  ctx.setLineDash([]); ctx.font = RANGE_FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const text = rangeCueText(rangeM), box = rangeLabelBox(v.cx, v.cy, v.scale, ctx.measureText(text).width, VIEW_HALF_M);
  ctx.fillStyle = '#0b1016'; ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.fillStyle = THEME.accent; ctx.fillText(text, box.x + 5, box.y + 4);
}
function drawRadio(ctx: Ctx, v: Viewport, f: DemoFrame): void {
  for (const p of f.pulses) {
    const a = toScreen(v, p.at.x, p.at.y);
    ctx.fillStyle = THEME.accent; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(a.x, a.y, p.isStatic ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
    if (p.isStatic) ctx.stroke();
  }
  for (const d of f.dots) {
    const a = toScreen(v, d.at.x, d.at.y);
    ctx.globalAlpha = d.alpha; ctx.fillStyle = THEME.carBrake; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(a.x, a.y, 3, 0, Math.PI * 2); ctx.fill();
    if (d.isStatic) ctx.stroke(); // a ring outline marks the static form without relying on fading
    ctx.globalAlpha = 1;
  }
}
function drawBadge(ctx: Ctx, v: Viewport, at: { x: number; y: number }, text: string, avoid?: Box): void {
  const p = toScreen(v, at.x, at.y);
  ctx.font = '600 11px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 10;
  const box = placeBadge(p.x - w / 2, p.y - 26, w, BADGE_H, v.cx * 2, v.cy * 2, avoid);
  ctx.fillStyle = '#0b1016'; ctx.strokeStyle = THEME.warn; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(box.x, box.y, w, BADGE_H, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = THEME.warn; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, box.x + w / 2, box.y + BADGE_H / 2 + 0.5);
}
