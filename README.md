# v2v-sim

A deterministic TypeScript core for a browser simulation of messaging at an unsignalled four-way intersection. This is a simulation of a simplified model, not a safety claim about real vehicles.

Run `npm install`, `npm test -- --maxWorkers=2`, and `npm run typecheck`.

Run `npm run dev` to open the browser view (two panes: without and with V2V) and `npm run build` to type-check and bundle it. The view lives in `src/ui/` and only reads the core through its public API.
