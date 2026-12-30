import { parentPort } from 'node:worker_threads';
import { runOne } from './runOne.js';
import { RUNS } from './sweep.js';

/** Receives `{start, end}` index ranges into the canonical RUNS list and replies with the finished rows. */
parentPort?.on('message', raw => {
  const { start, end } = raw as { start: number; end: number };
  parentPort!.postMessage({ rows: RUNS.slice(start, end).map(spec => runOne(spec)) });
});
