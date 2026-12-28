import type { PaneId } from './session.js';
import { SERIES_KEYS, WINDOW_SECONDS, type PaneSeries, type SeriesKey } from './sparkline.js';
import { THEME } from './theme.js';

export const SERIES_LABELS: Record<SeriesKey, string> = {
  collisions: 'Collisions', nearMisses: 'Near-misses', throughput: 'Throughput (cars exited)',
};
const STYLE: Record<PaneId, { color: string; dash: number[] }> = {
  without: { color: THEME.muted, dash: [4, 3] }, with: { color: THEME.accent, dash: [] },
};
/** Totals over the window, e.g. for the sparkline caption: both panes, last 60 s. */
export function seriesTotals(panes: Record<PaneId, { series: PaneSeries }>, key: SeriesKey): Record<PaneId, number> {
  return { without: panes.without.series.series[key].sum(), with: panes.with.series.series[key].sum() };
}
export function drawSpark(
  ctx: CanvasRenderingContext2D, w: number, h: number, panes: Record<PaneId, { series: PaneSeries }>, key: SeriesKey,
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = THEME.panelAlt; ctx.fillRect(0, 0, w, h);
  const peak = Math.max(1, ...(['without', 'with'] as const).flatMap(id => [...panes[id].series.series[key].values()]));
  for (const id of ['without', 'with'] as const) {
    const values = panes[id].series.series[key].values();
    ctx.strokeStyle = STYLE[id].color; ctx.setLineDash(STYLE[id].dash); ctx.lineWidth = 2;
    ctx.beginPath();
    values.forEach((val, i) => {
      const x = (i + WINDOW_SECONDS - values.length) / (WINDOW_SECONDS - 1) * (w - 4) + 2;
      const y = h - 3 - (val / peak) * (h - 6);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
export { SERIES_KEYS };
