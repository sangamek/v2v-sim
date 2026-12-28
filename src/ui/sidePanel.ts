import { byId } from './controls.js';
import { drawSpark, SERIES_LABELS, seriesTotals } from './charts.js';
import { formatRoute } from './format.js';
import { inspectorPanel } from './inspector.js';
import { PANE_IDS, type PaneId, type Session } from './session.js';
import { SERIES_KEYS, type SeriesKey } from './sparkline.js';

export interface Selection { pane: PaneId; id: number }

/** Right-panel readouts: sparklines for both panes and the car inspector. */
export class SidePanel {
  private selected: Selection | null = null;
  private sparks = new Map<SeriesKey, { canvas: HTMLCanvasElement; caption: HTMLElement }>();
  private lastRows = '';
  constructor(private session: Session) {
    const root = byId('sparks');
    for (const key of SERIES_KEYS) {
      const box = document.createElement('div'); box.className = 'spark';
      const caption = document.createElement('p'), canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `${SERIES_LABELS[key]}, last 60 seconds`);
      box.append(caption, canvas); root.append(box); this.sparks.set(key, { canvas, caption });
    }
  }
  select(sel: Selection | null): void {
    this.selected = sel; this.lastRows = ''; this.refresh();
    if (!sel) { byId('select-live').textContent = ''; return; }
    byId('inspector').scrollIntoView({ block: 'nearest' });
    const car = this.session.cars(sel.pane).find(c => c.id === sel.id);
    byId('select-live').textContent = car ? `Selected car #${car.id}, ${formatRoute(car.route)}` : '';
  }
  selectedIn(pane: PaneId): number | null { return this.selected?.pane === pane ? this.selected.id : null; }
  refresh(): void { this.drawSparks(); this.drawInspector(); }
  private drawSparks(): void {
    for (const [key, { canvas, caption }] of this.sparks) {
      const t = seriesTotals(this.session.panes, key);
      const text = `${SERIES_LABELS[key]}: ${t.without} without, ${t.with} with`;
      if (caption.textContent !== text) caption.textContent = text;
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSpark(ctx, w, h, this.session.panes, key);
    }
  }
  private drawInspector(): void {
    const sel = this.selected;
    const rowsEl = byId('inspector-rows');
    const car = sel ? this.session.cars(sel.pane).find(c => c.id === sel.id) : undefined;
    const { visible, rows } = inspectorPanel(sel && {
      car, carId: sel.id, seers: this.session.sensorSeers(sel.pane),
    });
    byId('inspector-empty').hidden = visible; rowsEl.hidden = !visible;
    byId('inspector-close').hidden = !visible;
    const key = JSON.stringify(rows);
    if (key === this.lastRows) return;
    this.lastRows = key;
    rowsEl.replaceChildren(...rows.flatMap(r => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = r.label; dd.textContent = r.value; return [dt, dd];
    }));
  }
}
