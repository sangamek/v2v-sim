# v2v-sim

v2v-sim is a browser simulation for studying vehicle-to-vehicle messaging at a simplified unsignalled intersection. It is a simulation, not a safety claim about real vehicles.

## Stack and commands

- TypeScript, Vite and Vitest; simulation core uses no DOM or wall-clock APIs.
- `npm test -- --maxWorkers=2`
- `npm run typecheck` (core without the DOM lib, then `src/ui` with it)
- `npm run dev` (Vite, browser view) and `npm run build` (UI typecheck + `vite build`)
- `test/t2/` holds the V2V-T2 acceptance tests (V2V-2): sensing, V2V messaging, yielding and the guided-tour scenarios.

Keep source files at or below 400 lines. Every behavior change needs a focused test. Keep `src/core/**` deterministic and free of `window`, `document`, `Math.random`, `Date`, `performance` and DOM types.

Project hub: `wiki/pages/projects/v2v-sim.md` in the suite. Design: `wiki/raw/suite/v2v-sim/design-v1.md` in the suite.
