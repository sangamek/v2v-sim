import type { CarView } from '../core/index.js';
import { DASH, formatRoute, formatSeconds, formatSpeed } from './format.js';

export interface InspectorRow { label: string; value: string }
/** `seers`: ids whose sensor currently sees a car, or null when the core does not report it yet. */
export interface InspectorInput { car: CarView | undefined; carId: number; seers: Set<number> | null }

/** The card is shown only for a selection; with none it has no rows at all, so stale data cannot linger. */
export function inspectorPanel(input: InspectorInput | null): { visible: boolean; rows: InspectorRow[] } {
  return input === null ? { visible: false, rows: [] } : { visible: true, rows: inspectorRows(input) };
}

/** Rows for the inspector card; empty V2V fields (T2 fills them in) show "—". */
export function inspectorRows({ car, carId, seers }: InspectorInput): InspectorRow[] {
  if (!car) return [{ label: 'Car', value: `#${carId} has left the intersection` }];
  const senders = Object.entries(car.msgAgeBySender).map(([id, age]) => ({ id: Number(id), age }));
  const latest = senders.reduce<{ id: number; age: number } | null>(
    (best, s) => (best === null || s.age < best.age ? s : best), null);
  return [
    { label: 'Car', value: `#${car.id}` },
    { label: 'Route', value: formatRoute(car.route) },
    { label: 'Speed', value: formatSpeed(car.speed) },
    { label: 'Connected', value: car.connected ? 'Yes (V2V radio)' : 'No' },
    { label: 'Last message', value: latest ? `from #${latest.id}, ${formatSeconds(latest.age)} ago` : DASH },
    { label: 'Sensor sees a car', value: seers === null ? DASH : seers.has(car.id) ? 'Yes' : 'No' },
    { label: 'Yielding to', value: car.yieldingTo === null ? DASH : `#${car.yieldingTo}` },
  ];
}
