import type { SimEvent } from '../core/index.js';
import { RADIO_RANGE_M } from '../core/v2v.js';

export interface Pt { x: number; y: number }
/** 0.5 s at the core's 20 Hz tick: how long a pulse travels and how long a lost-message dot fades. */
export const PULSE_TICKS = 10;
export const FADE_TICKS = 10;
/** A lost-message dot sits this far from the sender, towards the intended receiver (see `radioMarkers`). */
export const LOST_DOT_OFFSET_M = 3;
export const MAX_MARKERS = 120;
/** The core's `sees` measures from the front bumper, half a car length ahead of the centre. */
export const SENSOR_ORIGIN_M = 2.25;
/** Half the sensor field of view: the core's sensing.ts uses cos(half) = 0.5, a 120 degree cone. */
export const SENSOR_HALF_FOV_RAD = Math.acos(0.5);

export interface Pulse { from: Pt; to: Pt; at: Pt; progress: number; isStatic: boolean }
export interface LostDot { at: Pt; alpha: number; reason: 'range' | 'loss'; isStatic: boolean }

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * Maps recent events to markers. Under reduced motion nothing travels or fades: a delivery is a static marker at
 * the receiver and a loss is a full-opacity dot, both shown for the same 0.5 s of simulated time.
 * - A delivered message is shown after the event, travelling sender to receiver over PULSE_TICKS (the core only
 *   reports the delivery tick, not the send tick, so the travel is a visual cue and not the real latency).
 * - A lost message is drawn beside the sender, nudged towards the receiver: the message died on the way, and the
 *   receiver may be outside the drawn world (range loss), so it cannot be drawn there.
 */
export function radioMarkers(
  recent: readonly SimEvent[], positions: ReadonlyMap<number, Pt>, tick: number, reducedMotion: boolean,
): { pulses: Pulse[]; dots: LostDot[] } {
  const pulses: Pulse[] = [], dots: LostDot[] = [];
  for (const e of recent) {
    if (e.type !== 'msgDelivered' && e.type !== 'msgLost') continue;
    const age = tick - e.tick, from = positions.get(e.sender), to = positions.get(e.receiver);
    if (!from || age < 0) continue;
    if (e.type === 'msgDelivered') {
      if (!to || age >= PULSE_TICKS) continue;
      const progress = reducedMotion ? 1 : age / PULSE_TICKS;
      pulses.push({ from, to, at: lerp(from, to, progress), progress, isStatic: reducedMotion });
    } else {
      if (age >= FADE_TICKS) continue;
      const gap = to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
      const at = to && gap > 0 ? lerp(from, to, Math.min(1, LOST_DOT_OFFSET_M / gap)) : from;
      dots.push({ at, alpha: reducedMotion ? 1 : 1 - age / FADE_TICKS, reason: e.reason, isStatic: reducedMotion });
    }
  }
  return { pulses: sample(pulses, MAX_MARKERS), dots: sample(dots, MAX_MARKERS) };
}

/**
 * Keeps at most `max` items by an even stride over the whole list. The events arrive oldest first, so the stride keeps
 * young and old markers alike (no randomness: the same input always draws the same markers).
 */
export function sample<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max) return [...items];
  return Array.from({ length: max }, (_, i) => items[Math.floor(i * items.length / max)]!);
}

/** Recent radio events collected once per tick, so drawing never re-reads the core's event ring. */
export class RadioLog {
  private items: SimEvent[] = [];
  add(tick: number, tickEvents: readonly SimEvent[]): void {
    for (const e of tickEvents) if (e.type === 'msgDelivered' || e.type === 'msgLost') this.items.push(e);
    const cutoff = tick - PULSE_TICKS;
    let drop = 0;
    while (drop < this.items.length && this.items[drop]!.tick < cutoff) drop++;
    if (drop) this.items.splice(0, drop);
  }
  recent(): readonly SimEvent[] { return this.items; }
  clear(): void { this.items = []; }
  /** Copy of the log, so a replay can put it back afterwards. */
  save(): SimEvent[] { return [...this.items]; }
  load(items: readonly SimEvent[]): void { this.items = [...items]; }
}

export interface HoverGeometry {
  radioRangeM: number; sensorRangeM: number; heading: number; halfFov: number; coneOrigin: Pt;
  /** True when the radio ring contains the whole drawn view, so the ring itself is off-canvas. */
  coversView: boolean;
}
/** Half-width of the drawn world in metres (the viewport shows +-60 m). */
export const VIEW_HALF_M = 60;
/** True when every corner of the square view lies inside the circle of `radiusM` around `at`. */
export const ringCoversView = (at: Pt, radiusM: number, half = VIEW_HALF_M): boolean =>
  [-half, half].every(x => [-half, half].every(y => Math.hypot(x - at.x, y - at.y) <= radiusM));
/** Radio ring radius from the core constant, sensor cone from the configured range and the core's field of view. */
export const hoverGeometry = (at: Pt, heading: number, sensorRangeM: number): HoverGeometry => ({
  radioRangeM: RADIO_RANGE_M, sensorRangeM, heading, halfFov: SENSOR_HALF_FOV_RAD,
  coneOrigin: { x: at.x + Math.cos(heading) * SENSOR_ORIGIN_M, y: at.y + Math.sin(heading) * SENSOR_ORIGIN_M },
  coversView: ringCoversView(at, RADIO_RANGE_M),
});
