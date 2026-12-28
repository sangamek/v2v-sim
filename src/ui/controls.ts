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
export function buildSliders(root: HTMLElement, hint: HTMLElement): () => SimConfig {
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
    const explain = (): void => { hint.textContent = `${def.hint}. ${APPLY_NOTE}`; };
    input.addEventListener('input', () => { show(); explain(); });
    input.addEventListener('focus', explain);
    input.addEventListener('pointerenter', explain);
    show(); wrap.append(label, input); root.append(wrap); inputs.set(def.key, input);
  }
  return () => ({
    ...DEFAULT_CONFIG,
    ...Object.fromEntries([...inputs].map(([key, input]) => [key, Number(input.value)])),
  });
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
