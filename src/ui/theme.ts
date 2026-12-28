export const THEME = {
  bg: '#0b1016', panel: '#141c26', panelAlt: '#1a2431', border: '#2c3a4d',
  text: '#e6edf3', muted: '#a7b4c2', accent: '#6cb6ff', danger: '#ff8f8f', warn: '#ffd166',
  asphalt: '#232a33', asphaltBox: '#2a323d', lane: '#c9d1d9', stop: '#e6edf3', crosswalk: '#9aa7b4',
  ground: '#10161d', roof: '#1b2530', roofEdge: '#2a3646',
  carConnected: '#4aa3ff', carPlain: '#8b949e', carBrake: '#ff4d4d', headlight: '#fff3b0',
} as const;
export type ThemeKey = keyof typeof THEME;
/** Foreground/background pairs that carry text and must reach 4.5:1. */
export const TEXT_PAIRS: ReadonlyArray<[ThemeKey, ThemeKey]> = [
  ['text', 'bg'], ['text', 'panel'], ['text', 'panelAlt'], ['muted', 'bg'], ['muted', 'panel'],
  ['muted', 'panelAlt'], ['accent', 'panel'], ['danger', 'panel'], ['warn', 'panel'],
];
function channel(hex: string, i: number): number {
  const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const luminance = (hex: string): number =>
  0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
