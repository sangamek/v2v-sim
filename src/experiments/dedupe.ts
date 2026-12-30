import type { RunRow } from './runOne.js';
import { RUNS, UNIQUE_RUNS, configKey } from './sweep.js';

/**
 * Turns the rows of the distinct simulations (UNIQUE_RUNS) into one row per run of the sweep: every run takes the
 * row of its (config, seed) twin and gets its own `sweep` and `run_id`. Output is in canonical RUNS order.
 */
export function expandRows(uniqueRows: readonly RunRow[]): RunRow[] {
  const byRunId = new Map(uniqueRows.map(r => [String(r.run_id), r]));
  const byKey = new Map(UNIQUE_RUNS.map(u => [configKey(u), u.runId]));
  return RUNS.map(spec => {
    const base = byRunId.get(byKey.get(configKey(spec))!);
    if (!base) throw new Error(`missing simulation for ${spec.runId}`);
    return { ...base, sweep: spec.sweep, run_id: spec.runId };
  });
}
