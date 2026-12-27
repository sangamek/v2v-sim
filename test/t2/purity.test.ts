import { describe, expect, it } from 'vitest';

// A14: the source-purity scan of test/core.test.ts, extended to src/scenarios.
const forbidden = [
  /\b(?:window|document|Date|performance|DOM[A-Za-z0-9_]*|HTML[A-Za-z0-9_]*|SVG[A-Za-z0-9_]*)\b/,
  /\b(?:UIEvent|MouseEvent|KeyboardEvent|PointerEvent|TouchEvent|WheelEvent|FocusEvent|InputEvent)\b/,
  /\b(?:CustomEvent|ProgressEvent|MessageEvent|CloseEvent|ErrorEvent|SubmitEvent|ChangeEvent|Event)\b/,
  /\b(?:AnimationEvent|TransitionEvent)\b/,
  /\b(?:Window|Document|Node|Element|Navigator|Location|History|Storage|CanvasRenderingContext2D)\b/,
  /\b(?:Text|ImageData|ImageBitmap|Blob|File|FileReader|XMLHttpRequest)\b/,
  /\bMath\s*\.\s*random\b/,
];
const scan = (sources: Record<string, string>, minFiles: number) => {
  expect(Object.keys(sources).length).toBeGreaterThanOrEqual(minFiles);
  for (const [file, source] of Object.entries(sources)) {
    for (const pattern of forbidden) expect(source, file).not.toMatch(pattern);
  }
};

describe('A14 source purity', () => {
  it('scans every scenario source file (types, tour, run, index) for browser, random and wall-clock references', () => {
    scan(import.meta.glob('../../src/scenarios/**/*.ts', { eager: true, query: '?raw', import: 'default' }) as
      Record<string, string>, 4);
  });
  it('scans every core source file, including files T2 adds, for the same references', () => {
    scan(import.meta.glob('../../src/core/**/*.ts', { eager: true, query: '?raw', import: 'default' }) as
      Record<string, string>, 6);
  });
});
