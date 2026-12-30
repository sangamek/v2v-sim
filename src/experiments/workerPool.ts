/** On a worker error: ask every worker to stop, wait until each has settled (even if one fails), then reject. */
export async function failAfterTerminate(
  workers: ReadonlyArray<{ terminate(): Promise<unknown> }>, error: unknown, reject: (e: unknown) => void,
): Promise<void> {
  await Promise.allSettled(workers.map(w => w.terminate()));
  reject(error);
}
