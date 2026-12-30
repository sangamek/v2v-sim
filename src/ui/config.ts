import type { SimConfig } from '../core/index.js';

export const DEFAULT_SEED = 20260101;
export const DEFAULT_CONFIG: SimConfig = {
  connectedPct: 50, lossPct: 10, latencyMs: 100, densityPerMin: 12, sensorRangeM: 30,
};
export type SliderKey = 'connectedPct' | 'lossPct' | 'latencyMs' | 'densityPerMin' | 'sensorRangeM';
export interface SliderDef {
  key: SliderKey; label: string; min: number; max: number; step: number; unit: string; hint: string;
}
export const SLIDERS: readonly SliderDef[] = [
  { key: 'connectedPct', label: 'Connected cars', min: 0, max: 100, step: 1, unit: '%',
    hint: 'Connected cars: the share of cars that broadcast and listen to V2V messages' },
  { key: 'lossPct', label: 'Packet loss', min: 0, max: 100, step: 1, unit: '%',
    hint: 'Packet loss: the share of messages that never arrive' },
  { key: 'latencyMs', label: 'Latency', min: 0, max: 1000, step: 10, unit: ' ms',
    hint: 'Latency: how long a message takes to travel between cars' },
  { key: 'densityPerMin', label: 'Traffic density', min: 2, max: 30, step: 1, unit: ' cars/min',
    hint: 'Traffic density: how many cars arrive each minute, across all four roads' },
  { key: 'sensorRangeM', label: 'Sensor range', min: 10, max: 60, step: 1, unit: ' m',
    hint: 'Sensor range: how far a car can see another car without any message' },
];
export const APPLY_NOTE = 'Slider changes apply on the next reset (R). Both panes share the same seed and traffic.';

export interface PaneConfigs { without: SimConfig; with: SimConfig; seed: number }
/** Both panes get identical traffic and settings; only connectedPct differs (left forced to 0). */
export function paneConfigs(config: SimConfig, seed: number): PaneConfigs {
  const copy = (connectedPct: number, withV2v: boolean): SimConfig => ({
    ...config, connectedPct,
    // Scripted entries carry their own flag, so the left pane clears it as the scenario runner does.
    ...(config.spawnSchedule ? { spawnSchedule: config.spawnSchedule.map(e => ({ ...e, connected: withV2v && e.connected })) } : {}),
  });
  return { without: copy(0, false), with: copy(config.connectedPct, true), seed };
}
