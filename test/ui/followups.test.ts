import { describe, expect, it } from 'vitest';
import { counters, createWorld, step, type SimEvent } from '../../src/core/index.js';
import { BADGE_H, boxesIntersect, placeBadge, rangeLabelBox } from '../../src/ui/badgeLayout.js';
import type { SimConfig } from '../../src/core/index.js';
import { DEFAULT_CONFIG, DEFAULT_SEED, SLIDERS, paneConfigs } from '../../src/ui/config.js';
import { Announcer, CollisionTracker, collisionMessage } from '../../src/ui/demoState.js';
import { MAX_MARKERS, radioMarkers } from '../../src/ui/radioViz.js';
import { Session } from '../../src/ui/session.js';
import { TOUR_IDLE, resetPlan } from '../../src/ui/tourScenes.js';
import { fitViewport, toScreen } from '../../src/ui/viewport.js';

const raw = (g: Record<string, unknown>): string => Object.values(g)[0] as string;
const demoSrc = raw(import.meta.glob('../../src/ui/demo.ts', { eager: true, query: '?raw', import: 'default' }));

describe('V2V-33 density hint', () => {
  it('says cars arrive each minute on each road, not across all roads', () => {
    expect(SLIDERS.find(s => s.key === 'densityPerMin')!.hint)
      .toBe('Traffic density: how many cars arrive each minute on each road');
  });
  it('no other UI text states density as a total', () => {
    const html = raw(import.meta.glob('../../index.html', { eager: true, query: '?raw', import: 'default' }));
    expect(html).not.toMatch(/across all (four )?roads/i);
    const files = import.meta.glob('../../src/ui/**/*.ts', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
    for (const [file, text] of Object.entries(files)) expect(text, file).not.toMatch(/across all (four )?roads/i);
  });
});

describe('V2V-29 collision number restarts when the demo clears', () => {
  it('numbers collisions from 1 again after reset, and the same text is announced again', () => {
    const tracker = new CollisionTracker(), announcer = new Announcer();
    expect(tracker.nextNumber()).toBe(1); expect(tracker.nextNumber()).toBe(2);
    const first = collisionMessage(['without'], 40, 1);
    announcer.say(first);
    expect(announcer.next(0)).toBe(first);
    tracker.reset(); announcer.clear(); // what Demo.clear does
    const n = tracker.nextNumber();
    expect(n).toBe(1);
    const again = collisionMessage(['without'], 40, n);
    expect(again).toBe(first);
    announcer.say(again);
    expect(announcer.next(5000)).toBe(again); // not swallowed as a repeat of the last spoken text
  });
  it('Demo.clear resets the tracker (and so the number) and the announcer', () => {
    const clear = demoSrc.slice(demoSrc.indexOf('clear(): void'), demoSrc.indexOf('get tourState'));
    expect(clear).toContain('this.tracker.reset()');
    expect(clear).toContain('this.announcer.clear()');
    expect(demoSrc).not.toContain('collisionCount');
  });
  it('Demo.clear also empties the live region text', () => {
    const clear = demoSrc.slice(demoSrc.indexOf('clear(): void'), demoSrc.indexOf('get tourState'));
    expect(clear).toMatch(/byId\('demo-live'\)\.textContent = ''/);
  });
  it('the number in the message is the one passed in', () => {
    expect(collisionMessage(['without'], 40, 3)).toContain('Collision 3 at');
    expect(collisionMessage(['with'], 40, 1)).toContain('Collision 1 at');
  });
});

describe('V2V-30 radio sample and cap', () => {
  const at = (x: number, y: number) => ({ x, y });
  const positions = new Map([[1, at(0, 0)], [2, at(10, 0)], [3, at(0, 20)], [4, at(-20, 0)]]);
  const delivered = (s: number, r: number, seq: number): SimEvent => ({ type: 'msgDelivered', tick: 100, sender: s, receiver: r, messageSeq: seq });
  const lost = (s: number, r: number, seq: number, reason: 'range' | 'loss'): SimEvent =>
    ({ type: 'msgLost', tick: 100, sender: s, receiver: r, messageSeq: seq, reason });
  it('several senders and receivers give one pulse per delivery and one dot per loss, each in the right place', () => {
    const events = [delivered(1, 2, 1), delivered(1, 3, 2), delivered(2, 4, 3), lost(3, 1, 4, 'loss'),
      lost(4, 2, 5, 'range'), lost(2, 9, 6, 'range') /* receiver off the map */, delivered(8, 1, 7) /* sender unknown */];
    const { pulses, dots } = radioMarkers(events, positions, 105, false);
    expect(pulses.map(p => p.id).sort()).toEqual(['1:2:1', '1:3:2', '2:4:3']);
    expect(pulses.find(p => p.id === '1:3:2')!.at).toEqual(at(0, 10)); // half way after 5 of 10 ticks
    expect(pulses.find(p => p.id === '2:4:3')!.from).toEqual(at(10, 0));
    expect(dots.map(d => d.id).sort()).toEqual(['2:9:6', '3:1:4', '4:2:5']);
    const d31 = dots.find(d => d.id === '3:1:4')!;
    expect(d31.reason).toBe('loss'); expect(d31.at.x).toBeCloseTo(0); expect(d31.at.y).toBeCloseTo(17); // 3 m from car 3 towards car 1
    const d42 = dots.find(d => d.id === '4:2:5')!;
    expect(d42.reason).toBe('range'); expect(Math.hypot(d42.at.x + 20, d42.at.y)).toBeCloseTo(3);
    expect(dots.find(d => d.id === '2:9:6')!.at).toEqual(at(10, 0)); // no receiver: stays on the sender
    for (const d of dots) expect(d.alpha).toBeCloseTo(0.5);
  });
  it('never returns more than MAX_MARKERS pulses or dots', () => {
    expect(MAX_MARKERS).toBe(120);
    const many = (make: (seq: number) => SimEvent): SimEvent[] => Array.from({ length: 1000 }, (_, i) => make(i));
    const { pulses } = radioMarkers(many(i => delivered(1, 2, i)), positions, 100, false);
    const { dots } = radioMarkers(many(i => lost(1, 2, i, 'loss')), positions, 100, false);
    expect(pulses).toHaveLength(MAX_MARKERS);
    expect(dots).toHaveLength(MAX_MARKERS);
  });
});

/** Just enough of the DOM for buildSliders: elements record listeners and the properties it writes. */
class FakeEl {
  id = ''; className = ''; type = ''; min = ''; max = ''; step = ''; value = ''; htmlFor = ''; textContent = '';
  children: FakeEl[] = []; attrs = new Map<string, string>(); private listeners = new Map<string, (() => void)[]>();
  append(...kids: FakeEl[]): void { this.children.push(...kids); }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  addEventListener(type: string, fn: () => void): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  fire(type: string): void { for (const fn of this.listeners.get(type) ?? []) fn(); }
}
// controls.ts uses DOM types, which the core typecheck lacks, so it is loaded without static types.
const controlsPath = '../../src/ui/controls.js';
type BuildSliders = (root: unknown, hint: unknown) => () => SimConfig;
describe('V2V-30 slider wiring', () => {
  it('moving each slider changes the config the session runs with', async () => {
    const { buildSliders } = await import(/* @vite-ignore */ controlsPath) as { buildSliders: BuildSliders };
    const doc = { createElement: () => new FakeEl() };
    const prev = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = doc;
    try {
      const root = new FakeEl(), hint = new FakeEl();
      const read = buildSliders(root, hint);
      const inputs = new Map<string, FakeEl>();
      for (const wrap of root.children) for (const c of wrap.children) if (c.id.startsWith('slider-')) inputs.set(c.id.slice(7), c);
      expect([...inputs.keys()]).toEqual(SLIDERS.map(s => s.key));
      for (const def of SLIDERS) {
        const input = inputs.get(def.key)!, target = def.min + def.step * 3;
        expect(Number(input.value)).toBe(DEFAULT_CONFIG[def.key]);
        input.value = String(target); input.fire('input');
        const plan = resetPlan(TOUR_IDLE, read, 7);
        expect(plan.config[def.key], def.key).toBe(target);
        const world = new Session(plan.config, plan.seed).panes.with.world.config;
        expect(world[def.key], def.key).toBe(target);
        for (const other of SLIDERS) if (other.key !== def.key) expect(plan.config[other.key], other.key).toBe(DEFAULT_CONFIG[other.key]);
        input.value = String(DEFAULT_CONFIG[def.key]);
      }
    } finally { (globalThis as { document?: unknown }).document = prev; }
  });
});

describe('V2V-32 yield badge never covers the radio-range label', () => {
  it('the placed badge is inside the canvas and clear of the label for cars near every edge', () => {
    let moved = 0, checked = 0;
    for (const size of [360, 480, 600, 900]) {
      const v = fitViewport(size, size), label = rangeLabelBox(v.cx, v.cy, v.scale, 262);
      for (const badgeW of [70, 110, 150]) {
        for (let wx = -60; wx <= 60; wx += 4) {
          for (let wy = -60; wy <= 60; wy += 4) {
            const p = toScreen(v, wx, wy), wanted = { x: p.x - badgeW / 2, y: p.y - 26 };
            const box = placeBadge(wanted.x, wanted.y, badgeW, BADGE_H, size, size, label);
            checked++;
            expect(boxesIntersect(box, label), `${size} ${badgeW} ${wx},${wy}`).toBe(false);
            expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.w).toBeLessThanOrEqual(size); expect(box.y + box.h).toBeLessThanOrEqual(size);
            if (boxesIntersect(placeBadge(wanted.x, wanted.y, badgeW, BADGE_H, size, size), label)) moved++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(moved).toBeGreaterThan(0); // the unplaced badge really would have covered the label somewhere
  });
  it('leaves a badge where it was wanted when nothing is in the way, and without a label', () => {
    expect(placeBadge(100, 100, 80, 17, 400, 400, { x: 12, y: 12, w: 200, h: 20 })).toEqual({ x: 100, y: 100, w: 80, h: 17 });
    expect(placeBadge(20, 14, 80, 17, 400, 400)).toEqual({ x: 20, y: 14, w: 80, h: 17 });
  });
});

describe('V2V-35 crashes between two unconnected cars are explained', () => {
  const uu = { carA: 2, carB: 3, kind: 'unconnectedUnconnected' as const };
  const cu = { carA: 2, carB: 3, kind: 'connectedUnconnected' as const };
  it('an unconnectedUnconnected crash in the With V2V pane says neither car has V2V', () => {
    const text = collisionMessage(['with'], 151, 1, { with: uu });
    expect(text).toContain('Neither car has V2V, so V2V messages could not have prevented this crash.');
    expect(text).not.toMatch(/both panes|outcomes match|same way/);
    expect(text).toContain('The simulation is paused.');
  });
  it('a connectedUnconnected crash carries no such note', () => {
    expect(collisionMessage(['with'], 151, 1, { with: cu })).not.toMatch(/V2V, so|outcomes match/);
    expect(collisionMessage(['without'], 151, 1, { without: uu })).not.toMatch(/outcomes match|Neither car/);
    expect(collisionMessage(['with'], 151, 1)).not.toMatch(/Neither car/);
  });
  it('both panes stopping on the same pair say once that the outcomes match', () => {
    const text = collisionMessage(['without', 'with'], 151, 1, { without: { ...uu, carA: 3, carB: 2 }, with: uu });
    expect(text.match(/outcomes match/g)).toHaveLength(1);
    expect(text).toContain('#2 and #3');
    expect(text).not.toContain('could not have prevented');
    const other = collisionMessage(['without', 'with'], 151, 1, { without: { ...uu, carB: 4 }, with: uu });
    expect(other).not.toMatch(/outcomes match|Both panes crashed the same|same way/);
    expect(other).toContain('could not have prevented this crash');
  });
  it('seed 2 at 50% connected: only the With V2V pane crashes (unconnected pair), and the message claims no match', () => {
    const s = new Session({ ...DEFAULT_CONFIG, connectedPct: 50 }, 2);
    for (let i = 0; i < 2400 && !s.collision; i++) s.advance(1);
    const stop = s.collision!;
    expect(stop.panes).toEqual(['with']);
    expect(stop.hits.with?.kind).toBe('unconnectedUnconnected');
    const text = collisionMessage(stop.panes, stop.tick, 1, stop.hits);
    expect(text).toContain('could not have prevented this crash');
    expect(text).not.toMatch(/both panes|outcomes match|same way/);
  });
  it('default seed at 50% connected: the real stop is #2 x #3 in both panes and its message has the note', () => {
    const s = new Session({ ...DEFAULT_CONFIG, connectedPct: 50 }, DEFAULT_SEED);
    for (let i = 0; i < 1200 && !s.collision; i++) s.advance(1);
    const stop = s.collision!;
    expect(stop.panes).toEqual(['without', 'with']);
    expect(stop.hits.with).toMatchObject({ kind: 'unconnectedUnconnected' });
    const text = collisionMessage(stop.panes, stop.tick, 1, stop.hits);
    expect(text).toContain('neither has V2V, so the outcomes match');
  });
});

describe('V2V-33 item 7: free play defaults to 100% connected', () => {
  it('uses 100% connected and the default seed', () => {
    expect(DEFAULT_CONFIG.connectedPct).toBe(100);
    expect(DEFAULT_SEED).toBe(20260101);
  });
  it('within the first minute Without V2V crashes and With V2V does not', () => {
    const p = paneConfigs(DEFAULT_CONFIG, DEFAULT_SEED);
    const without = createWorld(p.without, p.seed), withV2v = createWorld(p.with, p.seed);
    let firstWithout = -1;
    for (let t = 1; t <= 1200; t++) {
      step(without); step(withV2v);
      if (firstWithout < 0 && counters(without).collisions.total > 0) firstWithout = t;
      expect(counters(withV2v).collisions.total, `tick ${t}`).toBe(0);
    }
    expect(firstWithout).toBeGreaterThan(0);
    expect(counters(without).collisions.total).toBeGreaterThanOrEqual(1);
    expect(firstWithout).toBeLessThanOrEqual(200); // measured: 152 steps (collision event at tick 151, about 7.6 s)
  });
});
