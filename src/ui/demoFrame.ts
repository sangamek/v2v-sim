import { cars, type SimEvent, type World } from '../core/index.js';
import { explain, yieldBadge, type Explainer } from './explainer.js';
import { hoverGeometry, radioMarkers, type HoverGeometry, type LostDot, type Pt, type Pulse } from './radioViz.js';

export interface Badge { carId: number; text: string; at: Pt }
export interface DemoFrame {
  explainer: Explainer; badges: Badge[]; pulses: Pulse[]; dots: LostDot[];
  hover: (HoverGeometry & { at: Pt; carId: number }) | null;
}
export interface FrameOptions {
  /** Radio visualisation is for the right pane only. */
  showRadio: boolean; radioEvents: readonly SimEvent[]; reducedMotion: boolean; hoverId: number | null;
  /** Fallback for the hover overlay (keyboard users), also used when `hoverId` is stale (that car has left). */
  selectedId?: number | null;
}
/** Everything the demo layer draws on top of the cars, computed from the world without writing to it. */
export function buildDemoFrame(world: World, o: FrameOptions): DemoFrame {
  const views = cars(world);
  const badges: Badge[] = [];
  for (const v of views) {
    const text = yieldBadge(v);
    if (text) badges.push({ carId: v.id, text, at: v.position });
  }
  const radio = o.showRadio
    ? radioMarkers(o.radioEvents, new Map(views.map(v => [v.id, v.position])), world.tick, o.reducedMotion)
    : { pulses: [], dots: [] };
  const find = (id: number | null | undefined) => (id == null ? undefined : views.find(v => v.id === id));
  const hovered = o.showRadio ? find(o.hoverId) ?? find(o.selectedId) : undefined;
  const hover = hovered
    ? { ...hoverGeometry(hovered.position, hovered.heading, world.config.sensorRangeM), at: hovered.position,
      carId: hovered.id } : null;
  return { explainer: explain(world), badges, ...radio, hover };
}
