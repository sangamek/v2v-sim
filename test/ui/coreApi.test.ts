import { describe, expect, it } from 'vitest';

/** T3b may read these constants and pure functions (RADIO_RANGE_M, tile geometry, route tiles); nothing else. */
const READ_ONLY_CORE = /\/core\/(?:index|v2v|geometry|routes)(?:\.js)?$/;

describe('view uses only the core public API', () => {
  it('every src/ui import of the core goes through index or a read-only constants module', () => {
    const sources = import.meta.glob('../../src/ui/**/*.ts', {
      eager: true, query: '?raw', import: 'default',
    }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    const specifier = /(?:from|import)\s*\(?\s*['"]([^'"]*core[^'"]*)['"]/g;
    let seen = 0;
    for (const [file, source] of Object.entries(sources)) {
      for (const match of source.matchAll(specifier)) {
        seen++;
        expect(match[1], file).toMatch(READ_ONLY_CORE);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
