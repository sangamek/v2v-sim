import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, SLIDERS, paneConfigs } from '../../src/ui/config.js';

describe('two-pane config', () => {
  it('forces 0% connected on the left and uses the slider value on the right', () => {
    const p = paneConfigs({ ...DEFAULT_CONFIG, connectedPct: 70 }, 5);
    expect(p.without.connectedPct).toBe(0);
    expect(p.with.connectedPct).toBe(70);
  });
  it('shares seed and every other setting between panes', () => {
    const cfg = { connectedPct: 40, lossPct: 12, latencyMs: 250, densityPerMin: 22, sensorRangeM: 45 };
    const p = paneConfigs(cfg, 99);
    expect({ ...p.without, connectedPct: 0 }).toEqual({ ...p.with, connectedPct: 0 });
    expect(p.without).toMatchObject({ lossPct: 12, latencyMs: 250, densityPerMin: 22, sensorRangeM: 45 });
    expect(p.seed).toBe(99);
  });
  it('does not mutate the input and does not alias the spawn schedule', () => {
    const entry = { tick: 1, approach: 'N', route: 'left', connected: true, speed: 5 } as const;
    const cfg = { ...DEFAULT_CONFIG, spawnSchedule: [entry] };
    const p = paneConfigs(cfg, 1);
    expect(cfg.connectedPct).toBe(DEFAULT_CONFIG.connectedPct);
    expect(p.without.spawnSchedule).not.toBe(p.with.spawnSchedule);
  });
  it('defines the five sliders with the core ranges and a plain-English hint', () => {
    expect(SLIDERS.map(s => [s.key, s.min, s.max])).toEqual([
      ['connectedPct', 0, 100], ['lossPct', 0, 100], ['latencyMs', 0, 1000],
      ['densityPerMin', 2, 30], ['sensorRangeM', 10, 60],
    ]);
    expect(SLIDERS.find(s => s.key === 'lossPct')!.hint).toContain('the share of messages that never arrive');
  });
});
