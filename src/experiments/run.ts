// Entry for `npm run experiment`: the only place with Node I/O and wall-clock timing.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { runsCsv } from './csv.js';
import { h3Evidence, h3Paragraphs } from './h3explain.js';
import { measureStaleness } from './staleness.js';
import { evaluateAll } from './hypotheses.js';
import { buildHtml } from './html.js';
import type { RunRow } from './runOne.js';
import { S2_LOSS, UNIQUE_RUNS } from './sweep.js';
import { failAfterTerminate } from './workerPool.js';
import { expandRows } from './dedupe.js';
import { summarise, summaryCsv } from './summary.js';

const WORKERS = 2, BATCH = 6, PROGRESS_EVERY_NS = 5_000_000_000n;
const here = fileURLToPath(import.meta.url);
const repo = here.replace(/\/src\/experiments\/run\.ts$/, '');

function runSweep(): Promise<RunRow[]> {
  return new Promise((resolve, reject) => {
    const rows: RunRow[] = [], t0 = process.hrtime.bigint();
    let next = 0, done = 0, lastLog = t0;
    const workers = Array.from({ length: WORKERS }, () => new Worker(here.replace(/run\.ts$/, 'worker.ts'), { execArgv: ['--import', 'tsx'] }));
    const send = (w: Worker): void => {
      if (next >= UNIQUE_RUNS.length) return;
      w.postMessage({ start: next, end: Math.min(next + BATCH, UNIQUE_RUNS.length) });
      next += BATCH;
    };
    for (const w of workers) {
      w.on('error', e => { void failAfterTerminate(workers, e, reject); });
      w.on('message', raw => {
        const batch = (raw as { rows: RunRow[] }).rows;
        rows.push(...batch); done += batch.length;
        const now = process.hrtime.bigint();
        if (now - lastLog >= PROGRESS_EVERY_NS) {
          lastLog = now; process.stdout.write(`${done}/${UNIQUE_RUNS.length} runs, ${Number((now - t0) / 1_000_000_000n)} s\n`);
        }
        if (done >= UNIQUE_RUNS.length) { void Promise.all(workers.map(x => x.terminate())).then(() => resolve(rows)); } else send(w);
      });
      send(w);
    }
  });
}

async function main(): Promise<void> {
  const t0 = process.hrtime.bigint();
  const rows = expandRows(await runSweep());
  const summary = summarise(rows);
  const version = execFileSync('git', ['log', '-1', '--format=%h', '--', 'src/core'], { encoding: 'utf8', cwd: repo }).trim();
  mkdirSync(`${repo}/results`, { recursive: true });
  const hypotheses = evaluateAll(rows, summary);
  const evidence = h3Evidence(summary, S2_LOSS.map(l => measureStaleness(l, 1001, 120)));
  writeFileSync(`${repo}/results/runs.csv`, runsCsv(rows));
  writeFileSync(`${repo}/results/summary.csv`, summaryCsv(summary));
  writeFileSync(`${repo}/results/hypotheses.json`, JSON.stringify({ modelVersion: version, hypotheses, h3Measurements: evidence }, null, 2) + '\n');
  writeFileSync(`${repo}/results/index.html`, buildHtml({ summary, hypotheses, modelVersion: version, h3Notes: h3Paragraphs(evidence) }));
  process.stdout.write(`done: ${rows.length} runs in ${Number((process.hrtime.bigint() - t0) / 1_000_000n) / 1000} s\n`);
  for (const h of hypotheses) process.stdout.write(`${h.id} ${h.verdict}: ${h.reason}\n`);
}
main().catch(e => { process.stdout.write(`experiment failed: ${String(e)}\n`); process.exitCode = 1; });
