import { events } from '../core/index.js';
import { drawMarkers, drawCar } from './carDraw.js';
import { buildDemoFrame } from './demoFrame.js';
import { drawDemoBadges, drawDemoUnder } from './demoDraw.js';
import { drawScene } from './scene.js';
import { PANE_TITLES, type PaneId, type Session } from './session.js';
import { fitViewport, pickCar, toWorld, type Viewport } from './viewport.js';

/** One pane's canvas: high-DPI sizing, cached static scene, cars and markers, click picking. */
export class PaneCanvas {
  private ctx: CanvasRenderingContext2D;
  private scene = document.createElement('canvas');
  private vp: Viewport = { scale: 1, cx: 0, cy: 0 };
  private hoverId: number | null = null;
  private w = 0; private h = 0; private dpr = 1;
  constructor(
    private canvas: HTMLCanvasElement, private id: PaneId, private session: Session,
    onPick: (carId: number | null) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    canvas.setAttribute('aria-label', `${PANE_TITLES[id]}: top-down intersection. Click a car, `
      + 'or press ] and [ to cycle cars, Escape to close the inspector.');
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('click', e => {
      const r = canvas.getBoundingClientRect();
      const p = toWorld(this.vp, e.clientX - r.left, e.clientY - r.top);
      onPick(pickCar(this.session.cars(this.id), p.x, p.y));
    });
    canvas.addEventListener('mousemove', e => {
      const r = canvas.getBoundingClientRect();
      const p = toWorld(this.vp, e.clientX - r.left, e.clientY - r.top);
      this.hoverId = pickCar(this.session.cars(this.id), p.x, p.y);
    });
    canvas.addEventListener('mouseleave', () => { this.hoverId = null; });
    this.resize();
  }
  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, Math.round(rect.width)); this.h = Math.max(1, Math.round(rect.height));
    for (const c of [this.canvas, this.scene]) {
      c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr);
    }
    this.vp = fitViewport(this.w, this.h);
    const sctx = this.scene.getContext('2d')!;
    sctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawScene(sctx, this.vp, this.w, this.h);
  }
  draw(nowMs: number, reducedMotion: boolean, selectedId: number | null): void {
    const ctx = this.ctx, world = this.session.panes[this.id].world;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.scene, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const views = this.session.cars(this.id);
    // Hover shows for the hovered car, or for the selected car so keyboard users get it too.
    const frame = buildDemoFrame(world, { showRadio: this.id === 'with', radioEvents: this.session.radio.recent(),
      reducedMotion, hoverId: this.hoverId, selectedId });
    drawDemoUnder(ctx, this.vp, frame);
    for (const car of views) drawCar(ctx, this.vp, car, car.id === selectedId);
    drawDemoBadges(ctx, this.vp, frame);
    drawMarkers(ctx, this.vp, views, events(world, world.tick - 60), world.tick, { reducedMotion, nowMs });
  }
}
