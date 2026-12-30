import { BOX_HALF, TILE_SIZE } from '../core/geometry.js';
import type { DemoFrame } from './demoFrame.js';
import { THEME } from './theme.js';
import { toScreen, type Viewport } from './viewport.js';

type Ctx = CanvasRenderingContext2D;
const tileRect = (v: Viewport, tile: number): [number, number, number, number] => {
  const x = -BOX_HALF + (tile % 4) * TILE_SIZE, y = -BOX_HALF + Math.floor(tile / 4) * TILE_SIZE;
  const a = toScreen(v, x, y + TILE_SIZE);
  return [a.x, a.y, TILE_SIZE * v.scale, TILE_SIZE * v.scale];
};

/** Route tiles, conflict outlines, radio markers, hover rings and badges. Draws only; the frame is precomputed. */
export function drawDemo(ctx: Ctx, v: Viewport, f: DemoFrame): void {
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
  for (const b of f.badges) drawBadge(ctx, v, b.at, b.text);
}
function drawHover(ctx: Ctx, v: Viewport, h: NonNullable<DemoFrame['hover']>): void {
  const p = toScreen(v, h.at.x, h.at.y);
  ctx.strokeStyle = THEME.accent; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.arc(p.x, p.y, h.radioRangeM * v.scale, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]); ctx.fillStyle = 'rgba(255,209,102,0.16)'; ctx.strokeStyle = THEME.warn;
  ctx.beginPath(); ctx.moveTo(p.x, p.y);
  // Canvas y is down, so the world heading is negated.
  ctx.arc(p.x, p.y, h.sensorRangeM * v.scale, -h.heading - h.halfFov, -h.heading + h.halfFov);
  ctx.closePath(); ctx.fill(); ctx.stroke();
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
function drawBadge(ctx: Ctx, v: Viewport, at: { x: number; y: number }, text: string): void {
  const p = toScreen(v, at.x, at.y);
  ctx.font = '600 11px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 10;
  ctx.fillStyle = '#0b1016'; ctx.strokeStyle = THEME.warn; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y - 26, w, 17, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = THEME.warn; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, p.x, p.y - 17.5);
}
