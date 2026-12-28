import { THEME } from './theme.js';
import { WORLD_EXTENT, toScreen, type Viewport } from './viewport.js';

/** Layout mirrors the core's fixed geometry (lane 3.5 m, box half-width 3.5 m, buildings in the corners). */
const LANE = 3.5, BOX = 3.5, ROOF_INSET = 5.5;
type Ctx = CanvasRenderingContext2D;
type Arm = { dx: number; dy: number };
const ARMS: readonly Arm[] = [{ dx: 0, dy: 1 }, { dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: -1, dy: 0 }];

function rect(ctx: Ctx, v: Viewport, x0: number, y0: number, x1: number, y1: number): void {
  const a = toScreen(v, Math.min(x0, x1), Math.max(y0, y1)), b = toScreen(v, Math.max(x0, x1), Math.min(y0, y1));
  ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
}
/** Point in arm coordinates: `along` metres out from the centre, `across` metres to the arm's left. */
function arm(a: Arm, along: number, across: number): [number, number] {
  return [a.dx * along - a.dy * across, a.dy * along + a.dx * across];
}
function armRect(ctx: Ctx, v: Viewport, a: Arm, a0: number, a1: number, c0: number, c1: number): void {
  const [x0, y0] = arm(a, a0, c0), [x1, y1] = arm(a, a1, c1);
  rect(ctx, v, x0, y0, x1, y1);
}
function line(ctx: Ctx, v: Viewport, a: Arm, a0: number, a1: number, across: number): void {
  const p = toScreen(v, ...arm(a, a0, across)), q = toScreen(v, ...arm(a, a1, across));
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
}

/** Draws the static intersection: ground, roofs, asphalt, markings, stop lines and crosswalks. */
export function drawScene(ctx: Ctx, v: Viewport, width: number, height: number): void {
  ctx.fillStyle = THEME.ground; ctx.fillRect(0, 0, width, height);
  drawRoofs(ctx, v);
  ctx.fillStyle = THEME.asphalt;
  rect(ctx, v, -LANE, -WORLD_EXTENT, LANE, WORLD_EXTENT); rect(ctx, v, -WORLD_EXTENT, -LANE, WORLD_EXTENT, LANE);
  ctx.fillStyle = THEME.asphaltBox; rect(ctx, v, -BOX, -BOX, BOX, BOX);
  ctx.lineWidth = Math.max(1, v.scale * 0.18);
  for (const a of ARMS) {
    ctx.strokeStyle = THEME.lane; ctx.setLineDash([v.scale * 2, v.scale * 2]);
    line(ctx, v, a, BOX + 8, WORLD_EXTENT, 0);
    ctx.setLineDash([]); ctx.lineWidth = Math.max(1, v.scale * 0.12);
    line(ctx, v, a, BOX + 8, WORLD_EXTENT, LANE); line(ctx, v, a, BOX + 8, WORLD_EXTENT, -LANE);
    ctx.lineWidth = Math.max(1, v.scale * 0.18); line(ctx, v, a, BOX, BOX + 8, 0);
    ctx.fillStyle = THEME.stop; armRect(ctx, v, a, BOX + 0.9, BOX + 1.3, -LANE, 0);
    drawCrosswalk(ctx, v, a);
  }
}
function drawRoofs(ctx: Ctx, v: Viewport): void {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x0 = sx * ROOF_INSET, x1 = sx * WORLD_EXTENT, y0 = sy * ROOF_INSET, y1 = sy * WORLD_EXTENT;
    ctx.fillStyle = THEME.roof; rect(ctx, v, x0, y0, x1, y1);
    ctx.strokeStyle = THEME.roofEdge; ctx.lineWidth = 1;
    const a = toScreen(v, Math.min(x0, x1), Math.max(y0, y1)), b = toScreen(v, Math.max(x0, x1), Math.min(y0, y1));
    ctx.strokeRect(a.x + 0.5, a.y + 0.5, b.x - a.x - 1, b.y - a.y - 1);
    ctx.fillStyle = THEME.roofEdge; // a small rooftop unit so roofs read as roofs, not empty blocks
    rect(ctx, v, sx * 14, sy * 14, sx * 20, sy * 18);
  }
}
function drawCrosswalk(ctx: Ctx, v: Viewport, a: Arm): void {
  ctx.fillStyle = THEME.crosswalk;
  for (let c = -LANE + 0.3; c < LANE - 0.3; c += 1) armRect(ctx, v, a, BOX + 1.8, BOX + 3.6, c, c + 0.5);
}
