import type { SimConfig } from '../core/index.js';
import { APPLY_NOTE, DEFAULT_CONFIG, SLIDERS, type SliderDef } from './config.js';
import { formatSpeedLabel } from './format.js';
import { SPEEDS, type Speed } from './timeControl.js';

export const byId = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
};

/** Builds the five labelled sliders and returns a reader for their current values. */
export type SliderReader = (() => SimConfig) & { write: (config: SimConfig) => void };
export function buildSliders(root: HTMLElement, hint: HTMLElement): SliderReader {
  const inputs = new Map<SliderDef['key'], HTMLInputElement>();
  hint.textContent = APPLY_NOTE;
  for (const def of SLIDERS) {
    const wrap = document.createElement('div'); wrap.className = 'slider';
    const input = document.createElement('input');
    input.type = 'range'; input.id = `slider-${def.key}`;
    input.min = String(def.min); input.max = String(def.max); input.step = String(def.step);
    input.value = String(DEFAULT_CONFIG[def.key]);
    input.setAttribute('aria-label', `${def.label} (${def.min} to ${def.max}${def.unit})`);
    const label = document.createElement('label'); label.htmlFor = input.id;
    const name = document.createElement('span'), value = document.createElement('span');
    name.textContent = def.label; label.append(name, value);
    const show = (): void => { value.textContent = `${input.value}${def.unit}`; };
    const note = document.createElement('p'); note.className = 'hint'; note.id = `hint-${def.key}`;
    note.textContent = def.hint; input.setAttribute('aria-describedby', note.id);
    input.addEventListener('input', show);
    input.addEventListener('v2v-sync', show);
    show(); wrap.append(label, input, note); root.append(wrap); inputs.set(def.key, input);
  }
  const read = (): SimConfig => ({
    ...DEFAULT_CONFIG,
    ...Object.fromEntries([...inputs].map(([key, input]) => [key, Number(input.value)])),
  });
  /** Puts a scenario's settings on the sliders so what the panes run is what the sliders show. */
  const write = (config: SimConfig): void => {
    for (const [key, input] of inputs) { input.value = String(config[key]); input.dispatchEvent(new Event('v2v-sync')); }
  };
  return Object.assign(read, { write });
}

export function buildSpeedButtons(root: HTMLElement, onSpeed: (s: Speed) => void): (s: Speed) => void {
  const buttons = SPEEDS.map((speed, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = formatSpeedLabel(speed);
    b.setAttribute('aria-label', `Speed ${formatSpeedLabel(speed)}`);
    b.setAttribute('aria-keyshortcuts', String(i + 1));
    b.addEventListener('click', () => onSpeed(speed));
    root.append(b); return b;
  });
  return (current: Speed) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === current)));
}
