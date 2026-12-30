import type { CarView, SimEvent } from '../core/index.js';
import { CAR_LENGTH_M, CAR_WIDTH_M, HALO_COLOR, LIGHTS, connectedMarkers, styleFor } from './carStyle.js';
import { tintFor } from './explainer.js';
import { THEME } from './theme.js';
import { toScreen, type Viewport } from './viewport.js';

type Ctx = CanvasRenderingContext2D;

/** Cars are drawn facing +x in local space; the canvas is y-down so the world heading is negated. */
export function drawCar(ctx: Ctx, v: Viewport, car: CarView, selected: boolean): void {
  const p = toScreen(v, car.position.x, car.position.y), s = v.scale;
  const { shape, paint } = styleFor(car.id), marks = connectedMarkers(car.connected);
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(-car.heading);
  if (marks.halo) { // thin halo just outside the footprint
    ctx.strokeStyle = HALO_COLOR; ctx.lineWidth = Math.max(1.5, 0.16 * s);
    roundRect(ctx, (-CAR_LENGTH_M / 2 - 0.25) * s, (-CAR_WIDTH_M / 2 - 0.25) * s,
      (CAR_LENGTH_M + 0.5) * s, (CAR_WIDTH_M + 0.5) * s, 0.7 * s); ctx.stroke();
  }
  ctx.fillStyle = paint.color; ctx.strokeStyle = '#05080c'; ctx.lineWidth = 1;
  poly(ctx, shape.body, s); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(5,8,12,0.55)'; // glass
  poly(ctx, shape.cabin, s); ctx.fill();
  ctx.fillStyle = THEME.headlight;
  for (const y of [-LIGHTS.y, LIGHTS.y]) dot(ctx, LIGHTS.headX * s, y * s, LIGHTS.headR * s);
  ctx.fillStyle = car.braking ? THEME.carBrake : '#5a1f1f';
  for (const y of [-LIGHTS.y, LIGHTS.y]) dot(ctx, LIGHTS.tailX * s, y * s, (car.braking ? LIGHTS.tailBrakeR : LIGHTS.tailR) * s);
  if (marks.antenna) drawAntenna(ctx, s);
  ctx.restore();
  ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillStyle = tintFor(car.id); ctx.fillText(`#${car.id}`, p.x + 2.4 * s, p.y + 1.2 * s);
  if (selected) {
    ctx.strokeStyle = THEME.warn; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.4 * s, 0, Math.PI * 2); ctx.stroke();
  }
}
function poly(ctx: Ctx, points: readonly (readonly [number, number])[], s: number): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, -y * s) : ctx.moveTo(x * s, -y * s)));
  ctx.closePath();
}
/** Antenna glyph: a roof ball with two radio arcs, so "connected" is not colour-only. */
function drawAntenna(ctx: Ctx, s: number): void {
  ctx.fillStyle = '#05080c'; dot(ctx, -1.2 * s, 0, 0.42 * s); // dark backing so it reads on any paint
  ctx.strokeStyle = HALO_COLOR; ctx.fillStyle = HALO_COLOR; ctx.lineWidth = Math.max(1, 0.12 * s);
  dot(ctx, -1.2 * s, 0, 0.3 * s);
  for (const r of [0.7, 1.1]) {
    ctx.beginPath(); ctx.arc(-1.2 * s, 0, r * s, -0.9, 0.9); ctx.stroke();
  }
}
function dot(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}
function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}

export interface MarkerOptions { reducedMotion: boolean; nowMs: number }
/** Collision and near-miss markers from recent events. Pulses become static rings under reduced motion. */
export function drawMarkers(
  ctx: Ctx, v: Viewport, views: readonly CarView[], recent: readonly SimEvent[], tick: number, o: MarkerOptions,
): void {
  const byId = new Map(views.map(c => [c.id, c]));
  for (const e of recent) {
    if (e.type !== 'collision' && e.type !== 'nearMiss') continue;
    const a = byId.get(e.carA), b = byId.get(e.carB);
    if (!a || !b) continue;
    const mid = toScreen(v, (a.position.x + b.position.x) / 2, (a.position.y + b.position.y) / 2);
    const age = tick - e.tick, hit = e.type === 'collision';
    ctx.strokeStyle = hit ? THEME.danger : THEME.warn; ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 2.5; ctx.setLineDash(hit ? [] : [5, 4]);
    const pulse = o.reducedMotion ? 0 : 0.5 + 0.5 * Math.sin(o.nowMs / 120);
    ctx.globalAlpha = Math.max(0.35, 1 - age / 60);
    ctx.beginPath(); ctx.arc(mid.x, mid.y, (3 + pulse) * v.scale, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    if (hit) cross(ctx, mid.x, mid.y, 1.4 * v.scale);
    ctx.globalAlpha = 1;
  }
}
function cross(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke();
}
