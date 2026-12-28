import { describe, expect, it } from 'vitest';
import { TEXT_PAIRS, THEME, contrastRatio } from '../../src/ui/theme.js';
import { formatSimTime, counterText } from '../../src/ui/format.js';

describe('theme and format', () => {
  it.each(TEXT_PAIRS)('text %s on %s has at least 4.5:1 contrast', (fg, bg) => {
    expect(contrastRatio(THEME[fg], THEME[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it('contrast ratio is 21 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });
  it('formats sim time and counter text with correct plurals', () => {
    expect(formatSimTime(20 * 125)).toBe('2:05');
    const c = { collisions: { total: 1 }, nearMisses: 2 } as Parameters<typeof counterText>[0];
    expect(counterText(c)).toBe('1 collision, 2 near-misses');
  });
});
