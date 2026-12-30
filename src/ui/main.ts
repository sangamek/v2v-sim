import { DEFAULT_SEED } from './config.js';
import { buildSliders, buildSpeedButtons, byId } from './controls.js';
import { PaneCanvas } from './paneCanvas.js';
import { Session, PANE_IDS, PANE_TITLES, type PaneId } from './session.js';
import { keyAction, type FocusInfo } from './keys.js';
import { canvasKeyAction, cycleCar } from './carCycle.js';
import { LiveThrottle } from './liveRegion.js';
import { TimeController } from './timeControl.js';
import { counterText, formatSimTime } from './format.js';
import { SidePanel } from './sidePanel.js';
import { DEFAULT_CONFIG } from './config.js';
import { Demo } from './demo.js';
import { resetPlan } from './tourScenes.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const readConfig = buildSliders(byId('sliders'), byId('hint'));
const session = new Session(DEFAULT_CONFIG, DEFAULT_SEED);
const time = new TimeController();
const live = new LiveThrottle();
const side = new SidePanel(session);
const canvases = Object.fromEntries(PANE_IDS.map(id => [id, new PaneCanvas(
  byId<HTMLCanvasElement>(`canvas-${id}`), id, session, car => side.select(car ? { pane: id, id: car } : null),
)])) as Record<PaneId, PaneCanvas>;
byId('seed').textContent = String(DEFAULT_SEED);
for (const id of PANE_IDS) {
  byId(`canvas-${id}`).addEventListener('keydown', event => {
    const action = canvasKeyAction(event.key);
    if (!action) return;
    event.preventDefault();
    const next = action === 'close' ? null
      : cycleCar(session.cars(id).map(c => c.id), side.selectedIn(id), action === 'next' ? 1 : -1);
    side.select(next === null ? null : { pane: id, id: next });
  });
}

const playButton = byId<HTMLButtonElement>('play');
const refreshTimeUi = (): void => {
  playButton.textContent = time.paused ? 'Play' : 'Pause';
  markSpeed(time.speed);
};
const markSpeed = buildSpeedButtons(byId('speeds'), speed => { time.setSpeed(speed); refreshTimeUi(); });
const demo = new Demo(session, time, readConfig, {
  onTimeChange: () => refreshTimeUi(), clearSelection: () => side.select(null),
});
const doReset = (): void => {
  const plan = resetPlan(demo.tourState, readConfig, DEFAULT_SEED); // during the tour, R reloads the scene on screen
  if (plan.writeSliders) readConfig.write(plan.config);
  demo.clear(); session.reset(plan.config, plan.seed); byId('seed').textContent = String(plan.seed);
  time.reset(); side.select(null);
};
const doStep = (): void => { if (!demo.replaying) session.advance(time.stepOnce()); };
playButton.addEventListener('click', () => { time.togglePause(); refreshTimeUi(); });
byId('step').addEventListener('click', doStep);
byId('reset').addEventListener('click', doReset);
byId('inspector-close').addEventListener('click', () => side.select(null));

window.addEventListener('keydown', event => {
  const t = event.target instanceof HTMLElement ? event.target : null;
  const focus: FocusInfo = { tag: t?.tagName ?? 'BODY', inputType: (t as HTMLInputElement | null)?.type,
    editable: !!t?.isContentEditable };
  const action = keyAction(event, time.paused, focus);
  if (!action) return;
  event.preventDefault();
  if (action.type === 'togglePause') time.togglePause();
  else if (action.type === 'setSpeed') time.setSpeed(action.speed);
  else if (action.type === 'step') doStep();
  else doReset();
  refreshTimeUi();
});

const counterEls = Object.fromEntries(PANE_IDS.map(id => [id, byId(`counters-${id}`)])) as Record<PaneId, HTMLElement>;
const clock = byId('clock'), liveRegion = byId('live');
let last = performance.now();
function frame(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  if (demo.replaying) demo.advanceReplay(dt);
  else {
    const n = time.advance(dt);
    if (n > 0) session.advance(n);
  }
  demo.afterFrame(now);
  const summary: string[] = [];
  for (const id of PANE_IDS) {
    const text = counterText(session.counters(id));
    if (counterEls[id].textContent !== text) counterEls[id].textContent = text;
    summary.push(`${PANE_TITLES[id]}: ${text}`);
    canvases[id].draw(now, reducedMotion.matches, side.selectedIn(id));
  }
  clock.textContent = formatSimTime(session.tick);
  const announce = live.offer(now, summary.join('. '));
  if (announce !== null) liveRegion.textContent = announce;
  side.refresh();
  requestAnimationFrame(frame);
}
refreshTimeUi();
requestAnimationFrame(t => { last = t; frame(t); });
