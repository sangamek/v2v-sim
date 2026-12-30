import { makeRoute } from '../core/routes.js';
import type { CarView, World } from '../core/index.js';

/** Per-car tint colours, cycled by id. Decorative: each tinted car also carries its "#id" label and badge. */
export const TINTS = ['#4aa3ff', '#ffb454', '#7ee787', '#d2a8ff', '#ff7b72', '#56d4dd'] as const;
export const tintFor = (carId: number): string => TINTS[carId % TINTS.length]!;

export interface TileTint { carId: number; tiles: number[]; color: string }
export interface Explainer { tints: TileTint[]; conflictTiles: number[] }

/** Predicted route tiles the car has not finished crossing yet (the core's own route spans, read-only). */
export function remainingTiles(approach: World['cars'][number]['approach'], route: World['cars'][number]['route'],
  s: number): number[] {
  const r = makeRoute(approach, route);
  return r.tiles.filter(tile => r.spans[tile]![1] >= s);
}

/**
 * Tints and conflict outlines from the core's existing state only: car positions on their routes and
 * `v2v.conflicts` (who each car has a predicted conflict with). A tile is "in conflict" when two cars that
 * the core lists as conflicting both still have it ahead of them. Reads the world, never writes to it.
 */
export function explain(world: World): Explainer {
  const ahead = new Map(world.cars.map(car => [car.id, remainingTiles(car.approach, car.route, car.s)]));
  const conflict = new Set<number>();
  for (const [key, others] of Object.entries(world.v2v.conflicts)) {
    const mine = ahead.get(Number(key));
    if (!mine) continue;
    for (const other of others) {
      const theirs = new Set(ahead.get(other) ?? []);
      for (const tile of mine) if (theirs.has(tile)) conflict.add(tile);
    }
  }
  const tints = world.cars.filter(car => ahead.get(car.id)!.length)
    .map(car => ({ carId: car.id, tiles: ahead.get(car.id)!, color: tintFor(car.id) }));
  return { tints, conflictTiles: [...conflict].sort((a, b) => a - b) };
}

/** "Yielding to #12", or null when the car is not yielding. */
export const yieldBadge = (car: Pick<CarView, 'yieldingTo'>): string | null =>
  car.yieldingTo === null ? null : `Yielding to #${car.yieldingTo}`;
