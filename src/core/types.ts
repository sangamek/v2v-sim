export const DT = 0.05;
export const APPROACHES = ['N', 'E', 'S', 'W'] as const;
export const ROUTE_KINDS = ['straight', 'left', 'right'] as const;
export type Approach = typeof APPROACHES[number];
export type RouteKind = typeof ROUTE_KINDS[number];
export interface SpawnEntry { tick: number; approach: Approach; route: RouteKind; connected: boolean; speed: number }
/** lossPct, latencyMs and sensorRangeM are validated but do not affect T1 simulation. */
export interface SimConfig {
  connectedPct: number; lossPct: number; latencyMs: number; densityPerMin: number;
  sensorRangeM: number; spawnSchedule?: SpawnEntry[];
}
export interface Car {
  id: number; approach: Approach; route: RouteKind; connected: boolean; s: number;
  speed: number; braking: boolean; spawnedTick: number; freeFlowTicks: number;
  wreckUntil: number | null;
}
export interface CarView {
  id: number; position: { x: number; y: number }; heading: number; speed: number;
  route: string; connected: boolean; braking: boolean; yieldingTo: number | null;
  msgAgeBySender: Record<number, number>;
}
export interface CountersView {
  collisions: { connectedConnected: number; connectedUnconnected: number;
    unconnectedUnconnected: number; total: number };
  nearMisses: number; spawned: number; exited: number; backlog: number;
  meanDelay: number | null; messagesSent: number; messagesDelivered: number; messagesLost: number;
}
export type SimEvent =
 | { type: 'spawn'; tick: number; carId: number; approach: Approach; route: RouteKind }
 | { type: 'exit'; tick: number; carId: number }
 | { type: 'msgSent'; tick: number; sender: number; messageSeq: number }
 | { type: 'msgDelivered'; tick: number; sender: number; receiver: number; messageSeq: number }
 | { type: 'msgLost'; tick: number; sender: number; receiver: number; messageSeq: number;
     reason: 'range' | 'loss' }
 | { type: 'detected'; tick: number; carId: number; otherCarId: number }
 | { type: 'conflictPredicted'; tick: number; carId: number; otherCarId: number; tiles: number[] }
 | { type: 'yield'; tick: number; carId: number; otherCarId: number }
 | { type: 'nearMiss'; tick: number; carA: number; carB: number }
 | { type: 'collision'; tick: number; carA: number; carB: number;
     kind: 'connectedConnected' | 'connectedUnconnected' | 'unconnectedUnconnected' };
export interface World {
  config: SimConfig; seed: number; tick: number; nextId: number; cars: Car[];
  events: SimEvent[]; backlog: SpawnEntry[]; nextArrival: number[]; spawnIndex: number[];
  spawnedSchedule: number[]; exited: number; delays: number[];
  collisionCounts: CountersView['collisions']; nearMisses: number; activeNear: string[];
}
export type WorldSnapshot = World;
