import { AI_HOURLY_LIMITS } from "@replywise/core";
import {
  convergeRuleInsights,
  countAiRequests,
  type Db,
  listThreadsPendingClassification,
} from "@replywise/db";
import type { Logger } from "@replywise/observability";
import type { JobQueue } from "@replywise/queue";

/** User decision (2026-11-23): classify inbox threads whose last message is within 7 days. */
export const CLASSIFY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const CLASSIFY_SCAN_LIMIT = 200;

export function enqueueClassificationsHandler(deps: {
  db: Db;
  queue: JobQueue;
  logger: Logger;
  now?: () => Date;
}) {
  return async (_payload?: unknown, _context?: unknown): Promise<void> => {
    const now = deps.now?.() ?? new Date();
    // The scan itself already drops users at the hourly classify limit (spec M7a §2), so a limited
    // user cannot fill the batch; the budget below trims users who are close to it.
    const pending = await listThreadsPendingClassification(
      deps.db,
      new Date(now.getTime() - CLASSIFY_WINDOW_MS),
      CLASSIFY_SCAN_LIMIT,
      now,
    );
    const budget = new Map<string, number>();
    let enqueued = 0;
    for (const { threadId, userId, latestMessageId, credentialVersion } of pending) {
      const left =
        budget.get(userId) ??
        AI_HOURLY_LIMITS.classify - (await countAiRequests(deps.db, userId, "classify", now));
      if (left <= 0) {
        budget.set(userId, 0);
        continue;
      }
      budget.set(userId, left - 1);
      // BullMQ custom ids cannot contain ":". One job per (thread, newest message): a failed
      // job is not retried by the scan, and a new message or a re-saved key gets a new id.
      await deps.queue.enqueue(
        "thread.classify",
        { threadId, messageId: latestMessageId },
        { jobId: `classify_${threadId}_${latestMessageId}_${credentialVersion}` },
      );
      enqueued += 1;
    }
    if (pending.length > 0) {
      deps.logger.info({ pending: pending.length, enqueued }, "classifications enqueued");
    }
    // Users on Rules who still hold AI insights (e.g. from before M8) converge one batch per run,
    // after the AI scan so a failure here cannot hold classification up. Counts only in logs.
    const converged = await convergeRuleInsights(deps.db);
    if (converged.threads > 0) deps.logger.info(converged, "rule insights converged");
  };
}
