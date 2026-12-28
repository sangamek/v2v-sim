import type { SimEvent, World } from './types.js';

export const EVENT_RETENTION_TICKS = 200;
export function addEvent(world: World, event: SimEvent): void {
  world.events.push(event);
  pruneEvents(world);
}
/** Events are appended in tick order, so the expired ones form a prefix that is removed in one splice. */
export function pruneEvents(world: World): void {
  const cutoff = world.tick - EVENT_RETENTION_TICKS;
  if (!world.events.length || world.events[0]!.tick >= cutoff) return;
  let expired = 0;
  while (expired < world.events.length && world.events[expired]!.tick < cutoff) expired++;
  world.events.splice(0, expired);
}
export function eventsSince(world: World, sinceTick: number): SimEvent[] {
  let start = world.events.length;
  while (start > 0 && world.events[start - 1]!.tick >= sinceTick) start--;
  return world.events.slice(start).map(event => structuredClone(event));
}
