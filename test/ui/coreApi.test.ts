import { describe, expect, it } from 'vitest';

/** The only core symbols the view may import besides the public index: read-only constants and one pure function. */
export const ALLOWED: Record<string, string[]> = {
  '/core/v2v': ['RADIO_RANGE_M'], '/core/geometry': ['BOX_HALF', 'TILE_SIZE'], '/core/routes': ['makeRoute'],
};
const importRe = /import\s+(?:type\s+)?(?:\{([^}]*)\}|[^'"]*?)\s*from\s*['"]([^'"]*core[^'"]*)['"]/g;
/** Problems in a file: a core import that is neither via index nor one of the allowed symbols. */
export function coreImportProblems(source: string): string[] {
  const problems: string[] = [];
  for (const m of source.matchAll(importRe)) {
    const [, names = '', spec = ''] = m;
    if (/\/core\/index(?:\.js)?$/.test(spec)) continue;
    const key = spec.replace(/^.*(\/core\/[a-z0-9]+)(?:\.js)?$/, '$1');
    const ok = ALLOWED[key];
    for (const raw of names.split(',').map(n => n.trim()).filter(Boolean)) {
      const name = raw.replace(/^type\s+/, '').split(/\s+as\s+/)[0]!;
      if (!ok?.includes(name)) problems.push(`${spec}: ${name}`);
    }
    if (!names.trim()) problems.push(`${spec}: whole module`);
  }
  return problems;
}

describe('view uses only the core public API', () => {
  it('every src/ui import of the core goes through index or an allowed read-only symbol', () => {
    const sources = import.meta.glob('../../src/ui/**/*.ts', {
      eager: true, query: '?raw', import: 'default',
    }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    for (const [file, source] of Object.entries(sources)) expect(coreImportProblems(source), file).toEqual([]);
  });
  it('rejects a mutating core function even from an allowed module', () => {
    expect(coreImportProblems("import { messagingStep } from '../core/v2v.js';")).toEqual(['../core/v2v.js: messagingStep']);
    expect(coreImportProblems("import { RADIO_RANGE_M } from '../core/v2v.js';")).toEqual([]);
    expect(coreImportProblems("import { step } from '../core/world.js';")).toEqual(['../core/world.js: step']);
  });
});
