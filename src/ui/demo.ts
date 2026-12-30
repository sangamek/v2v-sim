import { byId, type SliderReader } from './controls.js';
import { Replay, traceText } from './replay.js';
import { PANE_TITLES, type PaneId, type Session } from './session.js';
import type { TimeController } from './timeControl.js';
import {
  TOUR_IDLE, TOUR_SCENES, sceneConfig, startTour, tourBack, tourNext, tourSkip, trapFocus, type TourState,
  type WatchTarget,
} from './tourScenes.js';

export interface DemoHooks { onTimeChange: () => void; clearSelection: () => void; seed: number }
const FLASH_MS = 1500;
const WATCH_IDS: Record<WatchTarget, string[]> = {
  without: ['pane-without'], with: ['pane-with'], both: ['pane-without', 'pane-with'], sliders: ['sliders'],
};

/** DOM wiring for the demo layer: collision bar and flash, instant replay with its trace, and the guided tour. */
export class Demo {
  readonly replay: Replay;
  private tour: TourState = TOUR_IDLE;
  private traceShown = -1;
  private returnFocus: HTMLElement | null = null;
  constructor(
    private session: Session, private time: TimeController, private sliders: SliderReader, private hooks: DemoHooks,
  ) {
    this.replay = new Replay(session);
    byId('replay').addEventListener('click', () => this.startReplay());
    byId('tour-replay').addEventListener('click', () => this.startReplay());
    byId('tour').addEventListener('click', () => this.openTour());
    byId('tour-back').addEventListener('click', () => this.go(tourBack(this.tour)));
    byId('tour-next').addEventListener('click', () => this.go(tourNext(this.tour)));
    byId('tour-skip').addEventListener('click', () => this.go(tourSkip()));
    byId('tour-play').addEventListener('click', () => {
      this.time.togglePause(); this.hooks.onTimeChange(); this.syncTour();
    });
    document.addEventListener('keydown', e => this.onKey(e), true);
  }
  get replaying(): boolean { return this.replay.active; }
  get tourActive(): boolean { return this.tour.active; }

  /** Called every frame after the session advanced. Pauses on a new collision and keeps the bars in sync. */
  afterFrame(): void {
    const stop = this.session.collision;
    if (stop && !this.replay.active && byId('collision-bar').dataset.tick !== String(stop.tick)) {
      this.time.setPaused(true); this.hooks.onTimeChange();
      this.flash(stop.pane);
      const text = `Collision in the ${PANE_TITLES[stop.pane]} pane. The simulation is paused.`;
      byId('collision-text').textContent = text; byId('demo-live').textContent = text;
      byId('collision-bar').dataset.tick = String(stop.tick);
    }
    const show = !!stop && !this.replay.active;
    if (!show) delete byId('collision-bar').dataset.tick;
    byId('collision-bar').hidden = !show;
    byId('tour-replay').hidden = !show;
    this.syncTrace();
  }
  /** Reset or tour change: forget any pause and replay. */
  clear(): void { this.replay.cancel(); byId('collision-bar').hidden = true; delete byId('collision-bar').dataset.tick; this.syncTrace(); }

  private flash(pane: PaneId): void {
    const el = byId(`pane-${pane}`);
    el.classList.add('flash');
    window.setTimeout(() => el.classList.remove('flash'), FLASH_MS);
  }
  private startReplay(): void {
    if (!this.replay.start()) return;
    byId('demo-live').textContent = 'Instant replay at quarter speed.';
    byId('collision-bar').hidden = true; byId('tour-replay').hidden = true;
    this.hooks.clearSelection();
  }
  /** Advance a running replay; when it ends both panes are back on the paused collision state. */
  advanceReplay(dtSeconds: number): void {
    if (this.replay.advance(dtSeconds)) {
      this.time.setPaused(true); this.hooks.onTimeChange();
      byId('demo-live').textContent = 'Replay finished. Back at the paused collision.';
    }
  }
  private syncTrace(): void {
    const n = this.replay.trace.length, card = byId('trace-card');
    card.hidden = n === 0 && !this.replay.active;
    if (n === this.traceShown) return;
    this.traceShown = n;
    byId('trace').replaceChildren(...this.replay.trace.map(l => {
      const li = document.createElement('li'); li.textContent = traceText(l); return li;
    }));
  }

  private openTour(): void {
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.go(startTour());
  }
  private go(next: TourState): void {
    const changed = next.index !== this.tour.index || next.active !== this.tour.active;
    this.tour = next;
    if (!next.active) { this.closeTour(); return; }
    if (changed) this.loadScene();
    byId('tour-dialog').hidden = false;
    this.syncTour();
    if (!byId('tour-dialog').contains(document.activeElement)) byId('tour-next').focus();
  }
  private loadScene(): void {
    const scene = TOUR_SCENES[this.tour.index]!, config = sceneConfig(scene.scenario);
    this.clear();
    this.sliders.write(config);
    this.session.reset(config, scene.scenario.seed!);
    byId('seed').textContent = String(scene.scenario.seed);
    this.time.reset(); this.time.setSpeed(scene.speed); this.time.setPaused(false);
    this.hooks.clearSelection(); this.hooks.onTimeChange();
  }
  private syncTour(): void {
    const scene = TOUR_SCENES[this.tour.index]!;
    byId('tour-step').textContent = `Scene ${this.tour.index + 1} of ${TOUR_SCENES.length}`;
    byId('tour-title').textContent = scene.title;
    byId('tour-caption').textContent = scene.caption;
    byId('tour-watch').textContent = scene.watchText;
    byId<HTMLButtonElement>('tour-back').disabled = this.tour.index === 0;
    byId('tour-next').textContent = this.tour.index === TOUR_SCENES.length - 1 ? 'Finish' : 'Next';
    byId('tour-play').textContent = this.time.paused ? 'Play' : 'Pause';
    this.highlight(WATCH_IDS[scene.watch]);
  }
  private highlight(ids: string[]): void {
    document.querySelectorAll('.watch-this').forEach(el => el.classList.remove('watch-this'));
    for (const id of ids) byId(id).classList.add('watch-this');
  }
  private closeTour(): void {
    byId('tour-dialog').hidden = true; this.highlight([]);
    (this.returnFocus ?? byId('tour')).focus();
  }
  private onKey(e: KeyboardEvent): void {
    if (!this.tour.active) return;
    if (e.key === 'Escape') { e.preventDefault(); this.go(tourSkip()); return; }
    if (e.key !== 'Tab') return;
    const items = [...byId('tour-dialog').querySelectorAll<HTMLButtonElement>('button')]
      .filter(b => !b.hidden && !b.disabled);
    const now = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = trapFocus(items.length, now, e.shiftKey);
    if (next >= 0) { e.preventDefault(); items[next]!.focus(); }
  }
}
