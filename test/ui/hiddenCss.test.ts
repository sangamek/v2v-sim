import { describe, expect, it } from 'vitest';
import css from '../../src/ui/style.css?raw';

describe('hidden elements stay hidden', () => {
  it('style.css has a global [hidden] rule that beats author display values', () => {
    expect(css.length).toBeGreaterThan(100);
    expect(css).toMatch(/\[hidden\]\s*\{[^}]*display:\s*none\s*!important/);
  });
});
