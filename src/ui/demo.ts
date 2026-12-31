import { byId, type SliderReader } from './controls.js';
import { Announcer, CollisionTracker, collisionMessage, focusFallback, playLabel } from './demoState.js';
import { Replay, traceText } from './replay.js';
import type { PaneId, Session } from './session.js';
import type { TimeController } from './timeControl.js';
import {
  TOUR_IDLE, TOUR_SCENES, sceneConfig, startTour, tourBack, tourNext, tourSkip, trapFocus, type TourState,
  type WatchTarget,
} from './tourScenes.js';

export interface DemoHooks { onTimeChange: () => void; clearSelection: () => void }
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
  private tracker = new CollisionTracker();
  private announcer = new Announcer();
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

  /** Called every frame after the session advanced. Pauses on a new collision and keeps the bars in sync. */
  afterFrame(nowMs: number): void {
    const stop = this.session.collision;
    const fresh = this.tracker.observe(stop);
    if (stop && fresh.length) {
      this.time.setPaused(true); this.hooks.onTimeChange();
      for (const pane of fresh) this.flash(pane);
      const text = collisionMessage(fresh, stop.tick, this.tracker.nextNumber(), stop.hits);
      byId('collision-text').textContent = text; this.announcer.say(text);
    }
    const show = !!stop && !this.replay.active;
    byId('collision-bar').hidden = !show;
    byId('tour-replay').hidden = !show;
    if (this.tour.active) this.syncPlay();
    this.syncTrace();
    const said = this.announcer.next(nowMs);
    if (said !== null) byId('demo-live').textContent = said;
  }
  /** Reset or tour change: forget any pause and replay. */
  clear(): void {
    this.replay.cancel(); this.tracker.reset(); this.announcer.clear(); byId('demo-live').textContent = '';
    byId('collision-bar').hidden = true; this.syncTrace();
  }
  get tourState(): TourState { return this.tour; }

  private flash(pane: PaneId): void {
    const el = byId(`pane-${pane}`);
    el.classList.add('flash');
    window.setTimeout(() => el.classList.remove('flash'), FLASH_MS);
  }
  private startReplay(): void {
    if (!this.replay.start()) return;
    this.announcer.say('Instant replay at quarter speed.');
    byId('collision-bar').hidden = true; byId('tour-replay').hidden = true;
    this.hooks.clearSelection();
    byId('trace-card').hidden = false; byId('trace-card').scrollIntoView({ block: 'nearest' });
    this.keepFocus();
  }
  /** Advance a running replay; when it ends both panes are back on the paused collision state. */
  advanceReplay(dtSeconds: number): void {
    if (this.replay.advance(dtSeconds)) {
      this.time.setPaused(true); this.hooks.onTimeChange();
      this.announcer.say('Replay finished. Back at the paused collision.');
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
    byId('trace').scrollTop = byId('trace').scrollHeight; // newest line (the crash) stays in view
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
    this.keepFocus();
  }
  /** Keeps focus inside the dialog when the focused button has just been disabled or hidden. */
  private keepFocus(): void {
    const dialog = byId('tour-dialog');
    if (!this.tour.active || dialog.hidden) return;
    const active = document.activeElement;
    const activeId = active === document.body ? null : dialog.contains(active) ? (active as HTMLElement).id : '';
    const items = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .map(b => ({ id: b.id, hidden: b.hidden, disabled: b.disabled }));
    const target = focusFallback(activeId, items);
    if (target) byId(target).focus();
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
    this.syncPlay();
    this.highlight(WATCH_IDS[scene.watch]);
  }
  /** The only tour text that changes while a scene runs; written only when it differs. */
  private syncPlay(): void {
    const play = playLabel(this.time.paused);
    if (byId('tour-play').textContent !== play) byId('tour-play').textContent = play;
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
