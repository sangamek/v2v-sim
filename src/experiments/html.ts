import { THEME } from '../ui/theme.js';
import type { HypothesisResult } from './hypotheses.js';
import { esc, heatMap, lineChart, type LineSpec } from './svgCharts.js';
import type { SummaryRow } from './summary.js';
import { HM_CONNECTED, HM_LOSS } from './sweep.js';

export const FRAMING = 'Simulation of a simplified model. Not a safety claim about real vehicles.';
const LINES: ReadonlyArray<Omit<LineSpec, 'rows'> & { sweep: string }> = [
  { sweep: 'S1', id: 's1', title: 'S1: connected share', xLabel: 'Connected share (%)', x: s => s.connectedPct },
  { sweep: 'S2', id: 's2', title: 'S2: packet loss at 100% connected', xLabel: 'Packet loss (%)', x: s => s.lossPct },
  { sweep: 'S3', id: 's3', title: 'S3: latency at 100% connected', xLabel: 'Latency (ms)', x: s => s.latencyMs },
  { sweep: 'S4', id: 's4', title: 'S4: density', xLabel: 'Density (cars per minute per approach)', x: s => s.densityPerMin },
  { sweep: 'S5', id: 's5', title: 'S5: sensor range at 0% connected', xLabel: 'Sensor range (m)', x: s => s.sensorRangeM },
];
const CSS = `body{background:${THEME.bg};color:${THEME.text};font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px;max-width:1100px;margin-inline:auto}
h1,h2{font-weight:600}a{color:${THEME.accent}}.note{background:${THEME.panel};border:1px solid ${THEME.border};padding:12px 16px;border-radius:8px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}.card{min-width:0;background:${THEME.panel};border:1px solid ${THEME.border};border-radius:8px;padding:12px 16px}
.supported{color:${THEME.accent}}.refuted{color:${THEME.danger}}.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px}
figure{margin:0;background:${THEME.panel};border:1px solid ${THEME.border};border-radius:8px;padding:12px}figcaption{color:${THEME.muted};font-size:14px}
.chart{width:100%;height:auto}code{color:${THEME.warn}}dl{margin:0}dt{color:${THEME.muted}}dd{margin:0 0 6px;overflow-wrap:anywhere}.explain{border-left:3px solid ${THEME.accent};padding-left:10px;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;font-size:14px}caption{text-align:left;color:${THEME.muted}}th,td{border:1px solid ${THEME.border};padding:2px 6px;text-align:right}`;

const r4 = (x: number): string => String(Math.round(x * 1e4) / 1e4), r2 = (x: number): string => String(Math.round(x * 100) / 100);
/** Numbers to 4 places; `{ mean, lo, hi }` as `1.42 [0.23, 2.89]`; no raw JSON. */
export function fmt(v: unknown): string {
  if (typeof v === 'number') return r4(v);
  if (v === null || v === undefined) return 'n/a';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.mean === 'number' && typeof o.lo === 'number' && typeof o.hi === 'number') return `${r2(o.mean)} [${r2(o.lo)}, ${r2(o.hi)}]`;
    return Object.entries(o).map(([k, x]) => `${k} ${fmt(x)}`).join(', ');
  }
  return String(v);
}
type Bounds = { latencyMs: number; mean: number; lo: number; hi: number };
const SKIP = new Set(['table', 'perPoint', 'collisionsByRun']);
/** Per-latency means and CI lower bounds, so a reader sees which latencies were swept and where the threshold sits. */
function latencyTable(rows: Bounds[]): string {
  return `<table><caption>Collisions per 1000 cars by latency (95% CI). The largest latency swept is ${rows[rows.length - 1]?.latencyMs} ms.</caption>
<thead><tr><th scope="col">Latency (ms)</th><th scope="col">Mean</th><th scope="col">CI lower bound</th><th scope="col">CI upper bound</th></tr></thead>
<tbody>${rows.map(r => `<tr><td>${r.latencyMs}</td><td>${r2(r.mean)}</td><td>${r2(r.lo)}</td><td>${r2(r.hi)}</td></tr>`).join('')}</tbody></table>`;
}
function card(h: HypothesisResult, extra: readonly string[] = []): string {
  const nums = Object.entries(h.numbers).filter(([k]) => !SKIP.has(k));
  const table = h.id === 'H4' && Array.isArray(h.numbers.table) ? latencyTable(h.numbers.table as Bounds[]) : '';
  return `<article class="card" id="${esc(h.id)}"><h3>${esc(h.id)}: <span class="${h.verdict}">${esc(h.verdict)}</span></h3>
<p>${esc(h.rule)}</p><p>${esc(h.reason)}</p>
<dl>${nums.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(fmt(v))}</dd>`).join('')}</dl>${table}
${extra.map(p => `<p class="explain">${esc(p)}</p>`).join('')}</article>`;
}
export interface PageInput {
  summary: readonly SummaryRow[]; hypotheses: readonly HypothesisResult[]; modelVersion: string; h3Notes?: readonly string[];
}
export function buildHtml(input: PageInput): string {
  const sweepRows = (sweep: string) => input.summary.filter(s => s.sweep === sweep);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>v2v-sim experiment results</title><style>${CSS}</style></head><body>
<h1>v2v-sim experiment results</h1>
<p class="note">${esc(FRAMING)} Model version (git SHA of the core): <code>${esc(input.modelVersion)}</code>.
Each point is 20 seeds of 300 simulated seconds after 30 s of warm-up. Intervals are 95% percentile bootstrap CIs.</p>
<h2>Hypotheses</h2><div class="cards">${input.hypotheses.map(h => card(h, h.id === 'H3' ? input.h3Notes : [])).join('\n')}</div>
<h2>Collisions per 1000 cars by sweep</h2><div class="charts">${LINES.map(l => lineChart({ ...l, rows: sweepRows(l.sweep) })).join('\n')}</div>
<h2>Heat map: connected share by packet loss</h2>${heatMap(sweepRows('HM'), HM_CONNECTED, HM_LOSS)}
</body></html>
`;
}
