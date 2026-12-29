export const DT = 0.05;
export const APPROACHES = ['N', 'E', 'S', 'W'] as const;
export const ROUTE_KINDS = ['straight', 'left', 'right'] as const;
export type Approach = typeof APPROACHES[number];
export type RouteKind = typeof ROUTE_KINDS[number];
export interface SpawnEntry { tick: number; approach: Approach; route: RouteKind; connected: boolean; speed: number }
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
/**
 * Basic Safety Message (design section 7), modelled on SAE J2735 BSM part I but not wire compatible. The pose
 * (x, y, heading) is carried as the route position `s`, and `routeTiles` as the route (`approach` + `route`).
 */
export interface Bsm {
  sender: number; seq: number; tSent: number; approach: Approach; route: RouteKind;
  s: number; speed: number; accel: number; brakeIntent: 'none' | 'comfortable' | 'hard';
}
export interface InFlight { deliverTick: number; receiver: number; msg: Bsm }
/** Plain data (keys are car ids as strings) so snapshot/restore and JSON keep messages in flight and per-car state. */
export interface V2vState {
  inflight: InFlight[];
  inbox: Record<string, Record<string, Bsm>>;
  lastSent: Record<string, Bsm>;
  seenSince: Record<string, Record<string, number>>;
  yieldingTo: Record<string, number>;
  lastYield: Record<string, { target: number; tick: number }>;
  conflicts: Record<string, number[]>;
  sent: number; delivered: number; lost: number;
}
export interface World {
  config: SimConfig; seed: number; tick: number; nextId: number; cars: Car[];
  events: SimEvent[]; backlog: SpawnEntry[]; nextArrival: number[]; spawnIndex: number[];
  spawnedSchedule: number[]; exited: number; delays: number[];
  collisionCounts: CountersView['collisions']; nearMisses: number; activeNear: string[]; v2v: V2vState;
}
export type WorldSnapshot = World;
