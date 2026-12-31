# v2v-sim

A browser simulation for studying vehicle-to-vehicle (V2V) messaging at a simplified unsignalled four-way intersection. Two panes run the same traffic side by side, one without V2V and one with it, so you can see what the messages change.

**This is a simulation of a simplified model, not a safety claim about real vehicles.**

## Quick start

Needs Node.js and npm.

```sh
npm install
npm run dev          # opens the browser view at http://127.0.0.1:5173/
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the browser view (Vite, bound to 127.0.0.1) |
| `npm test -- --maxWorkers=2` | Runs the Vitest suite |
| `npm run typecheck` | Type-checks the core (without the DOM library), then `src/ui` (with it) |
| `npm run build` | Type-checks the UI and bundles it into `dist/` |
| `npm run experiment` | Runs the full experiment sweep and rewrites `results/` |

## The browser view

- **Two panes, same traffic.** Both panes use the same seed and spawn the same cars. The only difference is that the left pane ("Without V2V") forces every car to be unconnected.
- **Free play.** By default the right pane has 100% of cars connected. The left pane has a collision in its first minute at the default settings, and the right pane has none.
- **Settings** (apply on the next reset, `R`):

  | Slider | Range | Default |
  |---|---|---|
  | Connected cars | 0–100% | 100% |
  | Packet loss | 0–100% | 10% |
  | Latency | 0–1000 ms | 100 ms |
  | Traffic density | 2–30 cars per minute on each road | 12 |
  | Sensor range | 10–60 m | 30 m |

- **Controls:** play/pause, 0.25×–4× speed, single step and reset to seed. Keys: `Space` play/pause, `1`–`5` speed, `→` step, `R` reset.
- **Collision auto-pause.** The view pauses on each collision, says which pane crashed and offers an instant replay. When both panes crash the same unconnected cars, it explains why V2V could not have helped.
- **Inspector and charts.** Click a car to see its state and recent messages. "Last 60 s" charts compare collisions and near-misses between the panes.
- **Guided tour** (`Start tour`): seven scenes.

  | # | Scene | What it shows |
  |---|---|---|
  | 1 | Meet the intersection | Mixed traffic, 60% connected |
  | 2 | The blind corner | Two cars that cannot see each other: the left pane crashes, the right pane yields |
  | 3 | Turn on V2V | Busy traffic: the left pane crashes, the right pane does not |
  | 4 | A mixed fleet | 50% connected: fewer crashes on the right than on the left |
  | 5 | Bad radio: packet loss | 90% loss: the right pane can still crash |
  | 6 | Bad radio: latency | 800 ms delay: the right pane can still crash |
  | 7 | Your turn | Free play from a 50% connected start |

## How the model works

- **World.** A four-way intersection with one 3.5 m lane in each direction on each road. The central box is split into 4×4 tiles. Cars go straight, turn right or turn left. Buildings on the corners block the sensor's line of sight.
- **Time.** Fixed steps of 0.05 s (20 ticks per second). The core is fully deterministic: the same seed and settings always give the same run.
- **Driving without V2V.** A car sees other cars only with its sensor: within range, inside a 120° field of view, and with a line of sight clear of buildings. It must see another car for 6 ticks before acting on it. If it cannot stop in time, it brakes at the maximum (7 m/s²).
- **V2V.** Connected cars broadcast a basic safety message. Each copy can be lost (packet loss) or delayed (latency). Messages older than 1.0 s are dropped. Each car predicts which tiles it and the cars it knows about will occupy, and when. It decides on its own who goes first using commitment tiers: a wreck wins, then the car that is more committed to the box, then the earlier arrival.
- **Outcomes.** A collision is an overlap of two car footprints. A wreck stays in place for 2 s. A near-miss is a gap under 1.0 m. Collisions are split by connection type: both connected, one connected, or neither.

## Experiments and results

`npm run experiment` runs 63 parameter points with 20 seeds each (1,260 runs). Each run has a 30 s warm-up and 300 simulated seconds. The sweep runs on worker threads and takes about 8–9 minutes on a laptop.

| Sweep | Varies | Values |
|---|---|---|
| P0 | Traffic density, under perfect V2V | 6, 12, 20 cars per minute |
| S1 | Connected cars | 0–100% in steps of 10 |
| S2 | Packet loss | 0, 5, 10, 20, 30, 40, 60% |
| S3 | Latency | 0, 50, 100, 200, 300, 500, 1000 ms |
| S4 | Traffic density | 2, 6, 12, 20, 30 cars per minute |
| S5 | Sensor range | 10, 15, 25, 40, 60 m |
| HM | Connected × loss grid | 0/25/50/75/100% × 0/10/20/40/60% |

The sweep writes four files to `results/`:
- `runs.csv`: one row per run;
- `summary.csv`: means with 95% confidence intervals per point;
- `hypotheses.json`: the verdicts;
- `index.html`: a self-contained report with charts. While `npm run dev` is running, open it at `/results/index.html`.

Each report is stamped with the model version (the git SHA of the last change to `src/core`).

**Current verdicts** (model version `7aaeada`):

| | Hypothesis | Verdict |
|---|---|---|
| H1 | With every car connected and a perfect radio, there are no collisions | Supported |
| H2 | More connected cars means fewer collisions (Spearman ρ ≤ −0.8) | Supported, narrowly: ρ = −0.809 |
| H3 | More packet loss means more collisions (ρ ≥ 0.8) | Refuted: ρ = 0.20 |
| H4 | Some latency level measurably causes collisions | Supported: from 1000 ms |
| H5 | Collisions involve an unconnected car more often than chance | Supported: 100% of collisions against 77.5% expected |

A refuted hypothesis is reported as refuted. The model is never tuned to make a hypothesis hold. Any model change is a new design version, and the sweep is re-run.

## Code layout

| Path | Contents |
|---|---|
| `src/core/` | Deterministic simulation core: geometry, routes, movement, sensing, V2V, right-of-way and outcomes. No DOM, wall clock or `Math.random`. |
| `src/scenarios/` | Named, versioned scenarios, including the guided tour |
| `src/experiments/` | Sweep definitions, worker pool, statistics, hypothesis checks and the HTML report |
| `src/ui/` | Browser view. It reads the core only through its public API (`src/core/index.ts`). |
| `test/` | Vitest suites. `test/t2/` holds the sensing, messaging, yielding and tour acceptance tests. |
| `results/` | The latest committed experiment output |

## Known limits

- Two cars that are both already inside the box can block each other forever, or (for opposing left turns) collide. Spawned traffic does not reach this state; it appears only with hand-placed starts (V2V-19, V2V-21).
- A car that cannot stop in time keeps priority even over a car that does not know about it. A fix is planned (V2V-18) and will re-run the experiments.
- Packet loss does not produce collisions reliably at any level, so tour scene 5 shows a possibility, not a rule.

## License

MIT. See `LICENSE`.
