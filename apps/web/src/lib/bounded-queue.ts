import type { JobQueue } from "@replywise/queue";

/** Upper bound for one web enqueue or job removal (spec M7a §4). */
export const ENQUEUE_TIMEOUT_MS = 5_000;

/** Redis did not answer in time (or failed): the action answers queue_unavailable. */
export class QueueUnavailableError extends Error {
  constructor() {
    super("queue_unavailable");
    this.name = "QueueUnavailableError";
  }
}

/** Settles within `timeoutMs`; any failure, early or by timeout, becomes QueueUnavailableError. */
async function withinBound(op: Promise<void>, timeoutMs: number): Promise<void> {
  // A failure that arrives after the timeout must not become an unhandled rejection.
  op.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new QueueUnavailableError()), timeoutMs);
  });
  try {
    await Promise.race([op, timeout]);
  } catch {
    throw new QueueUnavailableError();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Wraps a producer queue so every enqueue and removeJob settles within `timeoutMs`. Timeouts and
 * Redis errors become QueueUnavailableError; callers then undo or fail their pending row. A
 * timed-out add can still land later: the worker only acts on rows that are still
 * pending/scheduled, so it no-ops.
 */
export function boundedQueue(queue: JobQueue, timeoutMs: number = ENQUEUE_TIMEOUT_MS): JobQueue {
  return {
    ...queue,
    enqueue: (name, payload, options) =>
      withinBound(queue.enqueue(name, payload, options), timeoutMs),
    removeJob: (name, jobId) => withinBound(queue.removeJob(name, jobId), timeoutMs),
  };
}
