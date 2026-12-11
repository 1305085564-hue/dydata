export interface OptimisticCountCarrier {
  id: string;
  optimisticCount: number;
}

export function computeEffectiveTodoCount(
  serverTodoCount: number | null | undefined,
  optimisticDelta: number,
): number {
  const base = typeof serverTodoCount === "number" && Number.isFinite(serverTodoCount) ? serverTodoCount : 0;
  const delta = Number.isFinite(optimisticDelta) ? Math.max(0, optimisticDelta) : 0;
  return Math.max(0, base - delta);
}

export function sumOptimisticCounts(
  queuedEntries: readonly OptimisticCountCarrier[],
  inFlightEntries: readonly OptimisticCountCarrier[],
): number {
  let total = 0;
  for (const item of queuedEntries) {
    if (item.optimisticCount > 0) total += item.optimisticCount;
  }
  for (const item of inFlightEntries) {
    if (item.optimisticCount > 0) total += item.optimisticCount;
  }
  return total;
}
