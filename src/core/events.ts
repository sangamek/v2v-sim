import type { SimEvent, World } from './types.js';

export const EVENT_RETENTION_TICKS = 200;
export function addEvent(world: World, event: SimEvent): void {
  world.events.push(event);
  pruneEvents(world);
}
export function pruneEvents(world: World): void {
  const cutoff = world.tick - EVENT_RETENTION_TICKS;
  while (world.events.length && world.events[0]!.tick < cutoff) world.events.shift();
}
export function eventsSince(world: World, sinceTick: number): SimEvent[] {
  return world.events.filter(event => event.tick >= sinceTick).map(event => structuredClone(event));
}
