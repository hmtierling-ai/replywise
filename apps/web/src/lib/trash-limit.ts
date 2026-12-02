import type { LimiterStore } from "./search-limit";

/** Trash and untrash thread operations per user per minute (spec M8 §2.3). */
export const TRASH_OPERATIONS_PER_MINUTE = 60;
const MINUTE_MS = 60_000;

/**
 * Counts `count` operations in the user's current minute; false once the total passes the cap.
 * Throws when Redis fails: callers treat that as `rate_limited` (fail closed).
 */
export async function countTrashOperations(
  store: LimiterStore,
  userId: string,
  count: number,
  now: number,
): Promise<boolean> {
  const window = Math.floor(now / MINUTE_MS);
  const total = await store.incrementBy(`rw:trash:count:${userId}:${window}`, count, 2 * MINUTE_MS);
  return total <= TRASH_OPERATIONS_PER_MINUTE;
}
