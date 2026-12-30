import { BOX_HALF, TILE_SIZE, edgePoint, type Point } from './geometry.js';
import type { Approach, RouteKind } from './types.js';

export interface Route {
  id: string; approach: Approach; kind: RouteKind; points: Point[]; length: number;
  speedCap: number; tiles: number[]; spans: Record<number, [number, number]>;
  radius: number | null; center: Point | null;
  /** Dense index 0..11 (approach * 3 + kind), for table lookups. */
  index: number;
  entryEndS: number; outboundStartS: number; arcStartAngle: number | null; arcSweep: number;
}
export interface RoutePose { position: Point; heading: number }
const direction: Record<Approach, Point> = {
  N: { x: 0, y: -1 }, E: { x: -1, y: 0 },
  S: { x: 0, y: 1 }, W: { x: 1, y: 0 },
};
const exits: Record<Approach, Record<RouteKind, Approach>> = {
  N: { straight: 'S', left: 'E', right: 'W' }, E: { straight: 'W', left: 'S', right: 'N' },
  S: { straight: 'N', left: 'W', right: 'E' }, W: { straight: 'E', left: 'N', right: 'S' },
};
export const exitApproach = (approach: Approach, kind: RouteKind): Approach => exits[approach][kind];
const APPROACH_INDEX: Record<Approach, number> = { N: 0, E: 1, S: 2, W: 3 };
const KIND_INDEX: Record<RouteKind, number> = { straight: 0, left: 1, right: 2 };
/** A route is an immutable function of (approach, kind): a lazily filled table of deep-frozen values. */
const routeTable: (Route | undefined)[] = new Array(12);
export function makeRoute(approach: Approach, kind: RouteKind): Route {
  const index = APPROACH_INDEX[approach] * 3 + KIND_INDEX[kind];
  return routeTable[index] ?? (routeTable[index] = freezeRoute(buildRoute(approach, kind, index)));
}
function freezeRoute(route: Route): Route {
  for (const point of route.points) Object.freeze(point);
  if (route.center) Object.freeze(route.center);
  for (const span of Object.values(route.spans)) Object.freeze(span);
  Object.freeze(route.points); Object.freeze(route.tiles); Object.freeze(route.spans);
  return Object.freeze(route);
}
function buildRoute(approach: Approach, kind: RouteKind, index: number): Route {
  const start = edgePoint(approach, 0, true), end = edgePoint(exitApproach(approach, kind), 0, false);
  const entryEndS = 60 - BOX_HALF;
  const radius = kind === 'straight' ? null : kind === 'right' ? 1.75 : 5.25;
  let center: Point | null = null, arcStartAngle: number | null = null, arcSweep = 0;
  let a0 = start, b = end;
  if (radius !== null) {
    const d = direction[approach], exitDir = direction[exitApproach(approach, kind)];
    const travelOut = { x: -exitDir.x, y: -exitDir.y }, side = kind === 'left' ? 1 : -1;
    a0 = d.x ? { x: -Math.sign(d.x) * BOX_HALF, y: start.y } : { x: start.x, y: -Math.sign(d.y) * BOX_HALF };
    const leftD = { x: -d.y, y: d.x }, leftExit = { x: -travelOut.y, y: travelOut.x };
    center = { x: a0.x + side * leftD.x * radius, y: a0.y + side * leftD.y * radius };
    b = { x: center.x - side * leftExit.x * radius, y: center.y - side * leftExit.y * radius };
    arcStartAngle = Math.atan2(a0.y - center.y, a0.x - center.x);
    arcSweep = kind === 'left' ? Math.PI / 2 : -Math.PI / 2;
  }
  const arcLength = radius === null ? 0 : radius * Math.abs(arcSweep);
  const outboundStartS = kind === 'straight' ? 60 + BOX_HALF : entryEndS + arcLength;
  const length = radius === null ? distance(start, end) : distance(start, a0) + arcLength + distance(b, end);
  const partial: Route = {
    id: `${approach}-${kind}`, approach, kind, points: radius === null ? [start, end] : [start, a0, b, end],
    length, speedCap: kind === 'right' ? 4 : kind === 'left' ? 6 : 11,
    tiles: [], spans: {}, index, radius, center, entryEndS, outboundStartS, arcStartAngle, arcSweep,
  };
  const crossed = crossedTiles(partial);
  partial.tiles = crossed.tiles;
  partial.spans = crossed.spans;
  return partial;
}
export const allRoutes = (): Route[] => (['N', 'E', 'S', 'W'] as const)
  .flatMap(a => (['straight', 'left', 'right'] as const).map(k => makeRoute(a, k)));
export function routePose(route: Route, s: number): RoutePose {
  const at = Math.max(0, Math.min(route.length, s));
  if (route.radius === null) return linePose(route.points[0]!, route.points[1]!, at);
  if (at < route.entryEndS) return linePose(route.points[0]!, route.points[1]!, at);
  if (at <= route.outboundStartS) {
    const progress = (at - route.entryEndS) / route.radius;
    const angle = route.arcStartAngle! + Math.sign(route.arcSweep) * progress;
    const position = {
      x: route.center!.x + route.radius * Math.cos(angle),
      y: route.center!.y + route.radius * Math.sin(angle),
    };
    return { position, heading: normalizeHeading(angle + Math.sign(route.arcSweep) * Math.PI / 2) };
  }
  return linePose(route.points[2]!, route.points[3]!, at - route.outboundStartS);
}
/** Length and heading of a straight segment, memoised by its start point (segments are immutable). */
const segmentInfo = new WeakMap<Point, { b: Point; length: number; heading: number }>();
function linePose(a: Point, b: Point, distanceAlong: number): RoutePose {
  let info = segmentInfo.get(a);
  if (!info || info.b !== b) {
    info = { b, length: distance(a, b), heading: normalizeHeading(Math.atan2(b.y - a.y, b.x - a.x)) };
    segmentInfo.set(a, info);
  }
  const length = info.length, f = length ? Math.max(0, Math.min(1, distanceAlong / length)) : 0;
  return { position: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, heading: info.heading };
}
function normalizeHeading(heading: number): number {
  while (heading <= -Math.PI) heading += 2 * Math.PI;
  while (heading > Math.PI) heading -= 2 * Math.PI;
  return heading;
}
/** Ordered tiles, plus for each tile the route positions `s` (centre) where the footprint first and last touches it. */
function crossedTiles(route: Route): { tiles: number[]; spans: Record<number, [number, number]> } {
  const firstSeen = new Map<number, number>(), lastSeen = new Map<number, number>();
  const step = 0.01;
  const visit = (s: number): void => {
    const pose = routePose(route, s);
    for (let tile = 0; tile < 16; tile++) {
      if (!footprintHitsTile(pose, tile)) continue;
      if (!firstSeen.has(tile)) firstSeen.set(tile, s);
      lastSeen.set(tile, s);
    }
  };
  for (let s = 0; s <= route.length; s += step) visit(s);
  visit(route.length);
  const tiles = [...firstSeen.keys()].sort((a, b) => firstSeen.get(a)! - firstSeen.get(b)! || a - b);
  const spans: Record<number, [number, number]> = {};
  for (const tile of tiles) spans[tile] = [firstSeen.get(tile)!, lastSeen.get(tile)!];
  return { tiles, spans };
}
function footprintHitsTile(pose: RoutePose, tile: number): boolean {
  const x = -BOX_HALF + (tile % 4 + 0.5) * TILE_SIZE;
  const y = -BOX_HALF + (Math.floor(tile / 4) + 0.5) * TILE_SIZE;
  const u = { x: Math.cos(pose.heading), y: Math.sin(pose.heading) };
  const v = { x: -u.y, y: u.x };
  const tileHalf = TILE_SIZE / 2;
  for (const axis of [u, v, { x: 1, y: 0 }, { x: 0, y: 1 }]) {
    const carRadius = 2.25 * Math.abs(u.x * axis.x + u.y * axis.y)
      + 0.9 * Math.abs(v.x * axis.x + v.y * axis.y);
    const tileRadius = tileHalf * (Math.abs(axis.x) + Math.abs(axis.y));
    const centerDistance = Math.abs((x - pose.position.x) * axis.x + (y - pose.position.y) * axis.y);
    // Strict SAT: rectangles that only touch at an edge do not occupy the tile.
    if (centerDistance >= carRadius + tileRadius) return false;
  }
  return true;
}
function distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.y - b.y); }
