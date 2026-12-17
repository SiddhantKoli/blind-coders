/**
 * Index caching helpers — pure TypeScript, no VS Code dependency.
 *
 * "Ask the codebase" used to rebuild the whole workspace index on
 * every question: up to 500 files read one at a time through
 * openTextDocument, even for "what does this file do". The cache
 * below keeps one built index per workspace root, shares a single
 * in-flight build between overlapping questions, and is invalidated
 * by document/file events in pairProgrammer.ts — correctness comes
 * from invalidation, not from a timer, so an edited file is never
 * answered from stale text.
 */

/** Run `fn` over items with at most `limit` in flight, order kept. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  };
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

/**
 * One cached async value per key, with in-flight de-duplication.
 * Invalidating during a load drops that load's result instead of
 * caching text that was already stale when it finished.
 */
export class AsyncCache<T> {
  private entry: { key: string; value: T } | undefined;
  private inflight: { key: string; promise: Promise<T> } | undefined;
  private generation = 0;

  async get(key: string, load: () => Promise<T>): Promise<T> {
    if (this.entry?.key === key) {
      return this.entry.value;
    }
    if (this.inflight?.key === key) {
      return this.inflight.promise;
    }
    const generation = this.generation;
    const promise = (async (): Promise<T> => {
      const value = await load();
      if (generation === this.generation) {
        this.entry = { key, value };
      }
      return value;
    })();
    this.inflight = { key, promise };
    try {
      return await promise;
    } finally {
      if (this.inflight?.promise === promise) {
        this.inflight = undefined;
      }
    }
  }

  /** Drop the cached value; the next get rebuilds it. */
  invalidate(): void {
    this.generation++;
    this.entry = undefined;
    this.inflight = undefined;
  }
}
