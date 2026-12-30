import { parentPort } from 'node:worker_threads';
import { runOne } from './runOne.js';
import { UNIQUE_RUNS } from './sweep.js';

/** Receives `{start, end}` index ranges into the distinct-run list (UNIQUE_RUNS) and replies with the finished rows. */
parentPort?.on('message', raw => {
  const { start, end } = raw as { start: number; end: number };
  parentPort!.postMessage({ rows: UNIQUE_RUNS.slice(start, end).map(spec => runOne(spec)) });
});
