import type { SimConfig } from '../src/core/index.js';
import type { Car } from '../src/core/types.js';

export const config = (extra: Partial<SimConfig> = {}): SimConfig => ({
  connectedPct: 60, lossPct: 0, latencyMs: 0, densityPerMin: 30, sensorRangeM: 30, ...extra,
});
export const car = (id: number, s: number, approach: 'N' | 'E' | 'S' | 'W' = 'N',
  route: 'straight' | 'left' | 'right' = 'straight', speed = 0, connected = false): Car => ({
  id, approach, route, connected, s, speed, braking: false, spawnedTick: 0, freeFlowTicks: 0, wreckUntil: null,
});
