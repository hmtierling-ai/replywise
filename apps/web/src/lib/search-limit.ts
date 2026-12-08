import { randomUUID } from "node:crypto";

/** Minimal Redis surface the limiter needs (injectable for tests). */
export interface LimiterStore {
  /** SET key value NX with a TTL; true when this call created the key. */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** INCR with a TTL; returns the new value. */
  increment(key: string, ttlMs: number): Promise<number>;
  /** INCRBY `amount` with a TTL; returns the new value. */
  incrementBy(key: string, amount: number, ttlMs: number): Promise<number>;
  /** Deletes the key only while it still holds `value` (atomic compare-and-delete). */
  removeIfEquals(key: string, value: string): Promise<boolean>;
}

export const GMAIL_SEARCHES_PER_MINUTE = 30;
/** One search's upper bound; the lock expires by itself if a request dies. */
export const GMAIL_SEARCH_LOCK_MS = 30_000;
const MINUTE_MS = 60_000;

export type GmailSearchSlot = { ok: true; release: () => Promise<void> } | { ok: false };

/** Counts one Gmail request (search or import) in the user's current minute; false over the cap. */
export async function countGmailRequest(
  store: LimiterStore,
  userId: string,
  now: number,
): Promise<boolean> {
  const window = Math.floor(now / MINUTE_MS);
  const count = await store.increment(`rw:gmail-search:count:${userId}:${window}`, 2 * MINUTE_MS);
  return count <= GMAIL_SEARCHES_PER_MINUTE;
}

/**
 * One in-flight Gmail search per user and at most 30 per minute (spec M6 §5.2). The lock holds a
 * random owner token and is released by compare-and-delete (spec M7a §5), so a search that
 * outlived its lock never frees the lock of the search that took over.
 */
export async function acquireGmailSearchSlot(
  store: LimiterStore,
  userId: string,
  now: number,
  token: string = randomUUID(),
): Promise<GmailSearchSlot> {
  const lock = `rw:gmail-search:lock:${userId}`;
  if (!(await store.setIfAbsent(lock, token, GMAIL_SEARCH_LOCK_MS))) return { ok: false };
  const release = async () => {
    await store.removeIfEquals(lock, token);
  };
  let allowed: boolean;
  try {
    allowed = await countGmailRequest(store, userId, now);
  } catch (error) {
    // The count failed closed; do not also lock the user out for GMAIL_SEARCH_LOCK_MS.
    await release().catch(() => undefined);
    throw error;
  }
  if (!allowed) {
    await release();
    return { ok: false };
  }
  return { ok: true, release };
}
