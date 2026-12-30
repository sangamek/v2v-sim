import { COLUMNS, type RunRow } from './runOne.js';
import { RUN_INDEX } from './sweep.js';

/** Fixed formatting so the same numbers always give the same bytes. */
export function formatCell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'string') return value;
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}
export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | null>>): string {
  return [header.join(','), ...rows.map(r => r.map(formatCell).join(','))].join('\n') + '\n';
}
/** Sort key is the canonical run index, so worker completion order cannot change the file. */
export function sortRows(rows: readonly RunRow[]): RunRow[] {
  const key = (r: RunRow): number => {
    const i = RUN_INDEX.get(String(r.run_id));
    if (i === undefined) throw new Error(`unknown run_id ${String(r.run_id)}`);
    return i;
  };
  return rows.map(r => ({ r, k: key(r) })).sort((a, b) => a.k - b.k).map(x => x.r);
}
export function runsCsv(rows: readonly RunRow[]): string {
  return toCsv(COLUMNS, sortRows(rows).map(r => COLUMNS.map(c => r[c])));
}
