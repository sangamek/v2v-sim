/**
 * Car lineup (design v1 amendment 1): seven original, generic shapes. Style and paint come from the car id only,
 * so a car looks the same in both panes, on replay and between runs. Colour is decorative; a connected car is
 * marked by the antenna, the cyan halo and "V2V" in the inspector. Shapes are in a 4.5 x 1.8 m footprint,
 * +x forward, centred on the origin; every point stays inside it, so physics and collisions are unchanged.
 */
export const CAR_LENGTH_M = 4.5, CAR_WIDTH_M = 1.8;
export interface CarShape {
  name: string;
  /** Outline points in metres (x forward, y left); the body is drawn as a closed polygon, the cabin as a smaller one. */
  body: readonly (readonly [number, number])[];
  cabin: readonly (readonly [number, number])[];
}
const L = CAR_LENGTH_M / 2, W = CAR_WIDTH_M / 2;
/** A body with chamfered corners; `nose` and `tail` are the inset of the front and rear corners. */
const body = (nose: number, tail: number, width = W): CarShape['body'] => [
  [L, -(width - nose)], [L - nose, -width], [-L + tail, -width], [-L, -(width - tail)],
  [-L, width - tail], [-L + tail, width], [L - nose, width], [L, width - nose],
];
const cabin = (x0: number, x1: number, w: number): CarShape['cabin'] => [[x1, -w], [x0, -w], [x0, w], [x1, w]];

export const SHAPES: readonly CarShape[] = [
  { name: 'compact sedan', body: body(0.5, 0.35, 0.82), cabin: cabin(-1.0, 0.7, 0.6) },
  { name: 'mid SUV', body: body(0.35, 0.2, 0.88), cabin: cabin(-1.5, 0.7, 0.68) },
  { name: 'large SUV', body: body(0.3, 0.15, W), cabin: cabin(-1.8, 0.8, 0.74) },
  { name: 'luxury sedan', body: body(0.6, 0.45, 0.86), cabin: cabin(-1.1, 0.5, 0.62) },
  { name: 'angular pickup', body: body(0.25, 0.05, 0.9), cabin: cabin(-0.4, 0.9, 0.7) },
  { name: 'robotaxi', body: body(0.7, 0.7, 0.84), cabin: cabin(-1.3, 1.0, 0.66) },
  { name: 'roadster', body: body(0.8, 0.5, 0.8), cabin: cabin(-0.9, 0.1, 0.55) },
];
/** Paints by generic name; the pickup always wears brushed steel. */
export const PAINTS = [
  { name: 'pearl white', color: '#e9edf1' }, { name: 'solid black', color: '#1c2026' },
  { name: 'deep blue', color: '#27446e' }, { name: 'metallic red', color: '#a63a3a' },
  { name: 'silver', color: '#b9c0c8' }, { name: 'grey', color: '#6b7480' },
] as const;
export const PICKUP_PAINT = { name: 'brushed steel', color: '#8d98a3' } as const;
export const PICKUP_INDEX = 4;
/** Lights, in metres from the centre: every light disc stays inside the 4.5 x 1.8 m footprint. */
export const LIGHTS = { headX: 1.9, headR: 0.26, tailX: -1.9, tailR: 0.24, tailBrakeR: 0.34, y: 0.55 } as const;
/** Shape from the id; paint from the id's "generation" (id / 7) plus the shape, so every shape meets every paint. */
export function styleFor(carId: number): { shape: CarShape; shapeIndex: number; paint: { name: string; color: string } } {
  const shapeIndex = carId % SHAPES.length;
  const paint = shapeIndex === PICKUP_INDEX ? PICKUP_PAINT : PAINTS[(Math.floor(carId / SHAPES.length) + shapeIndex) % PAINTS.length]!;
  return { shape: SHAPES[shapeIndex]!, shapeIndex, paint };
}
/** Connected marker facts, none of which is a colour choice of the paint. */
export const HALO_COLOR = '#22d3ee';
export const connectedMarkers = (connected: boolean): { antenna: boolean; halo: boolean } =>
  ({ antenna: connected, halo: connected });
