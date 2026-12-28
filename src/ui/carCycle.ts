export type CanvasKeyAction = 'next' | 'prev' | 'close';

/** Keys for a focused pane canvas; chosen to avoid Space, 1-5, ArrowRight and R. */
export function canvasKeyAction(key: string): CanvasKeyAction | null {
  if (key === ']') return 'next';
  if (key === '[') return 'prev';
  if (key === 'Escape') return 'close';
  return null;
}

/** Next/previous car id in ascending id order, wrapping; starts at the first/last when nothing is selected. */
export function cycleCar(ids: readonly number[], current: number | null, dir: 1 | -1): number | null {
  if (ids.length === 0) return null;
  const sorted = [...ids].sort((a, b) => a - b);
  const at = current === null ? -1 : sorted.indexOf(current);
  if (at < 0) return dir === 1 ? sorted[0]! : sorted[sorted.length - 1]!;
  return sorted[(at + dir + sorted.length) % sorted.length]!;
}
