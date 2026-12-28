import { describe, expect, it } from 'vitest';
describe('core stays independent of the view', () => {
  it('no core file imports from src/ui', () => {
    const sources = import.meta.glob('../../src/core/**/*.ts', {
      eager: true, query: '?raw', import: 'default',
    }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    for (const [file, source] of Object.entries(sources)) expect(source, file).not.toMatch(/\bui\//);
  });
});
