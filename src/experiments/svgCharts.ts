import { THEME, contrastRatio } from '../ui/theme.js';
import type { SummaryRow } from './summary.js';

export const esc = (s: string | number): string =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const f = (n: number): string => String(Math.round(n * 100) / 100);

export interface LineSpec { id: string; title: string; xLabel: string; x: (s: SummaryRow) => number; rows: readonly SummaryRow[] }
const W = 560, H = 300, L = 64, R = 16, T = 16, B = 48;

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(v)), m = v / mag;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * mag;
}
/** Line of mean collisions per 1000 cars with a 95% CI band; x positions are evenly spaced by point order. */
export function lineChart(spec: LineSpec): string {
  const rows = [...spec.rows].sort((a, b) => spec.x(a) - spec.x(b));
  const ymax = niceMax(Math.max(...rows.map(r => r.collisions.hi), 0));
  const px = (i: number): number => L + (rows.length > 1 ? (i / (rows.length - 1)) * (W - L - R) : (W - L - R) / 2);
  const py = (v: number): number => T + (1 - v / ymax) * (H - T - B);
  const band = [...rows.map((r, i) => `${f(px(i))},${f(py(r.collisions.hi))}`),
    ...rows.map((r, i) => `${f(px(i))},${f(py(r.collisions.lo))}`).reverse()].join(' ');
  const line = rows.map((r, i) => `${f(px(i))},${f(py(r.collisions.mean))}`).join(' ');
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(t => t * ymax);
  const alt = `${spec.title}: mean collisions per 1000 cars with 95% interval for ${rows.map(r =>
    `${spec.x(r)} is ${f(r.collisions.mean)} (${f(r.collisions.lo)} to ${f(r.collisions.hi)})`).join('; ')}.`;
  return `<figure><svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${spec.id}-t ${spec.id}-d" class="chart">
<title id="${spec.id}-t">${esc(spec.title)}</title><desc id="${spec.id}-d">${esc(alt)}</desc>
${yTicks.map(v => `<line x1="${L}" x2="${W - R}" y1="${f(py(v))}" y2="${f(py(v))}" stroke="${THEME.border}"/><text x="${L - 6}" y="${f(py(v) + 4)}" text-anchor="end" fill="${THEME.muted}" font-size="12">${f(v)}</text>`).join('\n')}
<polygon points="${band}" fill="${THEME.accent}" fill-opacity="0.25"/>
<polyline points="${line}" fill="none" stroke="${THEME.accent}" stroke-width="2"/>
${rows.map((r, i) => `<circle cx="${f(px(i))}" cy="${f(py(r.collisions.mean))}" r="3.5" fill="${THEME.accent}"/><text x="${f(px(i))}" y="${H - B + 16}" text-anchor="middle" fill="${THEME.muted}" font-size="12">${esc(spec.x(r))}</text>`).join('\n')}
<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" fill="${THEME.text}" font-size="13">${esc(spec.xLabel)}</text>
<text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" fill="${THEME.text}" font-size="13">Collisions per 1000 cars</text>
</svg><figcaption>${esc(spec.title)}. Line: mean; band: 95% bootstrap CI. Points are evenly spaced, not drawn to scale.</figcaption></figure>`;
}
/** Black or white text, whichever contrasts more with the fill; the better of the two is always at least 4.58:1. */
export function textOn(fill: string): string { return contrastRatio('#ffffff', fill) >= contrastRatio('#000000', fill) ? '#ffffff' : '#000000'; }
const hex = (n: number): string => Math.round(n).toString(16).padStart(2, '0');
/** Blend from the panel colour to the warning colour by `t` in [0,1]. */
export function heatFill(t: number): string {
  const a = [0x14, 0x1c, 0x26], b = [0xff, 0xd1, 0x66];
  return '#' + a.map((v, i) => hex(v + (b[i]! - v) * t)).join('');
}
export function heatMap(rows: readonly SummaryRow[], connected: readonly number[], loss: readonly number[]): string {
  const max = Math.max(...rows.map(r => r.collisions.mean), 0.0001);
  const cw = 78, ch = 44, x0 = 90, y0 = 10, w = x0 + cw * loss.length + 8, h = y0 + ch * connected.length + 56;
  const cell = (c: number, l: number): string => {
    const r = rows.find(s => s.connectedPct === c && s.lossPct === l);
    const x = x0 + loss.indexOf(l) * cw, y = y0 + connected.indexOf(c) * ch;
    const fill = heatFill(r ? r.collisions.mean / max : 0);
    return `<rect x="${x}" y="${y}" width="${cw - 2}" height="${ch - 2}" fill="${fill}"/><text x="${x + cw / 2 - 1}" y="${y + ch / 2 + 4}" text-anchor="middle" font-size="13" fill="${textOn(fill)}">${r ? f(r.collisions.mean) : 'n/a'}</text>`;
  };
  const desc = `Mean collisions per 1000 cars by connected share (rows) and packet loss (columns): ${connected.map(c =>
    `${c}% connected: ${loss.map(l => `${l}% loss ${f(rows.find(s => s.connectedPct === c && s.lossPct === l)?.collisions.mean ?? 0)}`).join(', ')}`).join('; ')}.`;
  return `<figure><svg viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="hm-t hm-d" class="chart">
<title id="hm-t">Heat map: collisions per 1000 cars by connected share and packet loss</title><desc id="hm-d">${esc(desc)}</desc>
${loss.map((l, i) => `<text x="${x0 + i * cw + cw / 2}" y="${y0 + ch * connected.length + 16}" text-anchor="middle" fill="${THEME.muted}" font-size="12">${l}%</text>`).join('\n')}
${connected.map((c, i) => `<text x="${x0 - 8}" y="${y0 + i * ch + ch / 2 + 4}" text-anchor="end" fill="${THEME.muted}" font-size="12">${c}%</text>`).join('\n')}
${connected.flatMap(c => loss.map(l => cell(c, l))).join('\n')}
<text x="${(x0 + w) / 2}" y="${h - 8}" text-anchor="middle" fill="${THEME.text}" font-size="13">Packet loss</text>
<text transform="translate(14 ${y0 + (ch * connected.length) / 2}) rotate(-90)" text-anchor="middle" fill="${THEME.text}" font-size="13">Connected share</text>
</svg><figcaption>Mean collisions per 1000 cars. Brighter cells have more collisions; each cell shows its value.</figcaption></figure>`;
}
