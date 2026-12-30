import { describe, expect, it } from 'vitest';

/** The only core symbols the view may import besides the public index: read-only constants and one pure function. */
export const ALLOWED: Record<string, string[]> = {
  '/core/v2v': ['RADIO_RANGE_M'], '/core/geometry': ['BOX_HALF', 'TILE_SIZE'], '/core/routes': ['makeRoute'],
};
const importRe = /import\s+(?:type\s+)?(?:\{([^}]*)\}|[^'"]*?)\s*from\s*['"]([^'"]*core[^'"]*)['"]/g;
/** Problems in a file: a core import that is neither via index nor one of the allowed symbols. */
export function coreImportProblems(source: string): string[] {
  const problems: string[] = [];
  // Every other way to name a core module (re-export, dynamic or side-effect import) is rejected, index excepted.
  const anyRe = /(?:from|import)\s*\(?\s*(?:\/\*[\s\S]*?\*\/\s*)*['"`]([^'"`]*core[^'"`]*)['"`]/g;
  // import.meta.glob (also globEager) names modules by pattern, so any core path in its arguments is rejected.
  const globRe = /import\.meta\.glob(?:Eager)?\s*(?:<[\s\S]*?>)?\s*\(([^)]*)\)/g;
  for (const m of source.matchAll(globRe)) {
    if (/core/.test(m[1]!)) problems.push(`import.meta.glob: ${m[1]!.trim()}`);
  }
  const rest = source.replace(importRe, whole => whole.replace(/['"][^'"]*['"]/, "''"));
  for (const m of rest.matchAll(anyRe)) {
    if (!/\/core\/index(?:\.js)?$/.test(m[1]!)) problems.push(`${m[1]}: not a plain named import`);
  }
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
  it('rejects re-exports, dynamic imports and side-effect imports of core modules', () => {
    for (const src of ["export { messagingStep } from '../core/v2v.js';", "export * from '../core/world.js';",
      "const m = await import('../core/world.js');", "import '../core/world.js';"]) {
      expect(coreImportProblems(src), src).not.toEqual([]);
    }
    expect(coreImportProblems("import type { World } from '../core/index.js';")).toEqual([]);
  });
  it('rejects backtick dynamic imports and import.meta.glob of a core path', () => {
    for (const src of ["const m = await import(`../core/world.js`);", "const m = import( `../core/v2v.js` );",
      "const g = import.meta.glob('../core/*.ts');", 'const g = import.meta.glob("../core/**/*.ts", { eager: true });',
      "const g = import.meta.glob(`../core/world.ts`);", "const g = import.meta.glob(['../ui/*.ts', '../core/*.ts']);",
      "const g = import.meta.glob<string>('../../src/core/**/*.ts', { query: '?raw' });",
      "const g = import.meta.glob<() => Promise<unknown>>('../core/*.ts');",
      "const g = import.meta.glob<Record<string, () => Promise<unknown>>>('../core/*.ts');",
      "const m = await import(/* @vite-ignore */ `../core/world.js`);"]) {
      expect(coreImportProblems(src), src).not.toEqual([]);
    }
  });
  it('still allows dynamic imports and globs that do not name the core', () => {
    for (const src of ["const m = await import(`./theme.js`);", "const m = await import('./theme.js');",
      "const g = import.meta.glob('./*.ts');", "const g = import.meta.glob(`../ui/**/*.ts`, { eager: true });",
      "const g = import.meta.glob<() => Promise<unknown>>('./*.ts');",
      "const m = await import(/* @vite-ignore */ `./theme.js`);",
      "import { RADIO_RANGE_M } from '../core/v2v.js';"]) {
      expect(coreImportProblems(src), src).toEqual([]);
    }
  });
});
