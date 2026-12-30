// Design section 9: the experiment sweep. Pure data, no I/O.
export const SWEEP_ORDER = ['P0', 'S1', 'S2', 'S3', 'S4', 'S5', 'HM'] as const;
export type Sweep = typeof SWEEP_ORDER[number];
export const SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => 1001 + i);
export const WARMUP_S = 30;
export const SIM_S = 300;

export interface Point {
  sweep: Sweep; id: string; connectedPct: number; lossPct: number;
  latencyMs: number; densityPerMin: number; sensorRangeM: number;
}
export interface RunSpec extends Point { runId: string; seed: number }

// Section 9 defaults for every parameter a sweep does not name.
const DEFAULTS = { connectedPct: 100, lossPct: 0, latencyMs: 100, densityPerMin: 12, sensorRangeM: 25 };
const point = (sweep: Sweep, id: string, over: Partial<typeof DEFAULTS>): Point => ({ sweep, id, ...DEFAULTS, ...over });

export const P0_DENSITIES = [6, 12, 20];
export const S1_CONNECTED = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
export const S2_LOSS = [0, 5, 10, 20, 30, 40, 60];
export const S3_LATENCY = [0, 50, 100, 200, 300, 500, 1000];
export const S4_DENSITY = [2, 6, 12, 20, 30];
export const S5_SENSOR = [10, 15, 25, 40, 60];
export const HM_CONNECTED = [0, 25, 50, 75, 100];
export const HM_LOSS = [0, 10, 20, 40, 60];

function buildPoints(): Point[] {
  const out: Point[] = [];
  for (const d of P0_DENSITIES) out.push(point('P0', `P0-d${d}`, { latencyMs: 0, densityPerMin: d }));
  for (const c of S1_CONNECTED) out.push(point('S1', `S1-conn${c}`, { connectedPct: c }));
  for (const l of S2_LOSS) out.push(point('S2', `S2-loss${l}`, { lossPct: l }));
  for (const t of S3_LATENCY) out.push(point('S3', `S3-lat${t}`, { latencyMs: t }));
  for (const d of S4_DENSITY) out.push(point('S4', `S4-d${d}`, { densityPerMin: d }));
  for (const m of S5_SENSOR) out.push(point('S5', `S5-sens${m}`, { connectedPct: 0, sensorRangeM: m }));
  for (const c of HM_CONNECTED) {
    for (const l of HM_LOSS) out.push(point('HM', `HM-c${c}-l${l}`, { connectedPct: c, lossPct: l }));
  }
  return out;
}
/** Points in sweep order (P0, S1..S5, HM), then in the order of the section 9 value lists. */
export const POINTS: readonly Point[] = buildPoints();
/** Runs in canonical order: point order, then seed. Output sorting uses this order, never completion order. */
export const RUNS: readonly RunSpec[] = POINTS.flatMap(p => SEEDS.map(seed => ({ ...p, runId: `${p.id}-s${seed}`, seed })));
export const RUN_INDEX: ReadonlyMap<string, number> = new Map(RUNS.map((r, i) => [r.runId, i]));

/** Identity of a simulation: two runs with the same key are the same deterministic run. */
export const configKey = (r: RunSpec): string =>
  [r.connectedPct, r.lossPct, r.latencyMs, r.densityPerMin, r.sensorRangeM, r.seed].join('|');
/** One representative per distinct (config, seed): the first run in canonical order. Section 9 points overlap. */
export const UNIQUE_RUNS: readonly RunSpec[] = (() => {
  const seen = new Set<string>();
  return RUNS.filter(r => { const k = configKey(r); if (seen.has(k)) return false; seen.add(k); return true; });
})();
