import "server-only";
import { createJobQueue, createProducerConnection, type JobQueue } from "@replywise/queue";
import { boundedQueue } from "./bounded-queue";
import { getEnv } from "./env";

const globalForQueue = globalThis as unknown as { replywiseQueue?: JobQueue };

/**
 * One producer connection per process; survives dev hot reloads. Web only enqueues, and every
 * enqueue settles within ENQUEUE_TIMEOUT_MS (spec M7a §4).
 */
export function getQueue(): JobQueue {
  globalForQueue.replywiseQueue ??= boundedQueue(
    createJobQueue(createProducerConnection(getEnv().REDIS_URL)),
  );
  return globalForQueue.replywiseQueue;
}
