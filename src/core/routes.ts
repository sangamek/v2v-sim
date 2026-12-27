import { BOX_HALF, edgePoint, tileAt, type Point } from './geometry.js';
import type { Approach, RouteKind } from './types.js';

export interface Route { id: string; approach: Approach; kind: RouteKind; points: Point[]; length: number; speedCap: number; tiles: number[]; radius: number | null; center: Point | null; entryEndS: number; outboundStartS: number }
export interface RoutePose { position: Point; heading: number }
const direction: Record<Approach, Point> = { N: { x: 0, y: -1 }, E: { x: -1, y: 0 }, S: { x: 0, y: 1 }, W: { x: 1, y: 0 } };
const outbound: Record<Approach, Approach> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const turnExit: Record<Approach, Record<'left' | 'right', Approach>> = {
  N: { left: 'E', right: 'W' }, E: { left: 'S', right: 'N' },
  S: { left: 'W', right: 'E' }, W: { left: 'N', right: 'S' },
};

const routeCache = new Map<string, Route>();
export function makeRoute(approach: Approach, kind: RouteKind): Route {
  const key = `${approach}-${kind}`, cached = routeCache.get(key);
  if (cached) return cached;
  const route = buildRoute(approach, kind);
  routeCache.set(key, route);
  return route;
}
function buildRoute(approach: Approach, kind: RouteKind): Route {
  const exit = kind === 'straight' ? outbound[approach] : turnExit[approach][kind];
  const start = edgePoint(approach, 0, true), end = edgePoint(exit, 0, false);
  let points = [start, end], radius: number | null = null, center: Point | null = null, entryEndS = 0, outboundStartS = 60 + BOX_HALF;
  if (kind !== 'straight') ({ points, center, radius, entryEndS, outboundStartS } = turnPath(approach, kind, start, end));
  const lengths = points.slice(1).map((p, i) => distance(points[i]!, p));
  const length = lengths.reduce((a, b) => a + b, 0);
  if (kind === 'straight') entryEndS = 60 - BOX_HALF;
  return { id: `${approach}-${kind}`, approach, kind, points, length, speedCap: kind === 'right' ? 4 : kind === 'left' ? 6 : 11, tiles: crossedTiles(points, lengths), radius, center, entryEndS, outboundStartS };
}
export const allRoutes = (): Route[] => (['N', 'E', 'S', 'W'] as const).flatMap(a => (['straight', 'left', 'right'] as const).map(k => makeRoute(a, k)));
export function routePose(route: Route, s: number): RoutePose { return poseOn(route.points, Math.max(0, Math.min(route.length, s))); }

function turnPath(a: Approach, kind: 'left' | 'right', start: Point, end: Point): { points: Point[]; center: Point; radius: number; entryEndS: number; outboundStartS: number } {
  const d = direction[a], exitFromInbound = direction[turnExit[a][kind]], exit = { x: -exitFromInbound.x, y: -exitFromInbound.y }, radius = kind === 'right' ? 1.75 : 5.25;
  const side = kind === 'left' ? 1 : -1;
  const boundary = Math.abs(d.x) ? { x: -Math.sign(d.x) * BOX_HALF, y: start.y } : { x: start.x, y: -Math.sign(d.y) * BOX_HALF };
  const a0 = boundary;
  const leftD = { x: -d.y, y: d.x }, leftExit = { x: -exit.y, y: exit.x };
  const center = { x: a0.x + side * leftD.x * radius, y: a0.y + side * leftD.y * radius };
  const b = { x: center.x - side * leftExit.x * radius, y: center.y - side * leftExit.y * radius };
  const from = Math.atan2(a0.y - center.y, a0.x - center.x), to = Math.atan2(b.y - center.y, b.x - center.x);
  let sweep = normalize(to - from);
  if (Math.sign(sweep) !== side) sweep += side * 2 * Math.PI;
  if (Math.abs(sweep) > Math.PI) sweep -= side * 2 * Math.PI;
  const arc: Point[] = [];
  const count = Math.ceil(Math.abs(sweep) * radius / 0.1);
  for (let i = 0; i <= count; i++) { const angle = from + sweep * i / count; arc.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) }); }
  const points = [start, a0, ...arc.slice(1, -1), b, end];
  const entryEndS = distance(start, a0);
  const arcLength = arc.slice(1).reduce((sum, point, index) => sum + distance(arc[index]!, point), 0);
  const outboundStartS = entryEndS + arcLength;
  return { points, center, radius, entryEndS, outboundStartS };
}
function crossedTiles(points: Point[], lengths: number[]): number[] {
  const result: number[] = [];
  const length = lengths.reduce((sum, item) => sum + item, 0);
  for (let s = 0; s <= length; s += 0.001) { const tile = tileAt(poseOn(points, s).position); if (tile !== null && !result.includes(tile)) result.push(tile); }
  return result;
}
function poseOn(points: Point[], s: number): RoutePose {
  let left = s;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, length = distance(a, b);
    if (length <= 1e-12) { if (i === points.length - 1) return { position: b, heading: 0 }; continue; }
    if (left <= length || i === points.length - 1) { const f = Math.min(1, left / length); return { position: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, heading: Math.atan2(b.y - a.y, b.x - a.x) }; }
    left -= length;
  }
  return { position: points.at(-1)!, heading: 0 };
}
function distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.y - b.y); }
function normalize(angle: number): number { while (angle > Math.PI) angle -= 2 * Math.PI; while (angle < -Math.PI) angle += 2 * Math.PI; return angle; }
